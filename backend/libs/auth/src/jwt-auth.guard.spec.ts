import { describe, expect, it, vi } from 'vitest';
import {
  Controller,
  Get,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import {
  AuthModule,
  AuthSignerModule,
  JwtAuthGuard,
  Public,
  SESSION_STATUS_CHECKER,
  SessionRevocationModule,
  SessionRevocationService,
  TokenSignerService,
  TokenVerifierService,
  type SessionCacheStore,
  type SessionStatusChecker,
} from './index.js';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SID = '33333333-3333-4333-8333-333333333333';

function createHttpContext(headers: Record<string, string>, handler = () => {}, cls = class {}) {
  const request: Record<string, any> = { headers };
  return {
    request,
    context: {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => cls,
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as any,
  };
}

describe('JwtAuthGuard Session Revocation Enforcement (HG-100 Task 3)', () => {
  it('accepts active session and deduplicates repeated guard execution on the same request', async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule, AuthSignerModule],
    }).compile();

    const signer = module.get(TokenSignerService);
    const verifier = module.get(TokenVerifierService);
    const reflector = module.get(Reflector);

    const checker: SessionStatusChecker = {
      isSessionActive: vi
        .fn()
        .mockResolvedValue({ active: true, source: 'redis_cache' }),
    };

    const guard = new JwtAuthGuard(reflector, verifier, checker);
    const { token } = await signer.signAccessToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID,
      roles: ['Admin'],
      permissions: ['user:manage'],
    });

    const { request, context } = createHttpContext({
      authorization: `Bearer ${token}`,
    });

    // Simulate global APP_GUARD + controller-level @UseGuards(JwtAuthGuard) running twice
    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(checker.isSessionActive).toHaveBeenCalledTimes(1);
    expect(checker.isSessionActive).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID,
      }),
    );
    expect(request.user).toEqual({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID,
      roles: ['Admin'],
      permissions: ['user:manage'],
    });

    await module.close();
  });

  it.each([
    'SESSION_REVOKED',
    'ACCOUNT_REVOKED',
    'SESSION_INACTIVE',
    'MISSING_SESSION_CLAIMS',
  ] as const)('rejects %s with 401 UnauthorizedException without attaching request.user', async (reason) => {
    const module = await Test.createTestingModule({
      imports: [AuthModule, AuthSignerModule],
    }).compile();

    const signer = module.get(TokenSignerService);
    const verifier = module.get(TokenVerifierService);
    const reflector = module.get(Reflector);

    const checker: SessionStatusChecker = {
      isSessionActive: vi.fn().mockResolvedValue({
        active: false,
        reason,
        source: 'redis_revoked',
      }),
    };

    const guard = new JwtAuthGuard(reflector, verifier, checker);
    const { token } = await signer.signAccessToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID,
      roles: ['Customer'],
      permissions: ['profile:read'],
    });

    const { request, context } = createHttpContext({
      authorization: `Bearer ${token}`,
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(request.user).toBeUndefined();

    await module.close();
  });

  it('fails closed with 503 ServiceUnavailableException when session authority is unavailable', async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule, AuthSignerModule],
    }).compile();

    const signer = module.get(TokenSignerService);
    const verifier = module.get(TokenVerifierService);
    const reflector = module.get(Reflector);

    const checker: SessionStatusChecker = {
      isSessionActive: vi.fn().mockResolvedValue({
        active: false,
        reason: 'SESSION_CHECK_UNAVAILABLE',
        source: 'fallback_error',
      }),
    };

    const guard = new JwtAuthGuard(reflector, verifier, checker);
    const { token } = await signer.signAccessToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID,
      roles: ['Customer'],
      permissions: ['profile:read'],
    });

    const { request, context } = createHttpContext({
      authorization: `Bearer ${token}`,
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(request.user).toBeUndefined();

    await module.close();
  });

  it('SessionRevocationModule.forRootAsync wires SESSION_STATUS_CHECKER globally into JwtAuthGuard', async () => {
    @Controller('protected')
    class DummyController {
      @UseGuards(JwtAuthGuard)
      @Get('secret')
      secret() {
        return 'ok';
      }

      @Public()
      @Get('open')
      open() {
        return 'open';
      }
    }

    const store = new Map<string, unknown>();
    const cache: SessionCacheStore = {
      get: vi.fn(async <T>(k: string) => (store.has(k) ? (store.get(k) as T) : null)),
      set: vi.fn(async (k: string, v: unknown) => {
        store.set(k, v);
      }),
      del: vi.fn(async (k: string | string[]) => {
        for (const key of Array.isArray(k) ? k : [k]) store.delete(key);
      }),
    };

    const module = await Test.createTestingModule({
      imports: [
        AuthModule,
        AuthSignerModule,
        SessionRevocationModule.forRootAsync({
          useFactory: () => ({
            cache,
            authority: {
              inspectSession: vi.fn().mockResolvedValue({
                active: true,
                createdAtMs: Date.now() - 1000,
                expiresAtMs: Date.now() + 60_000,
              }),
            },
          }),
        }),
      ],
      controllers: [DummyController],
    }).compile();

    const signer = module.get(TokenSignerService);
    const guard = module.get(JwtAuthGuard);
    const revocation = module.get<SessionRevocationService>(
      SESSION_STATUS_CHECKER,
    );

    const { token } = await signer.signAccessToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID,
      roles: ['Customer'],
      permissions: ['profile:read'],
    });

    const { context: ctxBefore } = createHttpContext(
      { authorization: `Bearer ${token}` },
      DummyController.prototype.secret,
      DummyController,
    );
    await expect(guard.canActivate(ctxBefore)).resolves.toBe(true);

    // Revoke session -> JwtAuthGuard immediately rejects 401
    await revocation.invalidateSession(SID);
    const { context: ctxAfter } = createHttpContext(
      { authorization: `Bearer ${token}` },
      DummyController.prototype.secret,
      DummyController,
    );
    await expect(guard.canActivate(ctxAfter)).rejects.toThrow(
      UnauthorizedException,
    );

    await module.close();
  });
});
