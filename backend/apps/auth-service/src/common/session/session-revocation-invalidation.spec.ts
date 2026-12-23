import { describe, expect, it, vi, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  AuthModule,
  AuthSignerModule,
  REFRESH_TOKEN_EXPIRATION_DAYS,
  SESSION_CACHE_STORE,
  SESSION_STATUS_AUTHORITY,
  SessionRevocationService,
  TokenSignerService,
  type SessionCacheStore,
} from '@app/auth';
import { AuthPrismaService } from '@app/database';
import { SessionService } from './session.service.js';
import { UserTrustClient } from '../rpc/user-trust.client.js';
import { LoginFlowService } from '../../login/login-flow.service.js';
import { PasswordResetFlowService } from '../../otp/password-reset-flow.service.js';
import { RateLimiterService } from '../rate-limit/rate-limiter.service.js';
import { LoginLockoutService } from '../security/login-lockout.service.js';
import { OtpService } from '../../otp/otp.service.js';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SID_A = '33333333-3333-4333-8333-333333333333';
const SID_B = '44444444-4444-4444-8444-444444444444';

function createMemoryRedis(): SessionCacheStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: vi.fn(async <T>(key: string) => (map.has(key) ? (map.get(key) as T) : null)),
    set: vi.fn(async (key: string, value: unknown) => {
      map.set(key, value);
    }),
    del: vi.fn(async (key: string | string[]) => {
      for (const k of Array.isArray(key) ? key : [key]) {
        map.delete(k);
      }
    }),
  };
}

