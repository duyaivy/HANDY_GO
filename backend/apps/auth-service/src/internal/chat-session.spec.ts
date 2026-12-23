import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import {
  REFRESH_TOKEN_EXPIRATION_DAYS,
  TokenSignerService,
  TokenVerifierService,
} from '@app/auth';
import { SessionService } from '../common/session/session.service.js';
import { ChatSessionController } from './chat-session.controller.js';

const ids = {
  accountId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  sid: '33333333-3333-4333-8333-333333333333',
};
const sidB = '44444444-4444-4444-8444-444444444444';

describe('chat session introspection & Message Service compatibility (HG-100 Task 4)', () => {
  it('rejects revoked session without consulting trust', async () => {
    const trust = { confirmUserStatus: vi.fn() };
    const service = new SessionService(
      { refreshSession: { findFirst: vi.fn().mockResolvedValue(null) } } as any,
      {} as any,
      trust as any,
    );
    expect(await service.inspectChatSession(ids)).toEqual({ active: false });
    expect(trust.confirmUserStatus).not.toHaveBeenCalled();
  });

  it('checks live marketplace status before granting access', async () => {
    const trust = {
      confirmUserStatus: vi.fn().mockRejectedValue(new Error('suspended')),
    };
    const service = new SessionService(
      {
        refreshSession: {
          findFirst: vi.fn().mockResolvedValue({
            account: { userId: ids.userId, status: 'active', roles: [] },
          }),
        },
      } as any,
      {} as any,
      trust as any,
    );
    await expect(service.inspectChatSession(ids)).rejects.toThrow();
  });

  it('returns { active: false } from inspectChatSession after logout (revokeSession) and changePassword (revokeAllSessions)', async () => {
    const jwtService = new JwtService();
    const signer = new TokenSignerService(jwtService);
    const verifier = new TokenVerifierService(jwtService);
    const trust = { confirmUserStatus: vi.fn().mockResolvedValue(undefined) };

    const now = Date.now();
    const refreshA = await signer.signRefreshToken({
      accountId: ids.accountId,
      userId: ids.userId,
      sessionId: ids.sid,
    });
    const refreshB = await signer.signRefreshToken({
      accountId: ids.accountId,
      userId: ids.userId,
      sessionId: sidB,
    });

    const rows = new Map([
      [
        ids.sid,
        {
          id: ids.sid,
          accountId: ids.accountId,
          refreshTokenHash: signer.hashToken(refreshA),
          createdAt: new Date(now - 10_000),
          expiresAt: new Date(now + REFRESH_TOKEN_EXPIRATION_DAYS * 86_400_000),
          revokedAt: null as Date | null,
          account: {
            userId: ids.userId,
            status: 'active',
            roles: [{ role: { name: 'Customer' } }],
          },
        },
      ],
      [
        sidB,
        {
          id: sidB,
          accountId: ids.accountId,
          refreshTokenHash: signer.hashToken(refreshB),
          createdAt: new Date(now - 5_000),
          expiresAt: new Date(now + REFRESH_TOKEN_EXPIRATION_DAYS * 86_400_000),
          revokedAt: null as Date | null,
          account: {
            userId: ids.userId,
            status: 'active',
            roles: [{ role: { name: 'Customer' } }],
          },
        },
      ],
    ]);

    const db: any = {
      refreshSession: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const row of rows.values()) {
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
          [...rows.values()]
            .filter((r) => r.accountId === where.accountId && r.revokedAt === null)
            .map((r) => ({ id: r.id })),
        ),
        updateMany: vi.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of rows.values()) {
            if (where.id && row.id !== where.id) continue;
            if (where.refreshTokenHash && row.refreshTokenHash !== where.refreshTokenHash) continue;
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (data.revokedAt) row.revokedAt = data.revokedAt;
            count++;
          }
          return { count };
        }),
      },
    };

    const service = new SessionService(db, signer, trust as any, verifier);

    // 1. Both sessions active before revocation
    expect(await service.inspectChatSession(ids)).toEqual({ active: true });
    expect(trust.confirmUserStatus).toHaveBeenCalledWith(
      ids.userId,
      ['Customer'],
      1500,
      true,
    );

    // 2. Logout session A using a rotated refresh token -> DB revokes SID A, inspectChatSession returns { active: false } for A, { active: true } for B
    trust.confirmUserStatus.mockClear();
    rows.get(ids.sid)!.refreshTokenHash = signer.hashToken('rotated-refresh-token-v2');
    await service.revokeSession(refreshA);
    expect(await service.inspectChatSession(ids)).toEqual({ active: false });
    expect(trust.confirmUserStatus).not.toHaveBeenCalled();
    expect(
      await service.inspectChatSession({ ...ids, sid: sidB }),
    ).toEqual({ active: true });

    // 3. Change password (revokeAllSessions) -> inspectChatSession returns { active: false } for B as well
    trust.confirmUserStatus.mockClear();
    await service.revokeAllSessions(ids.accountId);
    expect(
      await service.inspectChatSession({ ...ids, sid: sidB }),
    ).toEqual({ active: false });
    expect(trust.confirmUserStatus).not.toHaveBeenCalled();
  });

  it('preserves POST /internal/auth/chat-session controller contract and single-arg TokenVerifierService construction', async () => {
    // Exact constructor invocation used by apps/message-service/src/main.ts
    const jwtService = new JwtService();
    const verifier = new TokenVerifierService(jwtService);
    const signer = new TokenSignerService(jwtService);

    const { token } = await signer.signAccessToken({
      accountId: ids.accountId,
      userId: ids.userId,
      sessionId: ids.sid,
      roles: ['Customer'],
      permissions: ['auth:me'],
    });
    const verified = await verifier.verifyAccessToken(token);
    expect(verified.sub).toBe(ids.accountId);
    expect(verified.userId).toBe(ids.userId);
    expect(verified.sid).toBe(ids.sid);

    const sessions = {
      inspectChatSession: vi.fn().mockResolvedValue({ active: true }),
    } as any;
    const config = { internalServiceSecret: 'chat-internal-secret' } as any;
    const controller = new ChatSessionController(sessions, config);

    await expect(controller.inspect(ids, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      controller.inspect({ ...ids, extra: 'forbidden' }, 'chat-internal-secret'),
    ).rejects.toThrow(BadRequestException);

    const response = await controller.inspect(ids, 'chat-internal-secret');
    expect(response).toEqual({
      statusCode: 200,
      message: 'Session status',
      data: { active: true },
    });
    expect(sessions.inspectChatSession).toHaveBeenCalledWith(ids);
  });
});
