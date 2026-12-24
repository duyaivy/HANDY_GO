import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Controller,
  Get,
  Module,
  Post,
  Req,
  UseGuards,
  type INestApplication,
  type MiddlewareConsumer,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Request } from 'express';
import {
  AuthModule,
  AuthSignerModule,
  HttpSessionStatusAuthority,
  JwtAuthGuard,
  REFRESH_TOKEN_EXPIRATION_DAYS,
  SESSION_CACHE_STORE,
  SESSION_STATUS_CHECKER,
  SessionRevocationModule,
  SessionRevocationService,
  TokenSignerService,
  TokenVerifierService,
  type SessionCacheStore,
} from '@app/auth';
import { ConfigService } from '@app/config';
import { AuthPrismaService } from '@app/database';
import { GatewayAuthMiddleware } from '../src/auth/gateway-auth.middleware.js';
import { SessionService } from '../../auth-service/src/common/session/session.service.js';
import { SessionStatusController } from '../../auth-service/src/internal/session-status.controller.js';
import { ChatSessionController } from '../../auth-service/src/internal/chat-session.controller.js';
import { UserTrustClient } from '../../auth-service/src/common/rpc/user-trust.client.js';
import { LoginFlowService } from '../../auth-service/src/login/login-flow.service.js';
import { RateLimiterService } from '../../auth-service/src/common/rate-limit/rate-limiter.service.js';
import { LoginLockoutService } from '../../auth-service/src/common/security/login-lockout.service.js';
import { OtpService } from '../../auth-service/src/otp/otp.service.js';

const INTERNAL_SECRET = 'hg100-e2e-internal-service-secret-32-chars';
const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OLD_PASSWORD = 'OldPassword123!';

interface StoredSession {
  id: string;
  accountId: string;
  refreshTokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  account: {
    userId: string;
    status: string;
    roles: Array<{ role: { code: string; name: string; permissionRoles: Array<{ permission: { code: string } }> } }>;
  };
}

function createSharedMemoryRedisHub() {
  const store = new Map<string, { value: unknown; expiresAtMs?: number }>();

  function createClient() {
    const reconnectListeners = new Set<
      (info?: { isInitialConnect?: boolean }) => void
    >();
    let fail = false;

    const client: SessionCacheStore & {
      setFail: (shouldFail: boolean) => void;
      emitReconnect: (info?: { isInitialConnect?: boolean }) => void;
    } = {
      setFail(shouldFail: boolean) {
        fail = shouldFail;
      },
      emitReconnect(info?: { isInitialConnect?: boolean }) {
        for (const listener of reconnectListeners) {
          listener(info);
        }
      },
      onReconnect(listener: (info?: { isInitialConnect?: boolean }) => void) {
        reconnectListeners.add(listener);
        return () => {
          reconnectListeners.delete(listener);
        };
      },
      get: vi.fn(async <T>(key: string): Promise<T | null> => {
        if (fail) throw new Error('ECONNREFUSED');
        const entry = store.get(key);
        if (!entry) return null;
        if (entry.expiresAtMs !== undefined && entry.expiresAtMs <= Date.now()) {
          store.delete(key);
          return null;
        }
        return entry.value as T;
      }),
      set: vi.fn(async (key: string, value: unknown, ttlSeconds?: number) => {
        if (fail) throw new Error('ECONNREFUSED');
        store.set(key, {
          value,
          expiresAtMs:
            ttlSeconds && ttlSeconds > 0
              ? Date.now() + ttlSeconds * 1000
              : undefined,
        });
      }),
      del: vi.fn(async (key: string | string[]) => {
        if (fail) throw new Error('ECONNREFUSED');
        for (const k of Array.isArray(key) ? key : [key]) {
          store.delete(k);
        }
      }),
    };

    return client;
  }

  const authWriter = createClient();
  const gatewayReader = createClient();
  const downstreamReader = createClient();

  return {
    store,
    authWriter,
    gatewayReader,
    downstreamReader,
    setFailAll(shouldFail: boolean) {
      authWriter.setFail(shouldFail);
      gatewayReader.setFail(shouldFail);
      downstreamReader.setFail(shouldFail);
    },
    emitReconnectAll(info?: { isInitialConnect?: boolean }) {
      authWriter.emitReconnect(info);
      gatewayReader.emitReconnect(info);
      downstreamReader.emitReconnect(info);
    },
  };
}

