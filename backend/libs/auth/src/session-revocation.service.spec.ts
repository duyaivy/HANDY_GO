import { describe, expect, it, vi } from 'vitest';
import {
  buildAccountRevokedBeforeKey,
  buildActiveSessionCacheKey,
  buildRevokedSessionCacheKey,
  HttpSessionStatusAuthority,
  SessionRevocationService,
  type SessionCacheStore,
  type SessionStatusAuthority,
} from './index.js';

function createInMemoryCache(nowRef: { value: number }) {
  const store = new Map<string, { value: unknown; expiresAtMs?: number; ttlSeconds?: number }>();

  const cache: SessionCacheStore & {
    raw: typeof store;
  } = {
    raw: store,
    get: vi.fn(async <T>(key: string): Promise<T | null> => {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAtMs !== undefined && entry.expiresAtMs <= nowRef.value) {
        store.delete(key);
        return null;
      }
      return entry.value as T;
    }),
    set: vi.fn(async (key: string, value: unknown, ttlSeconds?: number) => {
      store.set(key, {
        value,
        ttlSeconds,
        expiresAtMs:
          ttlSeconds && ttlSeconds > 0
            ? nowRef.value + ttlSeconds * 1000
            : undefined,
      });
    }),
    del: vi.fn(async (key: string | string[]) => {
      const keys = Array.isArray(key) ? key : [key];
      for (const k of keys) {
        store.delete(k);
      }
    }),
  };

  return cache;
}

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SID_A = '33333333-3333-4333-8333-333333333333';
const SID_B = '44444444-4444-4444-8444-444444444444';
const SID_C = '55555555-5555-4555-8555-555555555555';

