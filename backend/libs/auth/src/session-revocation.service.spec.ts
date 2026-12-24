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
  const store = new Map<
    string,
    { value: unknown; expiresAtMs?: number; ttlSeconds?: number }
  >();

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

describe('SessionRevocationService & HttpSessionStatusAuthority (HG-100)', () => {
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

  it('always verifies active sessions against authority and never writes or trusts positive Redis active cache', async () => {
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
      now: () => now.value,
    });

    const tokenExp = Math.floor(now.value / 1000) + 120;
    const first = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
      tokenExp,
    });
    expect(first).toEqual({ active: true, source: 'authority' });
    expect(cache.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);

    // Pre-existing legacy active key in Redis MUST be ignored (authority is still consulted)
    await cache.set(
      buildActiveSessionCacheKey(SID_A),
      {
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        createdAtMs: now.value - 60_000,
        expiresAtMs: now.value + 300_000,
      },
      300,
    );
    (authority.inspectSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      active: false,
    });

    const second = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
      tokenExp,
    });
    expect(second).toEqual({
      active: false,
      reason: 'SESSION_INACTIVE',
      source: 'authority',
    });
    expect(authority.inspectSession).toHaveBeenCalledTimes(2);
  });

  it('immediately fast-rejects a single revoked session via Redis tombstone (0 DB calls) while preserving other device sessions', async () => {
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

    expect(
      (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A })).active,
    ).toBe(true);
    expect(
      (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B })).active,
    ).toBe(true);
    expect(authority.inspectSession).toHaveBeenCalledTimes(2);

    // Device A logs out -> tombstone written to Redis
    await service.invalidateSession(SID_A, now.value);
    expect(cache.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(true);

    // Device A is fast-rejected from Redis tombstone WITHOUT calling authority again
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
    expect(authority.inspectSession).toHaveBeenCalledTimes(2);

    // Device B remains active via authority
    const afterLogoutB = await service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_B,
    });
    expect(afterLogoutB).toEqual({ active: true, source: 'authority' });
    expect(authority.inspectSession).toHaveBeenCalledTimes(3);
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

    for (const sid of [SID_A, SID_B, SID_C]) {
      expect(
        (await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid })).active,
      ).toBe(true);
    }

    // Revoke SID_A and SID_B explicitly; suppose SID_C was missed from explicit list and stale DB read still saw it
    activeInDb.delete(SID_A);
    activeInDb.delete(SID_B);
    await service.invalidateAccountSessions(ACCOUNT_ID, [SID_A, SID_B], now.value);
    expect(cache.raw.has(buildAccountRevokedBeforeKey(ACCOUNT_ID))).toBe(true);

    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });

    // Even if DB snapshot momentarily returned SID_C, account revoked-before blocks it via createdAtMs <= revokedBeforeMs
    expect(
      await service.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: false, reason: 'ACCOUNT_REVOKED', source: 'redis_revoked' });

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
  });

  it('prevents concurrent revocation race condition from allowing a session revoked while authority RPC is in flight', async () => {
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

    const pendingCheck = service.isSessionActive({
      accountId: ACCOUNT_ID,
      userId: USER_ID,
      sid: SID_A,
    });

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

  it('asymmetric writer-only Redis failure (logout): healthy reader rejects revoked session immediately BEFORE replay, and fast-rejects via Redis AFTER replay', async () => {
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
      (authority.inspectSession as ReturnType<typeof vi.fn>).mockClear();

      let failWriterDel = false;
      let failWriterSet = false;
      const writerReconnectListeners = new Set<() => void>();

      // Independent writer connection (auth-service -> Redis): fails during logout
      const writerCache: SessionCacheStore = {
        get: vi.fn(async () => null),
        set: vi.fn(async () => undefined),
        del: vi.fn(async () => undefined),
        getStrict: vi.fn(async <T>(key: string) => base.get<T>(key)),
        setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
          if (failWriterSet) throw new Error('Writer Redis set failed');
          return base.set(key, value, ttl);
        }),
        delStrict: vi.fn(async (key: string | string[]) => {
          if (failWriterDel) throw new Error('Writer Redis del failed');
          return base.del(key);
        }),
        onReconnect: (listener) => {
          writerReconnectListeners.add(listener);
          return () => writerReconnectListeners.delete(listener);
        },
      };

      // Independent reader connection (api-gateway -> Redis): ALWAYS healthy, never sees an error or reconnect!
      const readerCache: SessionCacheStore = {
        get: base.get,
        set: base.set,
        del: base.del,
        getStrict: base.get,
        setStrict: base.set,
        delStrict: base.del,
      };

      const authWriter = new SessionRevocationService(writerCache, authority, {
        now: () => now.value,
        retryIntervalMs: 60_000,
      });
      const gatewayReader = new SessionRevocationService(readerCache, authority, {
        now: () => now.value,
      });

      // Even if a stale legacy positive key somehow existed in Redis before deploy
      await base.set(
        buildActiveSessionCacheKey(SID_A),
        {
          accountId: ACCOUNT_ID,
          userId: USER_ID,
          createdAtMs: now.value - 10_000,
          expiresAtMs: now.value + 3_600_000,
        },
        300,
      );

      // 1. Both devices active before logout
      expect(
        await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
      ).toEqual({ active: true, source: 'authority' });
      expect(
        await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
      ).toEqual({ active: true, source: 'authority' });

      // 2. ONLY writer -> Redis fails during logout of SID_A; reader -> Redis stays 100% healthy!
      activeInDb.delete(SID_A);
      failWriterDel = failureMode === 'both' || failureMode === 'del-only';
      failWriterSet = failureMode === 'both' || failureMode === 'set-only';

      await authWriter.invalidateSession(SID_A, now.value);
      expect(authWriter.hasPendingInvalidations()).toBe(true);
      if (failWriterSet) {
        expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(false);
      }

      // 3. BEFORE replay completes: healthy gatewayReader MUST immediately reject SID_A and allow SID_B!
      const beforeReplayA = await gatewayReader.isSessionActive({
        accountId: ACCOUNT_ID,
        userId: USER_ID,
        sid: SID_A,
      });
      expect(beforeReplayA.active).toBe(false);
      expect(beforeReplayA.source).toBe(
        failWriterSet ? 'authority' : 'redis_revoked',
      );

      expect(
        await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
      ).toEqual({ active: true, source: 'authority' });

      // 4. Writer Redis connection recovers and replays pending tombstone
      failWriterDel = false;
      failWriterSet = false;
      now.value += 1_000;
      for (const listener of writerReconnectListeners) {
        listener();
      }
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(authWriter.hasPendingInvalidations()).toBe(false);
      expect(base.raw.has(buildActiveSessionCacheKey(SID_A))).toBe(false);
      expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(true);

      // 5. After replay, healthy gatewayReader fast-rejects SID_A via Redis tombstone with 0 DB calls
      const callsBeforeFastReject = (authority.inspectSession as ReturnType<typeof vi.fn>).mock.calls.length;
      expect(
        await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
      ).toEqual({
        active: false,
        reason: 'SESSION_REVOKED',
        source: 'redis_revoked',
      });
      expect(authority.inspectSession).toHaveBeenCalledTimes(callsBeforeFastReject);

      authWriter.onModuleDestroy();
      gatewayReader.onModuleDestroy();
    }
  });

  it('asymmetric writer-only Redis failure (changePassword): healthy reader rejects all revoked sessions BEFORE replay, allows fresh re-login, and fast-rejects AFTER replay', async () => {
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

    let writerRedisDown = false;
    const writerReconnectListeners = new Set<() => void>();
    const writerCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: vi.fn(async <T>(key: string) => {
        if (writerRedisDown) throw new Error('Writer Redis disconnected');
        return base.get<T>(key);
      }),
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (writerRedisDown) throw new Error('Writer Redis disconnected');
        return base.set(key, value, ttl);
      }),
      delStrict: vi.fn(async (key: string | string[]) => {
        if (writerRedisDown) throw new Error('Writer Redis disconnected');
        return base.del(key);
      }),
      onReconnect: (listener) => {
        writerReconnectListeners.add(listener);
        return () => writerReconnectListeners.delete(listener);
      },
    };
    const readerCache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: base.set,
      delStrict: base.del,
    };

    const authWriter = new SessionRevocationService(writerCache, authority, {
      now: () => now.value,
      retryIntervalMs: 60_000,
    });
    const gatewayReader = new SessionRevocationService(readerCache, authority, {
      now: () => now.value,
    });

    // Seed legacy positive keys to verify reader never trusts them
    for (const sid of [SID_A, SID_B]) {
      await base.set(
        buildActiveSessionCacheKey(sid),
        {
          accountId: ACCOUNT_ID,
          userId: USER_ID,
          createdAtMs: now.value - 20_000,
          expiresAtMs: now.value + 3_600_000,
        },
        300,
      );
    }

    // Password change occurs while ONLY auth-service -> Redis is down; gatewayReader -> Redis is healthy
    now.value += 1_000;
    writerRedisDown = true;
    activeInDb.clear();
    await authWriter.invalidateAccountSessions(ACCOUNT_ID, [SID_A, SID_B], now.value);
    expect(authWriter.hasPendingInvalidations()).toBe(true);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(false);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_B))).toBe(false);

    // BEFORE replay: healthy gatewayReader immediately rejects SID_A & SID_B via authority
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_INACTIVE', source: 'authority' });

    // User re-logs in with fresh SID_C while writer Redis is still down -> accepted immediately
    now.value += 500;
    activeInDb.set(SID_C, {
      createdAtMs: now.value,
      expiresAtMs: now.value + 3_600_000,
    });
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: true, source: 'authority' });

    // Writer Redis recovers and replays pending account tombstones
    writerRedisDown = false;
    now.value += 500;
    for (const listener of writerReconnectListeners) {
      listener();
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(authWriter.hasPendingInvalidations()).toBe(false);
    const callsBefore = (authority.inspectSession as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_A }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_B }),
    ).toEqual({ active: false, reason: 'SESSION_REVOKED', source: 'redis_revoked' });
    expect(authority.inspectSession).toHaveBeenCalledTimes(callsBefore);

    // Fresh SID_C continues to work cleanly after replay
    expect(
      await gatewayReader.isSessionActive({ accountId: ACCOUNT_ID, userId: USER_ID, sid: SID_C }),
    ).toEqual({ active: true, source: 'authority' });

    authWriter.onModuleDestroy();
    gatewayReader.onModuleDestroy();
  });

  it('keeps retryTimer active and pending invalidations intact when a new invalidation fails mid-flush', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    const authority: SessionStatusAuthority = {
      inspectSession: vi.fn().mockResolvedValue({ active: false }),
    };

    let failWrite = true;
    let triggerConcurrentFailure = false;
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
          triggerConcurrentFailure &&
          key === buildRevokedSessionCacheKey(SID_A)
        ) {
          triggerConcurrentFailure = false;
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

    await service.invalidateSession(SID_A, now.value);
    expect(service.hasPendingInvalidations()).toBe(true);

    failWrite = false;
    triggerConcurrentFailure = true;
    const flushed = await service.flushPendingInvalidations();

    expect(flushed).toBe(false);
    expect(service.hasPendingInvalidations()).toBe(true);
    expect((service as any).retryTimer).toBeDefined();

    expect(await service.flushPendingInvalidations()).toBe(true);
    expect(service.hasPendingInvalidations()).toBe(false);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_B))).toBe(true);
    expect((service as any).retryTimer).toBeUndefined();

    service.onModuleDestroy();
  });

  it('reconciles older pending account invalidations on subsequent success so flush never downgrades revokedBeforeMs', async () => {
    const now = { value: 1_700_000_000_000 };
    const base = createInMemoryCache(now);
    let failWrite = true;
    const cache: SessionCacheStore = {
      get: base.get,
      set: base.set,
      del: base.del,
      getStrict: base.get,
      setStrict: vi.fn(async (key: string, value: unknown, ttl?: number) => {
        if (failWrite) throw new Error('Redis set failed');
        return base.set(key, value, ttl);
      }),
      delStrict: vi.fn(async (key: string | string[]) => {
        if (failWrite) throw new Error('Redis del failed');
        return base.del(key);
      }),
    };

    const service = new SessionRevocationService(cache, undefined, {
      now: () => now.value,
      retryIntervalMs: 60_000,
    });

    const t1 = now.value;
    await service.invalidateAccountSessions(ACCOUNT_ID, [SID_A], t1);
    expect(service.hasPendingInvalidations()).toBe(true);

    // Later invalidation at t2 succeeds for SID_B; SID_A is still pending, but revokedAtMs advances to t2
    failWrite = false;
    const t2 = t1 + 5_000;
    await service.invalidateAccountSessions(ACCOUNT_ID, [SID_B], t2);

    // Flushing remaining pending SID_A must NOT overwrite revokedBeforeMs backwards from t2 to t1
    expect(await service.flushPendingInvalidations()).toBe(true);
    expect(service.hasPendingInvalidations()).toBe(false);
    expect(base.raw.get(buildAccountRevokedBeforeKey(ACCOUNT_ID))?.value).toEqual({
      revokedBeforeMs: t2,
    });
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_A))).toBe(true);
    expect(base.raw.has(buildRevokedSessionCacheKey(SID_B))).toBe(true);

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