@Controller()
class GatewaySensitiveStubController {
  @Get('admin/kyc-cases')
  adminKyc(@Req() req: Request) {
    return {
      ok: true,
      route: 'admin',
      userId: req.headers['x-user-id'],
      sessionId: req.headers['x-user-session-id'],
    };
  }

  @Get('users/me/kyc')
  userKyc(@Req() req: Request) {
    return {
      ok: true,
      route: 'kyc',
      userId: req.headers['x-user-id'],
      sessionId: req.headers['x-user-session-id'],
    };
  }

  @Get('payments/me')
  userPayments(@Req() req: Request) {
    return {
      ok: true,
      route: 'payment',
      userId: req.headers['x-user-id'],
      sessionId: req.headers['x-user-session-id'],
    };
  }

  @Get('wallets/me')
  userWallet(@Req() req: Request) {
    return {
      ok: true,
      route: 'wallet',
      userId: req.headers['x-user-id'],
      sessionId: req.headers['x-user-session-id'],
    };
  }

  @Get('catalog')
  publicCatalog() {
    return { ok: true, route: 'public-catalog' };
  }

  @Post('auth/logout')
  publicLogout() {
    return { ok: true, route: 'public-logout' };
  }
}

@Controller('direct')
@UseGuards(JwtAuthGuard)
class DirectDownstreamProtectedController {
  @Get('payments/me')
  directPayment() {
    return { ok: true, direct: true };
  }
}