describe('SessionRevocationService & HttpSessionStatusAuthority (HG-100 Task 2)', () => {
  it('rejects tokens with missing or non-UUID sid/accountId/userId without querying cache or authority', async () => {
    const now = { value: 1_700_000_000_000 };
    const cache = createInMemoryCache(now);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(),
    };
    const service = new SessionRevocationService(cache, authority, {
      now: () => now.value,
    });

    const missingSid = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: undefined,
    });
    expect(missingSid).toEqual({
      active: false,
      reason: 'MISSING_SESSION_CLAIMS',
      source: 'validation',
    });

    const invalidSid = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: 'not-a-uuid',
    });
    expect(invalidSid).toEqual({
      active: false,
      reason: 'MISSING_SESSION_CLAIMS',
      source: 'validation',
    });

    expect(cache.get).not.toHaveBeenCalled();
    expect(authority.inspectSession).not.toHaveBeenCalled();
  });

  it('caches active session with TTL bounded by token exp and session expiresAt, then serves from Redis cache', async () => {
    const now = { value: 1_700_000_000_000 };
    const cache = createInMemoryCache(now);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockResolvedValue({
        active: true,
        createdAtMs: now.value - 60_000,
        expiresAtMs: now.value + 7 * 86_400_000,
      }),
    };
    const service = new SessionRevocationService(cache, authority, {
      activeCacheTtlSeconds: 300,
      now: () => now.value,
    });

    // Token has only 120s left -> cache TTL must not exceed 120s
    const tokenExp = Math.floor(now.value / 1000) + 120;
    const first = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
      tokenExp,
    });
    expect(first).toEqual({ active: true, source: 'authority' });
    expect(authority.inspectSession).toHaveBeenCalledTimes(1);

    const cachedEntry = cache.raw.get(buildActiveSessionCacheKey(SID_A));
    expect(cachedEntry?.ttlSeconds).toBe(120);

    // Second call hits Redis cache without querying authority again
    const second = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
      tokenExp,
    });
    expect(second).toEqual({ active: true, source: 'redis_cache' });
    expect(authority.inspectSession).toHaveBeenCalledTimes(1);
  });

  it('immediately invalidates a single revoked session on logout while preserving other device sessions', async () => {
    const now = { value: 1_700_000_000_000 };
    const cache = createInMemoryCache(now);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockResolvedValue({
        active: true,
        createdAtMs: now.value - 10_000,
        expiresAtMs: now.value + 3_600_000,
      }),
    };
    const service = new SessionRevocationService(cache, authority, {
      now: () => now.value,
    });

    // Both Device A and Device B are verified and cached active
    expect(
      (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A })).active,
    ).toBe(true);
    expect(
      (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B })).active,
    ).toBe(true);

    // Device A logs out -> immediate invalidation
    await service.invalidateSession(SID_A, now.value);
    expect(cache.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);
    expect(cache.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(true);

    // Device A is rejected immediately from Redis tombstone
    const afterLogoutA = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });
    expect(afterLogoutA).toEqual({
      active: false,
      reason: 'SESSION_REVOKED',
      source: 'redis_revoked',
    });

    // Device B remains active
    const afterLogoutB = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_B,
    });
    expect(afterLogoutB).toEqual({ active: true, source: 'redis_cache' });
  });

  it('immediately invalidates all account sessions on changePassword and still permits fresh re-login in the same second', async () => {
    const now = { value: 1_700_000_000_200 };
    const cache = createInMemoryCache(now);
    const activeInDb = new Map<string, { createdAtMs: number; expiresAtMs: number }>([
      [SID_A, { createdAtMs: now.value - 60_000, expiresAtMs: now.value + 3_600_000 }],
      [SID_B, { createdAtMs: now.value - 30_000, expiresAtMs: now.value + 3_600_000 }],
      [SID_C, { createdAtMs: now.value - 5_000, expiresAtMs: now.value + 3_600_000 }],
    ]);

    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) => {
        const row = activeInDb.get(sid);
        if (!row) return { active: false };
        return { active: true, ...row };
      }),
    };
    const service = new SessionRevocationService(cache, authority, {
      now: () => now.value,
    });

    // Warm cache for SID_A, SID_B, SID_C
    for (const sid of [SID_A, SID_B, SID_C]) {
      expect(
        (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid })).active,
      ).toBe(true);
    }

    // Revoke all sessions (suppose SID_C was somehow missing from explicit list, still caught by account revoked-before!)
    activeInDb.clear();
    await service.invalidateAccountSessions(ACCOUNT_ID, [SID_A, SID_B], now.value);
    expect(cache.raw.has(buildAccountRevokedBeforeKey(ACCOUNT_ID))).toBe(true);

    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // SID_C was still in active cache with createdAtMs <= revokedBeforeMs -> rejected by account revoked-before & evicted!
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: false, reason: 'ACCOUNT_REVOKED', source: 'redis_revoked' });
    expect(cache.raw.has(buildActiveSessionCacheKey(SID_C))).toBe(false);

    // User immediately re-logs in 600ms later (same Unix second!) with a brand-new session
    const sidNew = '66666666-6666-4666-8666-666666666666';
    now.value += 600;
    activeInDb.set(sidNew, {
      createdAtMs: now.value,
      expiresAtMs: now.value + 7 * 86_400_000,
    });

    const newSessionCheck = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: sidNew,
    });
    expect(newSessionCheck).toEqual({ active: true, source: 'authority' });

    // Subsequent check hits Redis cache cleanly
    const cachedNewCheck = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: sidNew,
    });
    expect(cachedNewCheck).toEqual({ active: true, source: 'redis_cache' });
  });

  it('prevents concurrent revocation race condition from resurrecting a revoked session in cache', async () => {
    const now = { value: 1_700_000_000_000 };
    const cache = createInMemoryCache(now);

    let resolveAuthority!: (val: { active: boolean; createdAtMs: number; expiresAtMs: number }) => void;
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveAuthority = resolve;
          }),
      ),
    };

    const service = new SessionRevocationService(cache, authority, {
      now: () => now.value,
    });

    // Request starts checking SID_A (cache miss -> authority in-flight)
    const pendingCheck = service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });

    // Wait a microtask so authority.inspectSession is invoked
    await Promise.resolve();
    await Promise.resolve();

    // User logs out while authority call is still in-flight
    await service.invalidateSession(SID_A, now.value);

    // Stale authority response arrives saying active: true
    resolveAuthority({
      active: true,
      createdAtMs: now.value - 5_000,
      expiresAtMs: now.value + 3_600_000,
    });

    const result = await pendingCheck;
    expect(result).toEqual({
      active: false,
      reason: 'SESSION_REVOKED',
      source: 'redis_revoked',
    });
    expect(cache.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);
  });

  it('falls back to authority when Redis errors, and fails closed when authority is unavailable', async () => {
    const brokenCache: SessionCacheStore = {
      get: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      del: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    };

    const workingAuthority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockResolvedValue({
        active: true,
        createdAtMs: Date.now() - 1_000,
        expiresAtMs: Date.now() + 60_000,
      }),
    };

    const serviceWithWorkingAuthority = new SessionRevocationService(
      brokenCache,
      workingAuthority,
    );
    expect(
      await serviceWithWorkingAuthority.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({ active: true, source: 'authority' });

    const failingAuthority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockRejectedValue(new Error('Auth service timeout')),
    };
    const serviceWithFailingAuthority = new SessionRevocationService(
      brokenCache,
      failingAuthority,
    );
    expect(
      await serviceWithFailingAuthority.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({
      active: false,
      reason: 'SESSION_CHECK_UNAVAILABLE',
      source: 'fallback_error',
    });

    // No authority configured at all -> fail-closed
    const serviceWithoutAuthority = new SessionRevocationService(brokenCache);
    expect(
      await serviceWithoutAuthority.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      }),
    ).toEqual({
      active: false,
      reason: 'SESSION_CHECK_UNAVAILABLE',
      source: 'fallback_error',
    });
  });

  describe('HttpSessionStatusAuthority', () => {
    it('calls POST /api/v1/internal/auth/session-status with x-internal-secret and parses valid response', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          statusCode: 200,
          message: 'Access session status',
          data: {
            active: true,
            createdAtMs: 1_700_000_000_000,
            expiresAtMs: 1_700_604_800_000,
          },
        }),
      });

      const authority = new HttpSessionStatusAuthority({
        authServiceUrl: 'http://auth-service:3001/',
        internalSecret: 'super-secret-value',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const result = await authority.inspectSession({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      });

      expect(result).toEqual({
        active: true,
        createdAtMs: 1_700_000_000_000,
        expiresAtMs: 1_700_604_800_000,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://auth-service:3001/api/v1/internal/auth/session-status',
        expect.objectContaining({
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-secret': 'super-secret-value',
          },
          body: JSON.stringify({
            accountId: ACCOUNT_ID,
            userId: USER_ID,
            sid: SID_A,
          }),
        }),
      );
    });

    it('throws on missing secret, non-2xx status, or malformed payload so caller fails closed', async () => {
      const noSecretAuthority = new HttpSessionStatusAuthority({
        authServiceUrl: 'http://auth-service:3001',
        internalSecret: '',
        fetchImpl: vi.fn() as unknown as typeof fetch,
      });
      await expect(
        noSecretAuthority.inspectSession({
          accountId: ACCOUNT_ID,
          userId: USER_ID,
          sid: SID_A,
        }),
      ).rejects.toThrow('INTERNAL_SERVICE_SECRET is not configured');

      const errorHttpAuthority = new HttpSessionStatusAuthority({
        authServiceUrl: 'http://auth-service:3001',
        internalSecret: 'secret',
        fetchImpl: vi.fn().mockResolvedValue({
          ok: false,
          status: 503,
        }) as unknown as typeof fetch,
      });
      await expect(
        errorHttpAuthority.inspectSession({
          accountId: ACCOUNT_ID,
          userId: USER_ID,
          sid: SID_A,
        }),
      ).rejects.toThrow('HTTP 503');

      const malformedAuthority = new HttpSessionStatusAuthority({
        authServiceUrl: 'http://auth-service:3001',
        internalSecret: 'secret',
        fetchImpl: vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ data: { somethingElse: true } }),
        }) as unknown as typeof fetch,
      });
      await expect(
        malformedAuthority.inspectSession({
          accountId: ACCOUNT_ID,
          userId: USER_ID,
          sid: SID_A,
        }),
      ).rejects.toThrow('Invalid session-status response envelope');
    });
  });
});