describe('SessionService + SessionRevocationService Redis invalidation (HG-100 Task 2)', () => {
  let module: TestingModule;
  let sessionService: SessionService;
  let revocationService: SessionRevocationService;
  let tokenSigner: TokenSignerService;
  let redis: ReturnType<typeof createMemoryRedis>;
  let dbSessions: Map<
    string,
    {
      id: string;
      accountId: string;
      refreshTokenHash: string;
      createdAt: Date;
      expiresAt: Date;
      revokedAt: Date | null;
      account: { userId: string; status: string };
    }
  >;
  let dbMock: any;

  beforeEach(async () => {
    redis = createMemoryRedis();
    dbSessions = new Map();

    dbMock = {
      account: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      refreshSession: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const row of dbSessions.values()) {
            if (where.refreshTokenHash && row.refreshTokenHash !== where.refreshTokenHash) {
              continue;
            }
            if (where.id && row.id !== where.id) continue;
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) continue;
            if (where.createdAt?.gt && !(row.createdAt > where.createdAt.gt)) continue;
            if (where.account?.userId && row.account.userId !== where.account.userId) continue;
            if (where.account?.status && row.account.status !== where.account.status) continue;
            return row;
          }
          return null;
        }),
        findMany: vi.fn(async ({ where }: any) => {
          const out: Array<{ id: string }> = [];
          for (const row of dbSessions.values()) {
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            out.push({ id: row.id });
          }
          return out;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = dbSessions.get(where.id);
          if (row && data.revokedAt) row.revokedAt = data.revokedAt;
          return row;
        }),
        updateMany: vi.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of dbSessions.values()) {
            if (where.refreshTokenHash && row.refreshTokenHash !== where.refreshTokenHash) {
              continue;
            }
            if (where.accountId && row.accountId !== where.accountId) continue;
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            if (data.revokedAt) row.revokedAt = data.revokedAt;
            count++;
          }
          return { count };
        }),
      },
      $transaction: vi.fn(),
    };

    module = await Test.createTestingModule({
      imports: [AuthModule, AuthSignerModule],
      providers: [
        { provide: AuthPrismaService, useValue: dbMock },
        { provide: UserTrustClient, useValue: { confirmUserStatus: vi.fn() } },
        { provide: SESSION_CACHE_STORE, useValue: redis },
        {
          provide: SESSION_STATUS_AUTHORITY,
          useFactory: () => ({
            inspectSession: (input: { accountId: string; userId: string; sid: string }) =>
              sessionService.inspectAccessSession(input),
          }),
        },
        SessionRevocationService,
        SessionService,
      ],
    }).compile();

    sessionService = module.get(SessionService);
    revocationService = module.get(SessionRevocationService);
    tokenSigner = module.get(TokenSignerService);
  });

  async function seedActiveSession(sid: string, createdAt = new Date(Date.now() - 5_000)) {
    const refreshToken = await tokenSigner.signRefreshToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: sid,
    });
    const hash = tokenSigner.hashToken(refreshToken);
    dbSessions.set(sid, {
      id: sid,
      accountId: ACCOUNT_ID,
      refreshTokenHash: hash,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + REFRESH_TOKEN_EXPIRATION_DAYS * 86_400_000),
      revokedAt: null,
      account: { userId: USER_ID, status: 'active' },
    });
    return refreshToken;
  }

  it('logout (revokeSession) immediately invalidates cached session A without affecting session B', async () => {
    const refreshA = await seedActiveSession(SID_A);
    await seedActiveSession(SID_B);

    // Warm Redis cache for both sessions
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });

    // Confirm both are cached
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // Logout Device A using its refreshToken
    await sessionService.revokeSession(refreshA);

    // Device A is rejected immediately from Redis revocation tombstone
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Device B remains active
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'redis_cache' });
  });

  it('changePassword inside external Prisma transaction only writes revocation tombstones after commit and rejects all devices', async () => {
    await seedActiveSession(SID_A);
    await seedActiveSession(SID_B);

    // Warm Redis cache for both devices
    await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A });
    await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B });

    const oldPassword = 'OldPassword123!';
    const passwordHash = await bcrypt.hash(oldPassword, 4);
    dbMock.account.findUnique.mockResolvedValue({
      id: ACCOUNT_ID,
      userId: USER_ID,
      status: 'active',
      passwordHash,
    });

    // Separate tx object (tx !== dbMock) to verify transaction-safe invalidation ordering
    const txObj = {
      account: { update: vi.fn().mockResolvedValue({}) },
      refreshSession: {
        findMany: dbMock.refreshSession.findMany,
        updateMany: dbMock.refreshSession.updateMany,
      },
    };
    dbMock.$transaction.mockImplementation(async (cb: (tx: any) => Promise<any>) => cb(txObj));

    const loginFlow = new LoginFlowService(
      dbMock,
      {} as RateLimiterService,
      {} as LoginLockoutService,
      {} as OtpService,
      {} as UserTrustClient,
      sessionService,
    );

    await loginFlow.changePassword(ACCOUNT_ID, {
      oldPassword,
      newPassword: 'NewPassword456!',
    });

    // Both Device A and Device B must be immediately rejected via Redis revocation
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
  });

  it('transaction rollback during changePassword does NOT leave revocation tombstones in Redis', async () => {
    await seedActiveSession(SID_A);
    await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A });

    const oldPassword = 'OldPassword123!';
    const passwordHash = await bcrypt.hash(oldPassword, 4);
    dbMock.account.findUnique.mockResolvedValue({
      id: ACCOUNT_ID,
      userId: USER_ID,
      status: 'active',
      passwordHash,
    });

    // Simulate a transaction that calls revokeAllSessions(tx) and then fails before commit (DB rolls back)
    const txObj = {
      account: { update: vi.fn().mockResolvedValue({}) },
      refreshSession: {
        findMany: vi.fn().mockResolvedValue([{ id: SID_A }]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }), // simulated rolled-back write
      },
    };
    dbMock.$transaction.mockImplementation(async (cb: (tx: any) => Promise<any>) => {
      await cb(txObj);
      throw new Error('DB commit failed - rolled back');
    });

    const loginFlow = new LoginFlowService(
      dbMock,
      {} as RateLimiterService,
      {} as LoginLockoutService,
      {} as OtpService,
      {} as UserTrustClient,
      sessionService,
    );

    await expect(
      loginFlow.changePassword(ACCOUNT_ID, {
        oldPassword,
        newPassword: 'NewPassword456!',
      }),
    ).rejects.toThrow('DB commit failed');

    // Active cache was evicted (harmless miss), NOT tombstoned, so DB truth still accepts SID_A!
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
  });

  it('rotateSession invalidates Redis immediately when session hits 7-day absolute limit', async () => {
    const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000);
    const refreshA = await seedActiveSession(SID_A, eightDaysAgo);
    // Give expiresAt in the future to trigger the absolute 7-day check branch in rotateSession
    dbSessions.get(SID_A)!.expiresAt = new Date(Date.now() + 60_000);

    await expect(sessionService.rotateSession(refreshA)).rejects.toThrow(
      'Phiên đăng nhập đã hết hạn 7 ngày',
    );

    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
  });

  it('resetPassword immediately invalidates all account sessions after commit and does not invalidate if grant consumption fails', async () => {
    await seedActiveSession(SID_A);
    await seedActiveSession(SID_B);

    await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A });
    await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B });

    const grant = {
      id: 'grant-1',
      accountId: ACCOUNT_ID,
      tokenHash: 'hashed-reset-token',
      isUsed: false,
      expiresAt: new Date(Date.now() + 600_000),
    };

    const txObj = {
      refreshSession: {
        findMany: dbMock.refreshSession.findMany,
        updateMany: dbMock.refreshSession.updateMany,
      },
    };

    const repoMock: any = {
      findGrantByTokenHash: vi.fn().mockResolvedValue(grant),
      completePasswordReset: vi.fn(async ({ revokeSessions }: any) => {
        await revokeSessions(txObj);
        return true;
      }),
    };

    const resetFlow = new PasswordResetFlowService(
      repoMock,
      { hash: vi.fn().mockResolvedValue('new-hash') } as any,
      { hashToken: vi.fn().mockReturnValue('hashed-reset-token') } as any,
      {} as any,
      {} as any,
      sessionService,
      {} as any,
    );

    await resetFlow.resetPassword({
      resetToken: 'raw-reset-token',
      newPassword: 'ResetPassword789!',
    });

    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Also confirm failed grant consumption (completePasswordReset returns false) does not tombstone active sessions
    const sidC = '55555555-5555-4555-8555-555555555555';
    redis.map.clear();
    await seedActiveSession(sidC);
    repoMock.completePasswordReset.mockResolvedValueOnce(false);

    await expect(
      resetFlow.resetPassword({
        resetToken: 'raw-reset-token',
        newPassword: 'ResetPassword789!',
      }),
    ).rejects.toThrow('Mã xác thực đặt lại mật khẩu đã được sử dụng hoặc đã hết hạn.');

    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: sidC }),
    ).toEqual({ active: true, source: 'authority' });
  });

  it('inspectAccessSession rejects revoked, expired, suspended-account, and mismatched-userId sessions', async () => {
    await seedActiveSession(SID_A);

    const active = await sessionService.inspectAccessSession({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });
    expect(active.active).toBe(true);
    expect(typeof active.createdAtMs).toBe('number');
    expect(typeof active.expiresAtMs).toBe('number');

    // Mismatched userId
    expect(
      await sessionService.inspectAccessSession({
        accountId: ACCOUNT_ID,
        userId: '99999999-9999-4999-8999-999999999999',
        sid: SID_A,
      }),
    ).toEqual({ active: false });

    // Suspended account
    dbSessions.get(SID_A)!.account.status = 'suspended';
    expect(
      await sessionService.inspectAccessSession({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({ active: false });

    // Expired session
    dbSessions.get(SID_A)!.account.status = 'active';
    dbSessions.get(SID_A)!.expiresAt = new Date(Date.now() - 1000);
    expect(
      await sessionService.inspectAccessSession({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({ active: false });

    // Revoked session
    dbSessions.get(SID_A)!.expiresAt = new Date(Date.now() + 60_000);
    dbSessions.get(SID_A)!.revokedAt = new Date();
    expect(
      await sessionService.inspectAccessSession({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({ active: false });
  });

  it('revokeSession falls back to cryptographically verified refresh JWT sid when DB hash is absent, and ignores forged JWTs', async () => {
    const validRefreshJwt = await tokenSigner.signRefreshToken({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sessionId: SID_A,
    });
    // DB has no matching hash row (e.g. already rotated)
    await sessionService.revokeSession(validRefreshJwt);
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Forged / malformed JWT does not throw and does not taint SID_B
    await seedActiveSession(SID_B);
    await expect(
      sessionService.revokeSession('eyJhbGciOiJSUzI1NiJ9.eyJzaWQiOiI0NDQ0NDQ0NC00NDQ0LTQ0NDQtODQ0NC00NDQ0NDQ0NDQ0NDQifQ.forged'),
    ).resolves.toBeUndefined();
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });
  });

  it('logout and changePassword do not lose revocation state when Redis write/del fails and Redis later recovers with warm cache', async () => {
    const refreshA = await seedActiveSession(SID_A);
    await seedActiveSession(SID_B);

    // Warm Redis cache for both sessions
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // Simulate Redis failing del/set during logout of SID_A while warm active:{SID_A} stays in Redis
    const origSet = redis.set.getMockImplementation()!;
    const origDel = redis.del.getMockImplementation()!;
    redis.set.mockImplementation(async () => {
      throw new Error('Redis is not connected');
    });
    redis.del.mockImplementation(async () => {
      throw new Error('Redis is not connected');
    });

    await sessionService.revokeSession(refreshA);
    expect(revocationService.hasPendingInvalidations()).toBe(true);
    expect(redis.map.has(`auth:session:active:${SID_A}`)).toBe(true);

    // Redis recovers (stale active:{SID_A} still in map!)
    redis.set.mockImplementation(origSet);
    redis.del.mockImplementation(origDel);

    // SID_A MUST remain rejected (never served from stale active cache)
    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(redis.map.has(`auth:session:active:${SID_A}`)).toBe(false);

    // Now test changePassword failing Redis write/del and recovering
    redis.set.mockImplementation(async () => {
      throw new Error('Redis write timeout');
    });
    redis.del.mockImplementation(async () => {
      throw new Error('Redis del timeout');
    });

    const oldPassword = 'OldPassword123!';
    const passwordHash = await bcrypt.hash(oldPassword, 4);
    dbMock.account.findUnique.mockResolvedValue({
      id: ACCOUNT_ID,
      userId: USER_ID,
      status: 'active',
      passwordHash,
    });
    const txObj = {
      account: { update: vi.fn().mockResolvedValue({}) },
      refreshSession: {
        findMany: dbMock.refreshSession.findMany,
        updateMany: dbMock.refreshSession.updateMany,
      },
    };
    dbMock.$transaction.mockImplementation(async (cb: (tx: any) => Promise<any>) => cb(txObj));

    const loginFlow = new LoginFlowService(
      dbMock,
      {} as RateLimiterService,
      {} as LoginLockoutService,
      {} as OtpService,
      {} as UserTrustClient,
      sessionService,
    );

    await loginFlow.changePassword(ACCOUNT_ID, {
      oldPassword,
      newPassword: 'NewPassword456!',
    });
    expect(revocationService.hasPendingInvalidations()).toBe(true);

    // Recover Redis -> SID_B must be rejected immediately, never accepted from stale cache
    redis.set.mockImplementation(origSet);
    redis.del.mockImplementation(origDel);

    expect(
      await revocationService.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(revocationService.hasPendingInvalidations()).toBe(false);
    revocationService.onModuleDestroy();
  });
});