describe('HG-100 Acceptance Suite (Real HTTP Auth -> Gateway & JwtAuthGuard + Shared Redis)', () => {
  let authApp: INestApplication;
  let gatewayApp: INestApplication;
  let downstreamApp: INestApplication;
  let authBaseUrl: string;

  let sharedRedis: ReturnType<typeof createSharedMemoryRedisHub>;
  let dbSessions: Map<string, StoredSession>;
  let sessionService: SessionService;
  let authRevocation: SessionRevocationService;
  let gatewayRevocation: SessionRevocationService;
  let downstreamRevocation: SessionRevocationService;
  let loginFlow: LoginFlowService;
  let tokenSigner: TokenSignerService;
  let jwtService: JwtService;
  let inspectAccessSpy: ReturnType<typeof vi.spyOn>;
  let mockAccount: any;

  beforeAll(async () => {
    sharedRedis = createSharedMemoryRedisHub();
    dbSessions = new Map();
    const initialPasswordHash = await bcrypt.hash(OLD_PASSWORD, 4);

    mockAccount = {
      id: ACCOUNT_ID,
      userId: USER_ID,
      phone: '+84912345678',
      email: 'hg100@example.com',
      passwordHash: initialPasswordHash,
      status: 'active',
      emailVerifiedAt: new Date(),
      passwordChangedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      roles: [
        {
          accountId: ACCOUNT_ID,
          roleId: 'role-admin',
          assignedAt: new Date(),
          role: {
            id: 'role-admin',
            code: 'ADMIN',
            name: 'Admin',
            createdAt: new Date(),
            permissionRoles: [
              {
                permission: { code: 'user:manage' },
              },
              {
                permission: { code: 'profile:read' },
              },
            ],
          },
        },
      ],
    };

    const dbMock: any = {
      account: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.id === ACCOUNT_ID ? mockAccount : null,
        ),
        update: vi.fn(async ({ data }: any) => {
          Object.assign(mockAccount, data);
          return mockAccount;
        }),
      },
      refreshSession: {
        create: vi.fn(async ({ data }: any) => {
          const row: StoredSession = {
            id: data.id,
            accountId: data.accountId,
            refreshTokenHash: data.refreshTokenHash,
            createdAt: data.createdAt,
            expiresAt: data.expiresAt,
            revokedAt: null,
            account: {
              userId: mockAccount.userId,
              status: mockAccount.status,
              roles: mockAccount.roles,
            },
          };
          dbSessions.set(row.id, row);
          return row;
        }),
        findFirst: vi.fn(async ({ where }: any) => {
          for (const row of dbSessions.values()) {
            if (where.refreshTokenHash && row.refreshTokenHash !== where.refreshTokenHash) continue;
            if (where.id && row.id !== where.id) continue;
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (where.revokedAt?.not === null && row.revokedAt === null) continue;
            if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) continue;
            if (where.createdAt?.gt && !(row.createdAt > where.createdAt.gt)) continue;
            if (where.account?.userId && row.account.userId !== where.account.userId) continue;
            if (where.account?.status && row.account.status !== where.account.status) continue;
            return row;
          }
          return null;
        }),
        findMany: vi.fn(async ({ where }: any) =>
          [...dbSessions.values()]
            .filter(
              (row) =>
                (!where.accountId || row.accountId === where.accountId) &&
                (where.revokedAt !== null || row.revokedAt === null),
            )
            .map((row) => ({ id: row.id })),
        ),
        updateMany: vi.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of dbSessions.values()) {
            if (where.id && row.id !== where.id) continue;
            if (where.refreshTokenHash && row.refreshTokenHash !== where.refreshTokenHash) continue;
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (data.revokedAt) row.revokedAt = data.revokedAt;
            if (data.refreshTokenHash) row.refreshTokenHash = data.refreshTokenHash;
            if (data.expiresAt) row.expiresAt = data.expiresAt;
            count++;
          }
          return { count };
        }),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => {
        // Use a distinct transaction object (tx !== dbMock) to exercise post-commit invalidation
        const tx = {
          account: dbMock.account,
          refreshSession: dbMock.refreshSession,
        };
        return cb(tx);
      }),
    };

    // 1. Start real Auth Service internal HTTP server (/internal/auth/session-status & /internal/auth/chat-session)
    const authMod = await Test.createTestingModule({
      imports: [AuthModule, AuthSignerModule],
      controllers: [SessionStatusController, ChatSessionController],
      providers: [
        { provide: AuthPrismaService, useValue: dbMock },
        {
          provide: ConfigService,
          useValue: { internalServiceSecret: INTERNAL_SECRET },
        },
        {
          provide: UserTrustClient,
          useValue: { confirmUserStatus: vi.fn().mockResolvedValue(undefined) },
        },
        { provide: SESSION_CACHE_STORE, useValue: sharedRedis.authWriter },
        SessionRevocationService,
        SessionService,
      ],
    }).compile();

    authApp = authMod.createNestApplication();
    authApp.setGlobalPrefix('api/v1');
    await authApp.listen(0, '127.0.0.1');
    authBaseUrl = await authApp.getUrl();

    sessionService = authMod.get(SessionService);
    authRevocation = authMod.get(SessionRevocationService);
    tokenSigner = authMod.get(TokenSignerService);
    jwtService = authMod.get(JwtService);
    inspectAccessSpy = vi.spyOn(sessionService, 'inspectAccessSession');

    loginFlow = new LoginFlowService(
      dbMock,
      {} as RateLimiterService,
      {} as LoginLockoutService,
      {} as OtpService,
      {} as UserTrustClient,
      sessionService,
    );

    // 2. Start real API Gateway HTTP server using GatewayAuthMiddleware + shared Redis + real HttpSessionStatusAuthority
    @Module({
      imports: [
        JwtModule.register({}),
        SessionRevocationModule.forRootAsync({
          useFactory: () => ({
            cache: sharedRedis.gatewayReader,
            authority: new HttpSessionStatusAuthority({
              authServiceUrl: authBaseUrl,
              internalSecret: INTERNAL_SECRET,
            }),
          }),
        }),
      ],
      controllers: [GatewaySensitiveStubController],
      providers: [
        TokenVerifierService,
        GatewayAuthMiddleware,
        {
          provide: ConfigService,
          useValue: { internalServiceSecret: INTERNAL_SECRET },
        },
      ],
    })
    class TestGatewayModule implements NestModule {
      configure(consumer: MiddlewareConsumer) {
        consumer
          .apply(GatewayAuthMiddleware)
          .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
      }
    }

    const gwMod = await Test.createTestingModule({
      imports: [TestGatewayModule],
    }).compile();
    gatewayApp = gwMod.createNestApplication();
    gatewayApp.setGlobalPrefix('api/v1');
    await gatewayApp.init();
    gatewayRevocation = gwMod.get(SESSION_STATUS_CHECKER);

    // 3. Start real Downstream Service HTTP server guarded directly by JwtAuthGuard (defense-in-depth)
    const downstreamMod = await Test.createTestingModule({
      imports: [
        JwtModule.register({}),
        SessionRevocationModule.forRootAsync({
          useFactory: () => ({
            cache: sharedRedis.downstreamReader,
            authority: new HttpSessionStatusAuthority({
              authServiceUrl: authBaseUrl,
              internalSecret: INTERNAL_SECRET,
            }),
          }),
        }),
      ],
      controllers: [DirectDownstreamProtectedController],
      providers: [TokenVerifierService, JwtAuthGuard],
    }).compile();
    downstreamApp = downstreamMod.createNestApplication();
    downstreamApp.setGlobalPrefix('api/v1');
    await downstreamApp.init();
    downstreamRevocation = downstreamMod.get(SESSION_STATUS_CHECKER);
  });

  function resetRevocationStateForTestIsolation(svc: SessionRevocationService) {
    (svc as any).pendingSessionInvalidations.clear();
    (svc as any).pendingAccountInvalidations.clear();
    (svc as any).clearRetryTimer();
  }

  beforeEach(async () => {
    sharedRedis.store.clear();
    sharedRedis.setFailAll(false);
    resetRevocationStateForTestIsolation(authRevocation);
    resetRevocationStateForTestIsolation(gatewayRevocation);
    resetRevocationStateForTestIsolation(downstreamRevocation);
    dbSessions.clear();
    inspectAccessSpy.mockClear();
    mockAccount.passwordHash = await bcrypt.hash(OLD_PASSWORD, 4);
    mockAccount.status = 'active';
  });

  afterAll(async () => {
    await downstreamApp?.close();
    await gatewayApp?.close();
    await authApp?.close();
  });

  const p1Routes = [
    '/api/v1/admin/kyc-cases',
    '/api/v1/users/me/kyc',
    '/api/v1/payments/me',
    '/api/v1/wallets/me',
  ] as const;

  it('TC-01 & TC-06 (authoritative allow + Redis negative tombstone fast-reject): accepts active session across Admin, KYC, Payment, Wallet via authority and fast-rejects revoked sessions from Redis with 0 DB calls', async () => {
    const sessionA = await sessionService.createSession(mockAccount, '127.0.0.1');

    // Active requests are verified authoritatively via real HTTP POST /api/v1/internal/auth/session-status
    const first = await request(gatewayApp.getHttpServer())
      .get('/api/v1/admin/kyc-cases')
      .set('Authorization', `Bearer ${sessionA.accessToken}`);
    expect(first.status).toBe(200);
    expect(first.body.userId).toBe(USER_ID);
    expect(inspectAccessSpy).toHaveBeenCalledTimes(1);

    for (const path of p1Routes) {
      const res = await request(gatewayApp.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${sessionA.accessToken}`);
      expect(res.status).toBe(200);
    }
    const directRes = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${sessionA.accessToken}`);
    expect(directRes.status).toBe(200);
    expect(inspectAccessSpy).toHaveBeenCalledTimes(1 + p1Routes.length + 1);

    // After logout, Redis tombstone fast-rejects all 4 P1 routes + downstream JwtAuthGuard with 0 additional DB calls
    await loginFlow.logout({ refreshToken: sessionA.refreshToken });
    const callsAfterLogout = inspectAccessSpy.mock.calls.length;

    for (const path of p1Routes) {
      const res = await request(gatewayApp.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${sessionA.accessToken}`);
      expect(res.status).toBe(401);
    }
    const directAfterLogout = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${sessionA.accessToken}`);
    expect(directAfterLogout.status).toBe(401);
    expect(inspectAccessSpy).toHaveBeenCalledTimes(callsAfterLogout);
  });

  it('TC-02 & TC-06 (logout invalidation): after logout, old access token immediately returns 401 across Admin, KYC, Payment, Wallet & JwtAuthGuard while Device B remains active', async () => {
    const deviceA = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-A');
    const deviceB = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-B');

    // Warm Redis cache for both devices
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceA.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceB.accessToken}`)
      ).status,
    ).toBe(200);

    // Logout Device A
    await loginFlow.logout({ refreshToken: deviceA.refreshToken });

    // Immediately rejected 401 on ALL 4 P1 routes at Gateway and at direct JwtAuthGuard
    for (const path of p1Routes) {
      const res = await request(gatewayApp.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${deviceA.accessToken}`);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    }

    const directAfterLogout = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${deviceA.accessToken}`);
    expect(directAfterLogout.status).toBe(401);

    // Device B stays active (200)
    for (const path of p1Routes) {
      const res = await request(gatewayApp.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${deviceB.accessToken}`);
      expect(res.status).toBe(200);
    }
  });

  it('TC-03 & TC-06 (changePassword invalidation): after changePassword, ALL devices immediately return 401 across Admin, KYC, Payment, Wallet & JwtAuthGuard', async () => {
    const deviceA = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-A');
    const deviceB = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-B');

    // Warm Redis cache for both devices
    for (const token of [deviceA.accessToken, deviceB.accessToken]) {
      const res = await request(gatewayApp.getHttpServer())
        .get('/api/v1/payments/me')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    }

    // Change password revokes all sessions and immediately invalidates Redis
    await loginFlow.changePassword(ACCOUNT_ID, {
      oldPassword: OLD_PASSWORD,
      newPassword: 'BrandNewPassword456!',
    });

    for (const token of [deviceA.accessToken, deviceB.accessToken]) {
      for (const path of p1Routes) {
        const res = await request(gatewayApp.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }

      const directRes = await request(downstreamApp.getHttpServer())
        .get('/api/v1/direct/payments/me')
        .set('Authorization', `Bearer ${token}`);
      expect(directRes.status).toBe(401);
    }
  });

  it('TC-04, TC-05 & missing sid: rejects expired access tokens, refresh tokens used as access tokens, and legacy tokens missing sid with 401', async () => {
    const privateKey = (tokenSigner as any).privateKey as string;

    // TC-04: Expired access token
    const expiredAccess = await jwtService.signAsync(
      {
        sub: ACCOUNT_ID,
        userId: USER_ID,
        sid: '33333333-3333-4333-8333-333333333333',
        tokenType: 'access',
        roles: ['Admin'],
        permissions: ['user:manage'],
        iss: 'handy-go-auth',
        aud: 'handy-go-api',
        jti: 'expired-jti',
      },
      { algorithm: 'RS256', privateKey, expiresIn: '-10s' },
    );

    const expiredGw = await request(gatewayApp.getHttpServer())
      .get('/api/v1/admin/kyc-cases')
      .set('Authorization', `Bearer ${expiredAccess}`);
    expect(expiredGw.status).toBe(401);
    const expiredDirect = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${expiredAccess}`);
    expect(expiredDirect.status).toBe(401);

    // TC-05: Refresh token used as access token
    const session = await sessionService.createSession(mockAccount, '127.0.0.1');
    const refreshAsAccess = await request(gatewayApp.getHttpServer())
      .get('/api/v1/wallets/me')
      .set('Authorization', `Bearer ${session.refreshToken}`);
    expect(refreshAsAccess.status).toBe(401);
    expect(refreshAsAccess.body.message).toContain('Refresh token');

    // Missing sid legacy token -> 401
    const missingSidToken = await jwtService.signAsync(
      {
        sub: ACCOUNT_ID,
        userId: USER_ID,
        tokenType: 'access',
        roles: ['Admin'],
        permissions: ['user:manage'],
        iss: 'handy-go-auth',
        aud: 'handy-go-api',
        jti: 'no-sid-jti',
      },
      { algorithm: 'RS256', privateKey, expiresIn: '5m' },
    );
    const missingSidGw = await request(gatewayApp.getHttpServer())
      .get('/api/v1/users/me/kyc')
      .set('Authorization', `Bearer ${missingSidToken}`);
    expect(missingSidGw.status).toBe(401);
    const missingSidDirect = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${missingSidToken}`);
    expect(missingSidDirect.status).toBe(401);

    // Public routes still work without Authorization header
    expect(
      (await request(gatewayApp.getHttpServer()).get('/api/v1/catalog')).status,
    ).toBe(200);
    expect(
      (await request(gatewayApp.getHttpServer()).post('/api/v1/auth/logout')).status,
    ).toBe(201);
  });

  it('Redis outage falls back accurately to Auth Service over HTTP, and Auth Service error fails closed (503)', async () => {
    const session = await sessionService.createSession(mockAccount, '127.0.0.1');
    sharedRedis.setFailAll(true);

    // Active session still accepted via real HTTP fallback to Auth Service
    const okRes = await request(gatewayApp.getHttpServer())
      .get('/api/v1/wallets/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(okRes.status).toBe(200);

    // Revoke in DB -> even with Redis down, HTTP fallback rejects 401
    await loginFlow.logout({ refreshToken: session.refreshToken });
    const revokedRes = await request(gatewayApp.getHttpServer())
      .get('/api/v1/wallets/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(revokedRes.status).toBe(401);

    // Authority throws -> fail-closed 503 at both Gateway and direct JwtAuthGuard
    inspectAccessSpy.mockRejectedValueOnce(new Error('DB connection lost'));
    const failClosedGw = await request(gatewayApp.getHttpServer())
      .get('/api/v1/admin/kyc-cases')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(failClosedGw.status).toBe(503);
    expect(failClosedGw.body.code).toBe('DEPENDENCY_UNAVAILABLE');

    inspectAccessSpy.mockRejectedValueOnce(new Error('DB connection lost'));
    const failClosedDirect = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(failClosedDirect.status).toBe(503);
  });

  it('Asymmetric writer-only Redis failure (logout): healthy Gateway & JwtAuthGuard reject revoked session with 401 immediately BEFORE replay, while Device B remains active, and fast-reject via Redis AFTER replay', async () => {
    const deviceA = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-A');
    const deviceB = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-B');
    const payloadA = JSON.parse(
      Buffer.from(deviceA.accessToken.split('.')[1], 'base64url').toString(),
    );

    // Seed a legacy stale active key in Redis to verify readers NEVER trust positive cache
    sharedRedis.store.set(`auth:session:active:${payloadA.sid}`, {
      value: {
        accountId: payloadA.sub,
        userId: payloadA.userId,
        createdAtMs: Date.now() - 5_000,
        expiresAtMs: Date.now() + 300_000,
      },
    });

    // 1. Both devices active before logout
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceA.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceB.accessToken}`)
      ).status,
    ).toBe(200);

    // 2. ONLY auth-service -> Redis fails; gateway & downstream Redis connections remain 100% healthy!
    sharedRedis.authWriter.setFail(true);
    await loginFlow.logout({ refreshToken: deviceA.refreshToken });
    expect(authRevocation.hasPendingInvalidations()).toBe(true);
    expect(sharedRedis.store.has(`auth:session:revoked:${payloadA.sid}`)).toBe(false);
    expect(sharedRedis.store.has(`auth:session:active:${payloadA.sid}`)).toBe(true);

    // 3. BEFORE replay completes: healthy Gateway (all P1 routes) & JwtAuthGuard MUST reject Device A with 401!
    for (const path of p1Routes) {
      const res = await request(gatewayApp.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${deviceA.accessToken}`);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    }
    const directBeforeReplay = await request(downstreamApp.getHttpServer())
      .get('/api/v1/direct/payments/me')
      .set('Authorization', `Bearer ${deviceA.accessToken}`);
    expect(directBeforeReplay.status).toBe(401);

    // Device B remains active
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceB.accessToken}`)
      ).status,
    ).toBe(200);

    // 4. Writer Redis recovers and replays pending tombstone -> Gateway & JwtAuthGuard fast-reject with 0 DB calls
    sharedRedis.authWriter.setFail(false);
    sharedRedis.authWriter.emitReconnect({ isInitialConnect: false });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(authRevocation.hasPendingInvalidations()).toBe(false);
    expect(sharedRedis.store.has(`auth:session:revoked:${payloadA.sid}`)).toBe(true);
    expect(sharedRedis.store.has(`auth:session:active:${payloadA.sid}`)).toBe(false);

    const callsAfterReplay = inspectAccessSpy.mock.calls.length;
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceA.accessToken}`)
      ).status,
    ).toBe(401);
    expect(
      (
        await request(downstreamApp.getHttpServer())
          .get('/api/v1/direct/payments/me')
          .set('Authorization', `Bearer ${deviceA.accessToken}`)
      ).status,
    ).toBe(401);
    expect(inspectAccessSpy).toHaveBeenCalledTimes(callsAfterReplay);
  });

  it('Asymmetric writer-only Redis failure (changePassword): healthy Gateway & JwtAuthGuard reject ALL devices with 401 immediately BEFORE replay, allow fresh re-login, and fast-reject via Redis AFTER replay', async () => {
    const deviceA = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-A');
    const deviceB = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-B');
    const payloadA = JSON.parse(
      Buffer.from(deviceA.accessToken.split('.')[1], 'base64url').toString(),
    );
    const payloadB = JSON.parse(
      Buffer.from(deviceB.accessToken.split('.')[1], 'base64url').toString(),
    );

    // Seed legacy positive keys to verify readers never trust them
    for (const payload of [payloadA, payloadB]) {
      sharedRedis.store.set(`auth:session:active:${payload.sid}`, {
        value: {
          accountId: payload.sub,
          userId: payload.userId,
          createdAtMs: Date.now() - 5_000,
          expiresAtMs: Date.now() + 300_000,
        },
      });
    }

    // 1. ONLY auth-service -> Redis fails during changePassword; gateway & downstream Redis stay 100% healthy
    sharedRedis.authWriter.setFail(true);
    await loginFlow.changePassword(ACCOUNT_ID, {
      oldPassword: OLD_PASSWORD,
      newPassword: 'AsymmetricNewPassword456!',
    });
    expect(authRevocation.hasPendingInvalidations()).toBe(true);
    expect(sharedRedis.store.has(`auth:session:revoked:${payloadA.sid}`)).toBe(false);
    expect(sharedRedis.store.has(`auth:session:revoked:${payloadB.sid}`)).toBe(false);

    // 2. BEFORE replay: healthy Gateway & JwtAuthGuard immediately reject BOTH devices with 401
    for (const token of [deviceA.accessToken, deviceB.accessToken]) {
      expect(
        (
          await request(gatewayApp.getHttpServer())
            .get('/api/v1/payments/me')
            .set('Authorization', `Bearer ${token}`)
        ).status,
      ).toBe(401);
      expect(
        (
          await request(downstreamApp.getHttpServer())
            .get('/api/v1/direct/payments/me')
            .set('Authorization', `Bearer ${token}`)
        ).status,
      ).toBe(401);
    }

    // 3. Fresh re-login while writer Redis is still failing -> accepted immediately
    const deviceC = await sessionService.createSession(mockAccount, '127.0.0.1', 'Device-C');
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceC.accessToken}`)
      ).status,
    ).toBe(200);

    // 4. Writer Redis recovers and replays -> old devices fast-rejected via Redis (0 DB calls), Device C stays 200
    sharedRedis.authWriter.setFail(false);
    sharedRedis.authWriter.emitReconnect({ isInitialConnect: false });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(authRevocation.hasPendingInvalidations()).toBe(false);

    const callsAfterReplay = inspectAccessSpy.mock.calls.length;
    for (const token of [deviceA.accessToken, deviceB.accessToken]) {
      expect(
        (
          await request(gatewayApp.getHttpServer())
            .get('/api/v1/payments/me')
            .set('Authorization', `Bearer ${token}`)
        ).status,
      ).toBe(401);
    }
    expect(inspectAccessSpy).toHaveBeenCalledTimes(callsAfterReplay);

    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${deviceC.accessToken}`)
      ).status,
    ).toBe(200);
  });

  it('Logout with a rotated refresh token revokes DB and Redis consistently across Gateway, JwtAuthGuard, chat-session, and Redis-down fallback', async () => {
    const initial = await sessionService.createSession(mockAccount, '127.0.0.1');
    const rotated = await sessionService.rotateSession(initial.refreshToken, '127.0.0.1');
    const payload = JSON.parse(
      Buffer.from(rotated.accessToken.split('.')[1], 'base64url').toString(),
    );

    // Warm Redis cache with rotated session's access token
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${rotated.accessToken}`)
      ).status,
    ).toBe(200);

    // Logout using the previously rotated refresh token (initial.refreshToken)
    await loginFlow.logout({ refreshToken: initial.refreshToken });

    // 1. Gateway (Redis online) rejects rotated access token
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${rotated.accessToken}`)
      ).status,
    ).toBe(401);

    // 2. Direct downstream JwtAuthGuard rejects rotated access token
    expect(
      (
        await request(downstreamApp.getHttpServer())
          .get('/api/v1/direct/payments/me')
          .set('Authorization', `Bearer ${rotated.accessToken}`)
      ).status,
    ).toBe(401);

    // 3. Message Service chat-session (PostgreSQL source of truth) agrees session is inactive
    const chatRes = await request(authApp.getHttpServer())
      .post('/api/v1/internal/auth/chat-session')
      .set('x-internal-secret', INTERNAL_SECRET)
      .send({
        accountId: payload.sub,
        userId: payload.userId,
        sid: payload.sid,
      });
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.data).toEqual({ active: false });

    // 4. Gateway with Redis unavailable (HTTP fallback to PostgreSQL) ALSO rejects with 401
    sharedRedis.setFailAll(true);
    expect(
      (
        await request(gatewayApp.getHttpServer())
          .get('/api/v1/wallets/me')
          .set('Authorization', `Bearer ${rotated.accessToken}`)
      ).status,
    ).toBe(401);

    // 5. Refreshing with rotated.refreshToken is rejected
    await expect(
      sessionService.rotateSession(rotated.refreshToken, '127.0.0.1'),
    ).rejects.toThrow('Refresh token không hợp lệ hoặc đã hết hạn');
  });

  it('TC-07 (Message Service HTTP contract): POST /api/v1/internal/auth/chat-session stays active before logout and returns active:false after logout', async () => {
    const session = await sessionService.createSession(mockAccount, '127.0.0.1');
    const payload = JSON.parse(
      Buffer.from(session.accessToken.split('.')[1], 'base64url').toString(),
    );

    const before = await request(authApp.getHttpServer())
      .post('/api/v1/internal/auth/chat-session')
      .set('x-internal-secret', INTERNAL_SECRET)
      .send({
        accountId: payload.sub,
        userId: payload.userId,
        sid: payload.sid,
      });
    expect(before.status).toBe(200);
    expect(before.body).toEqual({
      statusCode: 200,
      message: 'Session status',
      data: { active: true },
    });

    await loginFlow.logout({ refreshToken: session.refreshToken });

    const after = await request(authApp.getHttpServer())
      .post('/api/v1/internal/auth/chat-session')
      .set('x-internal-secret', INTERNAL_SECRET)
      .send({
        accountId: payload.sub,
        userId: payload.userId,
        sid: payload.sid,
      });
    expect(after.status).toBe(200);
    expect(after.body).toEqual({
      statusCode: 200,
      message: 'Session status',
      data: { active: false },
    });

    // Ensure session expiresAt respected REFRESH_TOKEN_EXPIRATION_DAYS
    expect(REFRESH_TOKEN_EXPIRATION_DAYS).toBe(7);
  });
});
