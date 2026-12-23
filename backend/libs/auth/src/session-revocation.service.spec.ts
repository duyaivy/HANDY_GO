import { describe, expect, it, vi } from 'vitest';
import {
  buildAccountRevokedBeforeKey,
  buildActiveSessionCacheKey,
  buildRevokedSessionCacheKey,
  HttpSessionStatusAuthority,
  SESSION_CACHE_EPOCH_KEY,
  SESSION_CACHE_VALID_AFTER_KEY,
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

  it('distinguishes Redis read errors from cache misses and never trusts active cache when tombstone read fails', async () => {
    const now = { value: 1_700_000_000_000 };
    const cache = createInMemoryCache(now);
    let authorityActive = true;
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async () =>
        authorityActive
          ? {
              active: true,
              createdAtMs: now.value - 5_000,
              expiresAtMs: now.value + 3_600_000,
            }
          : { active: false },
      ),
    };

    let failRevokedRead = false;
    const flakyCache: SessionCacheStore = {
      get: cache.get,
      set: cache.set,
      del: cache.del,
      getStrict: vi.fn(async <T>(key: string): Promise<T | null> => {
        if (failRevokedRead && key === buildRevokedSessionCacheKey(SID_A)) {
          throw new Error('Redis read timeout');
        }
        return cache.get<T>(key);
      }),
      setStrict: cache.set,
      delStrict: cache.del,
    };

    const service = new SessionRevocationService(flakyCache, authority, {
      now: () => now.value,
    });

    // Warm active cache
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // Session is revoked in DB, while activeKey still sits in Redis AND reading revokedKey fails
    authorityActive = false;
    failRevokedRead = true;

    const result = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });
    expect(result).toEqual({
      active: false,
      reason: 'SESSION_INACTIVE',
      source: 'authority',
    });
    expect(authority.inspectSession).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });

  it('preserves revocation across Redis del/set failure during invalidateSession and subsequent Redis recovery with stale active cache', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const activeInDb = new Set<string>([SID_A, SID_B]);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) =>
        activeInDb.has(sid)
          ? {
              active: true,
              createdAtMs: now.value - 10_000,
              expiresAtMs: now.value + 3_600_000,
            }
          : { active: false },
      ),
    };

    for (const failureMode of ['both', 'del-only', 'set-only'] as const) {
      base.raw.clear();
      activeInDb.clear();
      activeInDb.add(SID_A);
      activeInDb.add(SID_B);

      let failDel = false;
      let failSet = false;
      const strictCache: SessionCacheStore = {
        // Non-strict methods swallow errors like RedisService.get/set/del to prove strict variants are used
        get: vi.fn(async () => null),
        set: vi.fn(async () => undefined),
        del: vi.fn(async () => undefined),
        getStrict: vi.fn(async <T>(key: string) => base.get<T>(key)),
        setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
          if (failSet) throw new Error('Redis set failed');
          return base.set(key, value, ttl);
        }),
        delStrict: vi.fn(async (key: string | string[]) => {
          if (failDel) throw new Error('Redis del failed');
          return base.del(key);
        }),
      };

      const service = new SessionRevocationService(strictCache, authority, {
        now: () => now.value,
        retryIntervalMs: 60_000,
      });

      // 1. Warm Redis active cache for SID_A and SID_B
      expect(
        await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
      ).toEqual({ active: true, source: 'authority' });
      expect(
        await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
      ).toEqual({ active: true, source: 'redis_cache' });
      expect(
        await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
      ).toEqual({ active: true, source: 'authority' });

      // 2. Simulate Redis failure during logout of SID_A (while active:{SID_A} stays in Redis!)
      activeInDb.delete(SID_A);
      failDel = failureMode === 'both' || failureMode === 'del-only';
      failSet = failureMode === 'both' || failureMode === 'set-only';

      await service.invalidateSession(SID_A, now.value);
      expect(service.hasPendingInvalidations()).toBe(true);
      if (failDel) {
        expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(true);
      }

      // 3. Even while Redis is STILL failing, SID_A is rejected and SID_B consults authority (never trusts stale cache)
      const whileDownA = await service.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      });
      expect(whileDownA.active).toBe(false);

      const whileDownB = await service.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_B,
      });
      expect(whileDownB).toEqual({ active: true, source: 'authority' });

      // 4. Redis recovers while stale active:{SID_A} is still sitting in Redis memory
      failDel = false;
      failSet = false;
      now.value += 1_000;

      const afterRecoveryA = await service.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      });
      expect(afterRecoveryA).toEqual({
        active: false,
        reason: 'SESSION_REVOKED',
        source: 'redis_revoked',
      });
      expect(service.hasPendingInvalidations()).toBe(false);
      expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);
      expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(true);
      expect(base.raw.has(SESSION_CACHE_VALID_AFTER_KEY)).toBe(true);

      service.onModuleDestroy();
    }
  });

  it('preserves account-wide revocation across Redis failure and recovery, while permitting fresh re-login', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const activeInDb = new Map<string, { createdAtMs: number; expiresAtMs: number }>([
      [SID_A, { createdAtMs: now.value - 30_000, expiresAtMs: now.value + 3_600_000 }],
      [SID_B, { createdAtMs: now.value - 20_000, expiresAtMs: now.value + 3_600_000 }],
    ]);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) => {
        const row = activeInDb.get(sid);
        return row ? { active: true, ...row } : { active: false };
      }),
    };

    let redisDown = false;
    const strictCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: vi.fn(async <T>(key: string) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.get<T>(key);
      }),
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.set(key, value, ttl);
      }),
      delStrict: vi.fn(async (key: string | string[]) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.del(key);
      }),
    };

    const service = new SessionRevocationService(strictCache, authority, {
      now: () => now.value,
      retryIntervalMs: 60_000,
    });

    // Warm active cache for SID_A and SID_B
    await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A });
    await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B });
    expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(true);
    expect(base.raw.has(buildActiveSessionCacheKey(SID_B))).toBe(true);

    // Password change occurs while Redis is unavailable
    now.value += 1_000;
    redisDown = true;
    activeInDb.clear();
    await service.invalidateAccountSessions(ACCOUNT_ID, [SID_A, SID_B], now.value);
    expect(service.hasPendingInvalidations()).toBe(true);

    // User re-logs in with a fresh session SID_C while Redis is still down
    now.value += 500;
    activeInDb.set(SID_C, {
      createdAtMs: now.value,
      expiresAtMs: now.value + 3_600_000,
    });
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: true, source: 'authority' });

    // Redis recovers (stale active:{SID_A} and active:{SID_B} were still in Redis memory!)
    redisDown = false;
    now.value += 500;

    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Fresh session SID_C continues to work and caches cleanly after recovery
    now.value += 100;
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: true, source: 'redis_cache' });

    service.onModuleDestroy();
  });

  it('replays pending invalidations on Redis reconnect and invalidates pre-recovery active cache across separate service instances', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const activeInDb = new Set<string>([SID_A, SID_B]);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) =>
        activeInDb.has(sid)
          ? {
              active: true,
              createdAtMs: now.value - 5_000,
              expiresAtMs: now.value + 3_600_000,
            }
          : { active: false },
      ),
    };

    const reconnectListeners = new Set<() => void>();
    let authRedisDown = false;

    const authCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: vi.fn(async <T>(key: string) => {
        if (authRedisDown) throw new Error('Redis is not connected');
        return base.get<T>(key);
      }),
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (authRedisDown) throw new Error('Redis is not connected');
        return base.set(key, value, ttl);
      }),
      delStrict: vi.fn(async (key: string | string[]) => {
        if (authRedisDown) throw new Error('Redis is not connected');
        return base.del(key);
      }),
      onReconnect: (listener) => {
        reconnectListeners.add(listener);
        return () => reconnectListeners.delete(listener);
      },
    };

    const gatewayCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: base.set,
      delStrict: base.del,
    };

    const authRevocation = new SessionRevocationService(authCache, authority, {
      now: () => now.value,
      retryIntervalMs: 60_000,
    });
    const gatewayRevocation = new SessionRevocationService(gatewayCache, authority, {
      now: () => now.value,
    });

    // Gateway warms active cache for SID_A and SID_B
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });

    // Auth-service loses Redis during logout of SID_A
    now.value += 1_000;
    authRedisDown = true;
    activeInDb.delete(SID_A);
    await authRevocation.invalidateSession(SID_A, now.value);
    expect(authRevocation.hasPendingInvalidations()).toBe(true);

    // Suppose SID_B was also revoked directly in DB during the outage
    activeInDb.delete(SID_B);

    // Redis reconnects on auth-service -> reconnect hook flushes pending invalidations + sync barrier
    authRedisDown = false;
    now.value += 1_000;
    for (const listener of reconnectListeners) {
      listener();
    }
    // Let async reconnect flush settle
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(authRevocation.hasPendingInvalidations()).toBe(false);
    expect(base.raw.has(SESSION_CACHE_VALID_AFTER_KEY)).toBe(true);

    // Gateway rejects SID_A via replayed tombstone
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Gateway ALSO refuses stale pre-barrier cache for SID_B and checks authority -> rejected!
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });

    authRevocation.onModuleDestroy();
    gatewayRevocation.onModuleDestroy();
  });

  it('distrusts stale active cache on reader instances immediately after Redis read error or reconnect even BEFORE auth-service finishes replaying', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const activeInDb = new Set<string>([SID_A, SID_B]);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) =>
        activeInDb.has(sid)
          ? {
              active: true,
              createdAtMs: now.value - 5_000,
              expiresAtMs: now.value + 3_600_000,
            }
          : { active: false },
      ),
    };

    // Scenario A: gateway saw a Redis read error during outage, then Redis recovered BEFORE auth-service flushed
    let redisDown = false;
    const gatewayCacheA: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: vi.fn(async <T>(key: string) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.get<T>(key);
      }),
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.set(key, value, ttl);
      }),
      delStrict: vi.fn(async (key: string | string[]) => {
        if (redisDown) throw new Error('Redis is not connected');
        return base.del(key);
      }),
    };

    const gatewayA = new SessionRevocationService(gatewayCacheA, authority, {
      now: () => now.value,
      activeCacheTtlSeconds: 300,
    });

    // Warm active cache for SID_A
    expect(
      await gatewayA.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await gatewayA.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // Redis goes down; gateway observes read error on SID_B while SID_A is revoked in DB (active:{SID_A} stays in Redis!)
    redisDown = true;
    activeInDb.delete(SID_A);
    expect(
      await gatewayA.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });

    // Redis comes back online BEFORE auth-service has replayed revocation for SID_A
    redisDown = false;
    now.value += 1_000;
    expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(true);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(false);

    // Gateway MUST NOT trust stale active:{SID_A} and must consult authority -> rejected!
    expect(
      await gatewayA.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });
    gatewayA.onModuleDestroy();

    // Scenario B: gateway had ZERO requests during outage, only observed Redis reconnect (isInitialConnect: false)
    base.raw.clear();
    activeInDb.clear();
    activeInDb.add(SID_A);
    const reconnectListeners = new Set<(info?: { isInitialConnect?: boolean }) => void>();
    const gatewayCacheB: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: base.set,
      delStrict: base.del,
      onReconnect: (listener) => {
        reconnectListeners.add(listener);
        return () => reconnectListeners.delete(listener);
      },
    };
    const gatewayB = new SessionRevocationService(gatewayCacheB, authority, {
      now: () => now.value,
      activeCacheTtlSeconds: 300,
    });

    // Initial healthy connect must NOT break normal active caching
    for (const listener of reconnectListeners) {
      listener({ isInitialConnect: true });
    }
    expect(
      await gatewayB.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await gatewayB.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // Redis disconnects & reconnects while SID_A was revoked in DB (no auth flush yet!)
    activeInDb.delete(SID_A);
    now.value += 1_000;
    for (const listener of reconnectListeners) {
      listener({ isInitialConnect: false });
    }

    expect(
      await gatewayB.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });
    gatewayB.onModuleDestroy();
  });

  it('invalidates pre-barrier active cache via monotonic Redis epoch even under severe cross-host clock skew', async () => {
    const authNow = { value: 1_700_000_000_000 };
    const gatewayNow = { value: 1_700_000_060_000 }; // Gateway clock is 60s AHEAD of auth-service!
    const base = createInMemoryCache(authNow);
    const activeInDb = new Set<string>([SID_A, SID_B]);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(async ({ sid }) =>
        activeInDb.has(sid)
          ? {
              active: true,
              createdAtMs: authNow.value - 5_000,
              expiresAtMs: gatewayNow.value + 3_600_000,
            }
          : { active: false },
      ),
    };

    const epochCapableCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: base.set,
      delStrict: base.del,
      incrStrict: vi.fn(async (key: string) => {
        const current = (await base.get<number>(key)) ?? 0;
        const next = current + 1;
        await base.set(key, next);
        return next;
      }),
    };

    const authRevocation = new SessionRevocationService(
      epochCapableCache,
      authority,
      { now: () => authNow.value },
    );
    const gatewayRevocation = new SessionRevocationService(
      epochCapableCache,
      authority,
      { now: () => gatewayNow.value },
    );

    // Gateway warms active cache for SID_A with its skewed clock (cachedAtMs = authNow + 60s, cacheEpoch = 0)
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: true, source: 'redis_cache' });

    // SID_A is revoked in DB and auth-service publishes sync barrier (authNow is STILL 59s behind gateway's cachedAtMs!)
    activeInDb.delete(SID_A);
    authNow.value += 1_000;
    expect(await authRevocation.markCacheSyncBarrier(authNow.value)).toBe(true);
    expect(base.raw.get(SESSION_CACHE_EPOCH_KEY)?.value).toBe(1);

    // Gateway rejects stale SID_A via epoch mismatch despite gatewayNow >> authNow
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });

    // Fresh post-barrier SID_B caches cleanly with cacheEpoch=1 even if authNow is ahead/behind gatewayNow
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'authority' });
    expect(
      await gatewayRevocation.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: true, source: 'redis_cache' });

    authRevocation.onModuleDestroy();
    gatewayRevocation.onModuleDestroy();
  });

  it('does not cache stale authority response when sync barrier advances while authority RPC is in flight', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const epochCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: base.set,
      delStrict: base.del,
      incrStrict: vi.fn(async (key: string) => {
        const next = ((await base.get<number>(key)) ?? 0) + 1;
        await base.set(key, next);
        return next;
      }),
    };

    let resolveAuthority!: (val: { active: boolean; createdAtMs: number; expiresAtMs: number }) => void;
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveAuthority = resolve;
          }),
      ),
    };

    const gateway = new SessionRevocationService(epochCache, authority, {
      now: () => now.value,
    });
    const authWriter = new SessionRevocationService(epochCache, authority, {
      now: () => now.value,
    });

    const pending = gateway.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });
    await Promise.resolve();
    await Promise.resolve();

    // Sync barrier advances while authority RPC is still in flight
    now.value += 500;
    await authWriter.markCacheSyncBarrier(now.value);

    // Stale pre-barrier authority response arrives
    now.value += 500;
    resolveAuthority({
      active: true,
      createdAtMs: now.value - 5_000,
      expiresAtMs: now.value + 3_600_000,
    });

    const result = await pending;
    expect(result).toEqual({ active: true, source: 'authority' });
    // MUST NOT have populated active:{SID_A} under the new epoch!
    expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);

    gateway.onModuleDestroy();
    authWriter.onModuleDestroy();
  });

  it('keeps retryTimer active and pending invalidations intact when a new invalidation fails while flushPendingInvalidations writes the sync barrier', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockResolvedValue({ active: false }),
    };

    let failWrite = true;
    let triggerConcurrentFailureOnBarrier = false;
    let service!: SessionRevocationService;

    const racyCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      delStrict: vi.fn(async (key: string | string[]) => {
        if (failWrite) throw new Error('Redis del failed');
        return base.del(key);
      }),
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (
          triggerConcurrentFailureOnBarrier &&
          key === SESSION_CACHE_VALID_AFTER_KEY
        ) {
          triggerConcurrentFailureOnBarrier = false;
          // Simulate a concurrent logout failing while flushPendingInvalidations awaits barrier write
          failWrite = true;
          await service.invalidateSession(SID_B, now.value + 50);
          failWrite = false;
        }
        if (failWrite) throw new Error('Redis set failed');
        return base.set(key, value, ttl);
      }),
    };

    service = new SessionRevocationService(racyCache, authority, {
      now: () => now.value,
      retryIntervalMs: 60_000,
    });

    // Queue SID_A failure
    await service.invalidateSession(SID_A, now.value);
    expect(service.hasPendingInvalidations()).toBe(true);

    // Flush SID_A while injecting a failing SID_B invalidation mid-barrier write
    failWrite = false;
    triggerConcurrentFailureOnBarrier = true;
    const flushed = await service.flushPendingInvalidations();

    expect(flushed).toBe(false);
    expect(service.hasPendingInvalidations()).toBe(true);
    expect((service as any).retryTimer).toBeDefined();

    // Subsequent flush replays SID_B cleanly and then stops retryTimer
    expect(await service.flushPendingInvalidations()).toBe(true);
    expect(service.hasPendingInvalidations()).toBe(false);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_B))).toBe(true);
    expect((service as any).retryTimer).toBeUndefined();

    service.onModuleDestroy();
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
