import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  buildAccountRevokedBeforeKey,
  buildActiveSessionCacheKey,
  buildRevokedSessionCacheKey,
  DEFAULT_SESSION_ACTIVE_CACHE_TTL_SECONDS,
  DEFAULT_SESSION_REVOKED_TTL_SECONDS,
  DEFAULT_SESSION_SYNC_RETRY_INTERVAL_MS,
  SESSION_CACHE_EPOCH_KEY,
  SESSION_CACHE_STORE,
  SESSION_CACHE_VALID_AFTER_KEY,
  SESSION_REVOCATION_OPTIONS,
  SESSION_STATUS_AUTHORITY,
  type CachedAccountRevocation,
  type CachedActiveSession,
  type CachedRevokedSession,
  type CachedSyncBarrier,
  type SessionCacheStore,
  type SessionCheckResult,
  type SessionRevocationOptions,
  type SessionStatusAuthority,
  type SessionStatusChecker,
  type SessionStatusInput,
} from './session-revocation.types.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

type CacheReadResult<T> =
  | { ok: true; value: T | null }
  | { ok: false; error: Error };

type CacheWriteResult = { ok: true } | { ok: false; error: Error };

type CacheIncrResult = { ok: true; value: number } | { ok: false; error: Error };

@Injectable()
export class SessionRevocationService
  implements SessionStatusChecker, OnModuleDestroy
{
  private readonly logger = new Logger(SessionRevocationService.name);
  private readonly activeCacheTtlSeconds: number;
  private readonly revokedTtlSeconds: number;
  private readonly retryIntervalMs: number;
  private readonly now: () => number;

  private readonly pendingSessionInvalidations = new Map<string, number>();
  private readonly pendingAccountInvalidations = new Map<
    string,
    { revokedAtMs: number; sessionIds: Set<string> }
  >();
  private readonly pendingActiveClears = new Set<string>();
  private pendingSyncBarrier = false;
  private localCacheUntrustedUntilMs = 0;
  private retryTimer?: ReturnType<typeof setInterval>;
  private unsubscribeReconnect?: () => void;

  constructor(
    @Optional()
    @Inject(SESSION_CACHE_STORE)
    private readonly cache?: SessionCacheStore,
    @Optional()
    @Inject(SESSION_STATUS_AUTHORITY)
    private readonly authority?: SessionStatusAuthority,
    @Optional()
    @Inject(SESSION_REVOCATION_OPTIONS)
    options?: SessionRevocationOptions,
  ) {
    this.activeCacheTtlSeconds =
      options?.activeCacheTtlSeconds && options.activeCacheTtlSeconds > 0
        ? Math.floor(options.activeCacheTtlSeconds)
        : DEFAULT_SESSION_ACTIVE_CACHE_TTL_SECONDS;
    this.revokedTtlSeconds =
      options?.revokedTtlSeconds && options.revokedTtlSeconds > 0
        ? Math.floor(options.revokedTtlSeconds)
        : DEFAULT_SESSION_REVOKED_TTL_SECONDS;
    this.retryIntervalMs =
      options?.retryIntervalMs && options.retryIntervalMs > 0
        ? Math.floor(options.retryIntervalMs)
        : DEFAULT_SESSION_SYNC_RETRY_INTERVAL_MS;
    this.now = options?.now ?? (() => Date.now());

    if (this.cache?.onReconnect) {
      this.unsubscribeReconnect = this.cache.onReconnect((info) => {
        if (this.hasPendingInvalidations()) {
          void this.flushPendingInvalidations();
        } else if (!info?.isInitialConnect) {
          // A reader service (e.g. api-gateway or downstream) just reconnected after a Redis outage.
          // Distrust pre-recovery active cache entries until the active TTL window elapses so requests
          // arriving before auth-service finishes replaying invalidations still consult the authority.
          this.markLocalCacheUntrustedForReadError();
        }
      });
    }
  }

  onModuleDestroy(): void {
    this.clearRetryTimer();
    this.unsubscribeReconnect?.();
    this.unsubscribeReconnect = undefined;
  }

  hasPendingInvalidations(): boolean {
    return (
      this.pendingSessionInvalidations.size > 0 ||
      this.pendingAccountInvalidations.size > 0 ||
      this.pendingActiveClears.size > 0 ||
      this.pendingSyncBarrier
    );
  }

  /**
   * Publishes a global cache sync barrier (`auth:session:cache-valid-after`) so all services
   * invalidate any active session entries cached at or before `validAfterMs`.
   * If Redis is unavailable, enters fail-closed local bypass and retries until synced.
   */
  async markCacheSyncBarrier(validAfterMs = this.now()): Promise<boolean> {
    if (!this.cache) {
      return false;
    }

    const result = await this.publishSyncBarrierStrict(validAfterMs);

    if (!result.ok) {
      this.pendingSyncBarrier = true;
      this.markLocalCacheUntrusted(validAfterMs);
      this.logger.warn(
        `Failed to publish session cache sync barrier to Redis: ${result.error.message}`,
      );
      return false;
    }

    this.pendingSyncBarrier = false;
    return true;
  }

  /**
   * Replays all pending Redis invalidations accumulated during a Redis outage, then writes
   * a global sync barrier + monotonic epoch so other instances discard stale pre-recovery active cache entries.
   */
  async flushPendingInvalidations(): Promise<boolean> {
    if (!this.cache) {
      return false;
    }

    if (!this.hasPendingInvalidations()) {
      this.clearRetryTimer();
      return true;
    }

    let allSucceeded = true;

    for (const [sid, revokedAtMs] of Array.from(
      this.pendingSessionInvalidations.entries(),
    )) {
      const [delRes, setRes] = await Promise.all([
        this.deleteCacheStrict(buildActiveSessionCacheKey(sid)),
        this.writeCacheStrict(
          buildRevokedSessionCacheKey(sid),
          { revokedAtMs } satisfies CachedRevokedSession,
          this.revokedTtlSeconds,
        ),
      ]);

      if (delRes.ok && setRes.ok) {
        if (this.pendingSessionInvalidations.get(sid) === revokedAtMs) {
          this.pendingSessionInvalidations.delete(sid);
        }
        this.pendingActiveClears.delete(sid);
      } else {
        allSucceeded = false;
      }
    }

    for (const [accountId, pending] of Array.from(
      this.pendingAccountInvalidations.entries(),
    )) {
      const snapshotRevokedAtMs = pending.revokedAtMs;
      const snapshotSessionIds = [...pending.sessionIds];
      const ops: Promise<CacheWriteResult>[] = [
        this.writeCacheStrict(
          buildAccountRevokedBeforeKey(accountId),
          {
            revokedBeforeMs: snapshotRevokedAtMs,
          } satisfies CachedAccountRevocation,
          this.revokedTtlSeconds,
        ),
      ];

      if (snapshotSessionIds.length > 0) {
        ops.push(
          this.deleteCacheStrict(
            snapshotSessionIds.map(buildActiveSessionCacheKey),
          ),
        );
        for (const sid of snapshotSessionIds) {
          ops.push(
            this.writeCacheStrict(
              buildRevokedSessionCacheKey(sid),
              {
                revokedAtMs: snapshotRevokedAtMs,
              } satisfies CachedRevokedSession,
              this.revokedTtlSeconds,
            ),
          );
        }
      }

      const results = await Promise.all(ops);
      if (results.every((r) => r.ok)) {
        const current = this.pendingAccountInvalidations.get(accountId);
        if (current) {
          for (const sid of snapshotSessionIds) {
            current.sessionIds.delete(sid);
            this.pendingActiveClears.delete(sid);
          }
          if (
            current.revokedAtMs === snapshotRevokedAtMs &&
            current.sessionIds.size === 0
          ) {
            this.pendingAccountInvalidations.delete(accountId);
          }
        }
      } else {
        allSucceeded = false;
      }
    }

    if (this.pendingActiveClears.size > 0) {
      const clearIds = [...this.pendingActiveClears];
      const delRes = await this.deleteCacheStrict(
        clearIds.map(buildActiveSessionCacheKey),
      );
      if (delRes.ok) {
        for (const sid of clearIds) {
          this.pendingActiveClears.delete(sid);
        }
      } else {
        allSucceeded = false;
      }
    }

    if (
      allSucceeded &&
      this.pendingSessionInvalidations.size === 0 &&
      this.pendingAccountInvalidations.size === 0 &&
      this.pendingActiveClears.size === 0
    ) {
      const barrierRes = await this.publishSyncBarrierStrict(this.now());
      if (barrierRes.ok) {
        this.pendingSyncBarrier = false;
        // Re-check AFTER awaiting Redis: a concurrent invalidation failure may have arrived
        // while publishSyncBarrierStrict() was in flight. Never clear the retry timer if so.
        if (!this.hasPendingInvalidations()) {
          this.localCacheUntrustedUntilMs = 0;
          this.clearRetryTimer();
          return true;
        }
        this.ensureRetryTimer();
        return false;
      }
      this.pendingSyncBarrier = true;
      return false;
    }

    return false;
  }

  async isSessionActive(input: SessionStatusInput): Promise<SessionCheckResult> {
    if (
      !isValidUuid(input.accountId) ||
      !isValidUuid(input.userId) ||
      !isValidUuid(input.sid)
    ) {
      return {
        active: false,
        reason: 'MISSING_SESSION_CLAIMS',
        source: 'validation',
      };
    }

    const { accountId, userId, sid, tokenExp } = input;
    const activeKey = buildActiveSessionCacheKey(sid);
    const revokedKey = buildRevokedSessionCacheKey(sid);
    const accountRevokedKey = buildAccountRevokedBeforeKey(accountId);

    // 1. If previous invalidations failed to sync to Redis on this instance, attempt immediate replay first.
    if (this.cache && this.hasPendingInvalidations()) {
      await this.flushPendingInvalidations();
    }

    // Never allow a session that is explicitly pending revocation locally.
    const localRevocation = this.checkLocalExplicitRevocation(accountId, sid);
    if (localRevocation) {
      return localRevocation;
    }

    let epochBeforeAuthority: number | null = null;
    let barrierValidAfterBeforeAuthority: number | null = null;

    // 2. Check revocation tombstones, global sync barrier/epoch, and cached active state in Redis.
    //    Distinguish Redis errors from cache misses: if ANY revocation/barrier read fails,
    //    distrust active cache (fail-closed) and fall through directly to the authority.
    if (this.cache) {
      const [revokedRes, accountRevokedRes, syncBarrierRes, epochRes] =
        await Promise.all([
          this.readCacheStrict<CachedRevokedSession>(revokedKey),
          this.readCacheStrict<CachedAccountRevocation>(accountRevokedKey),
          this.readCacheStrict<CachedSyncBarrier>(
            SESSION_CACHE_VALID_AFTER_KEY,
          ),
          this.cache.incrStrict
            ? this.readCacheStrict<number>(SESSION_CACHE_EPOCH_KEY)
            : Promise.resolve<CacheReadResult<number>>({
                ok: true,
                value: null,
              }),
        ]);

      const anyReadFailed =
        !revokedRes.ok ||
        !accountRevokedRes.ok ||
        !syncBarrierRes.ok ||
        !epochRes.ok;

      if (anyReadFailed) {
        this.markLocalCacheUntrustedForReadError();
      }

      if (revokedRes.ok && revokedRes.value) {
        return {
          active: false,
          reason: 'SESSION_REVOKED',
          source: 'redis_revoked',
        };
      }

      if (!anyReadFailed) {
        epochBeforeAuthority = this.resolveEffectiveEpoch(
          epochRes.value,
          syncBarrierRes.value,
        );
        barrierValidAfterBeforeAuthority =
          typeof syncBarrierRes.value?.validAfterMs === 'number'
            ? syncBarrierRes.value.validAfterMs
            : null;
      }

      const canTrustActiveCache =
        !this.isLocalCacheUntrusted() && !anyReadFailed;

      if (canTrustActiveCache) {
        const activeRes =
          await this.readCacheStrict<CachedActiveSession>(activeKey);
        if (!activeRes.ok) {
          this.markLocalCacheUntrustedForReadError();
        } else if (activeRes.value) {
          const cachedActive = activeRes.value;
          const nowMs = this.now();
          const matchesIdentity =
            cachedActive.accountId === accountId &&
            cachedActive.userId === userId;
          const notExpired =
            typeof cachedActive.expiresAtMs === 'number' &&
            cachedActive.expiresAtMs > nowMs;

          const accountRevocation = accountRevokedRes.value;
          if (
            accountRevocation &&
            typeof accountRevocation.revokedBeforeMs === 'number' &&
            typeof cachedActive.createdAtMs === 'number' &&
            cachedActive.createdAtMs <= accountRevocation.revokedBeforeMs
          ) {
            await this.deleteCacheStrict(activeKey);
            return {
              active: false,
              reason: 'ACCOUNT_REVOKED',
              source: 'redis_revoked',
            };
          }

          const syncBarrier = syncBarrierRes.value;
          const effectiveEpoch = epochBeforeAuthority ?? 0;
          const invalidatedByBarrier = this.isCachedActiveInvalidatedByBarrier(
            cachedActive,
            effectiveEpoch,
            syncBarrier,
          );

          if (!invalidatedByBarrier && matchesIdentity && notExpired) {
            return {
              active: true,
              source: 'redis_cache',
            };
          }

          // Stale, barrier-invalidated, or mismatched cache entry: evict and consult authority
          await this.deleteCacheStrict(activeKey);
        }
      }
    }

    // 3. Cache miss, untrusted cache, or Redis unavailable: query source of truth (fail-closed)
    if (!this.authority) {
      this.logger.warn(
        `Session authority is not configured; fail-closed for sid=${sid}`,
      );
      return {
        active: false,
        reason: 'SESSION_CHECK_UNAVAILABLE',
        source: 'fallback_error',
      };
    }

    const authorityStartedAtMs = this.now();
    let inspected;
    try {
      inspected = await this.authority.inspectSession({
        accountId,
        userId,
        sid,
      });
    } catch (error) {
      this.logger.warn(
        `Session authority check failed for sid=${sid}: ${(error as Error).message}`,
      );
      return {
        active: false,
        reason: 'SESSION_CHECK_UNAVAILABLE',
        source: 'fallback_error',
      };
    }

    if (!inspected || inspected.active !== true) {
      return {
        active: false,
        reason: 'SESSION_INACTIVE',
        source: 'authority',
      };
    }

    const nowMs = this.now();
    const createdAtMs =
      typeof inspected.createdAtMs === 'number' &&
      Number.isFinite(inspected.createdAtMs)
        ? inspected.createdAtMs
        : nowMs;
    const expiresAtMs =
      typeof inspected.expiresAtMs === 'number' &&
      Number.isFinite(inspected.expiresAtMs)
        ? inspected.expiresAtMs
        : nowMs + this.activeCacheTtlSeconds * 1000;

    if (expiresAtMs <= nowMs) {
      return {
        active: false,
        reason: 'SESSION_INACTIVE',
        source: 'authority',
      };
    }

    // 4. Re-check local pending revocations & Redis tombstones/barrier to prevent concurrent race resurrection
    const localRevocationAfter = this.checkLocalRevocationWithCreatedAt(
      accountId,
      sid,
      createdAtMs,
    );
    if (localRevocationAfter) {
      return localRevocationAfter;
    }

    if (this.cache) {
      const [
        revokedAfterRes,
        accountRevokedAfterRes,
        syncBarrierAfterRes,
        epochAfterRes,
      ] = await Promise.all([
        this.readCacheStrict<CachedRevokedSession>(revokedKey),
        this.readCacheStrict<CachedAccountRevocation>(accountRevokedKey),
        this.readCacheStrict<CachedSyncBarrier>(SESSION_CACHE_VALID_AFTER_KEY),
        this.cache.incrStrict
          ? this.readCacheStrict<number>(SESSION_CACHE_EPOCH_KEY)
          : Promise.resolve<CacheReadResult<number>>({
              ok: true,
              value: null,
            }),
      ]);

      const anyAfterReadFailed =
        !revokedAfterRes.ok ||
        !accountRevokedAfterRes.ok ||
        !syncBarrierAfterRes.ok ||
        !epochAfterRes.ok;

      if (anyAfterReadFailed) {
        this.markLocalCacheUntrustedForReadError();
      }

      if (revokedAfterRes.ok && revokedAfterRes.value) {
        return {
          active: false,
          reason: 'SESSION_REVOKED',
          source: 'redis_revoked',
        };
      }

      if (
        accountRevokedAfterRes.ok &&
        accountRevokedAfterRes.value &&
        typeof accountRevokedAfterRes.value.revokedBeforeMs === 'number' &&
        createdAtMs <= accountRevokedAfterRes.value.revokedBeforeMs
      ) {
        return {
          active: false,
          reason: 'ACCOUNT_REVOKED',
          source: 'redis_revoked',
        };
      }

      // Only cache active session if Redis reads succeeded before & after authority RPC,
      // no sync barrier/epoch advanced during the RPC, and local cache is trusted.
      if (!anyAfterReadFailed && epochBeforeAuthority !== null) {
        const epochAfterAuthority = this.resolveEffectiveEpoch(
          epochAfterRes.value,
          syncBarrierAfterRes.value,
        );
        const barrierValidAfterAfterAuthority =
          typeof syncBarrierAfterRes.value?.validAfterMs === 'number'
            ? syncBarrierAfterRes.value.validAfterMs
            : null;
        const barrierUnchanged =
          epochAfterAuthority === epochBeforeAuthority &&
          barrierValidAfterAfterAuthority === barrierValidAfterBeforeAuthority;

        if (barrierUnchanged && !this.isLocalCacheUntrusted()) {
          const ttlSeconds = this.computeActiveCacheTtlSeconds(
            nowMs,
            expiresAtMs,
            tokenExp,
          );
          if (ttlSeconds >= 1) {
            const entry: CachedActiveSession = {
              accountId,
              userId,
              createdAtMs,
              expiresAtMs,
              cachedAtMs: authorityStartedAtMs,
              cacheEpoch: epochAfterAuthority,
            };
            await this.writeCacheStrict(activeKey, entry, ttlSeconds);
          }
        }
      }
    }

    return {
      active: true,
      source: 'authority',
    };
  }

  /**
   * Immediately invalidates a single session (e.g., on logout or absolute 7-day expiry).
   * Evicts active cache and writes a revocation tombstone using strict Redis commands.
   * On any Redis failure, records a pending invalidation and enters fail-closed cache bypass
   * until Redis sync succeeds.
   */
  async invalidateSession(
    sid: string,
    revokedAtMs = this.now(),
  ): Promise<void> {
    if (!this.cache || !sid) {
      return;
    }
    const activeKey = buildActiveSessionCacheKey(sid);
    const revokedKey = buildRevokedSessionCacheKey(sid);
    const [delResult, setResult] = await Promise.all([
      this.deleteCacheStrict(activeKey),
      this.writeCacheStrict(
        revokedKey,
        { revokedAtMs } satisfies CachedRevokedSession,
        this.revokedTtlSeconds,
      ),
    ]);

    if (!delResult.ok || !setResult.ok) {
      const prev = this.pendingSessionInvalidations.get(sid) ?? 0;
      this.pendingSessionInvalidations.set(sid, Math.max(prev, revokedAtMs));
      this.markLocalCacheUntrusted();
      const errMsg = !delResult.ok
        ? delResult.error.message
        : (setResult as { ok: false; error: Error }).error.message;
      this.logger.error(
        `Failed to sync session revocation to Redis for sid=${sid} (${errMsg}); queuing replay and bypassing active cache`,
      );
      return;
    }

    const existingPending = this.pendingSessionInvalidations.get(sid);
    if (existingPending !== undefined && existingPending <= revokedAtMs) {
      this.pendingSessionInvalidations.delete(sid);
    }
    this.pendingActiveClears.delete(sid);
  }

  /**
   * Rollback-safe cache eviction of active session keys (safe to call inside a transaction).
   * Does not write revocation tombstones; a rollback merely triggers a harmless DB cache miss.
   * On Redis failure, queues eviction retry and distrusts local active cache until synced.
   */
  async clearActiveSessions(sessionIds: readonly string[]): Promise<void> {
    if (!this.cache || sessionIds.length === 0) {
      return;
    }
    const uniqueIds = [...new Set(sessionIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return;
    }
    const delResult = await this.deleteCacheStrict(
      uniqueIds.map(buildActiveSessionCacheKey),
    );
    if (!delResult.ok) {
      for (const sid of uniqueIds) {
        this.pendingActiveClears.add(sid);
      }
      this.markLocalCacheUntrusted();
      this.logger.warn(
        `Failed to evict active session keys from Redis (${delResult.error.message}); queuing retry and bypassing active cache`,
      );
    }
  }

  /**
   * Immediately invalidates all sessions of an account (e.g., changePassword, resetPassword, account ban).
   * Evicts active keys, writes per-session tombstones, and records an account-level revocation timestamp.
   * On any Redis failure, records a pending account invalidation and enters fail-closed cache bypass
   * until Redis sync succeeds.
   */
  async invalidateAccountSessions(
    accountId: string,
    sessionIds: readonly string[] = [],
    revokedAtMs = this.now(),
  ): Promise<void> {
    if (!this.cache || !accountId) {
      return;
    }

    const uniqueIds = [...new Set(sessionIds.filter(Boolean))];
    const operations: Promise<CacheWriteResult>[] = [
      this.writeCacheStrict(
        buildAccountRevokedBeforeKey(accountId),
        { revokedBeforeMs: revokedAtMs } satisfies CachedAccountRevocation,
        this.revokedTtlSeconds,
      ),
    ];

    if (uniqueIds.length > 0) {
      operations.push(
        this.deleteCacheStrict(uniqueIds.map(buildActiveSessionCacheKey)),
      );
      for (const sid of uniqueIds) {
        operations.push(
          this.writeCacheStrict(
            buildRevokedSessionCacheKey(sid),
            { revokedAtMs } satisfies CachedRevokedSession,
            this.revokedTtlSeconds,
          ),
        );
      }
    }

    const results = await Promise.all(operations);
    const failed = results.find(
      (r): r is { ok: false; error: Error } => !r.ok,
    );

    if (failed) {
      const existing = this.pendingAccountInvalidations.get(accountId);
      if (existing) {
        existing.revokedAtMs = Math.max(existing.revokedAtMs, revokedAtMs);
        for (const sid of uniqueIds) {
          existing.sessionIds.add(sid);
        }
      } else {
        this.pendingAccountInvalidations.set(accountId, {
          revokedAtMs,
          sessionIds: new Set(uniqueIds),
        });
      }
      this.markLocalCacheUntrusted();
      this.logger.error(
        `Failed to sync account session revocation to Redis for accountId=${accountId} (${failed.error.message}); queuing replay and bypassing active cache`,
      );
      return;
    }

    for (const sid of uniqueIds) {
      this.pendingActiveClears.delete(sid);
    }
  }

  private isLocalCacheUntrusted(): boolean {
    return (
      this.hasPendingInvalidations() ||
      this.now() < this.localCacheUntrustedUntilMs
    );
  }

  private markLocalCacheUntrusted(nowMs = this.now()): void {
    this.localCacheUntrustedUntilMs = Math.max(
      this.localCacheUntrustedUntilMs,
      nowMs + this.activeCacheTtlSeconds * 1000,
    );
    this.ensureRetryTimer();
  }

  /**
   * Marks local active cache untrusted for the max active-cache TTL window without starting
   * a writer retry timer (used by reader instances such as api-gateway after Redis read errors or reconnects).
   */
  private markLocalCacheUntrustedForReadError(nowMs = this.now()): void {
    this.localCacheUntrustedUntilMs = Math.max(
      this.localCacheUntrustedUntilMs,
      nowMs + this.activeCacheTtlSeconds * 1000,
    );
  }

  private resolveEffectiveEpoch(
    epochKeyValue: number | null,
    syncBarrier: CachedSyncBarrier | null,
  ): number {
    const keyEpoch =
      typeof epochKeyValue === 'number' && Number.isFinite(epochKeyValue)
        ? epochKeyValue
        : 0;
    const barrierEpoch =
      typeof syncBarrier?.epoch === 'number' &&
      Number.isFinite(syncBarrier.epoch)
        ? syncBarrier.epoch
        : 0;
    return Math.max(keyEpoch, barrierEpoch);
  }

  private isCachedActiveInvalidatedByBarrier(
    cachedActive: CachedActiveSession,
    effectiveEpoch: number,
    syncBarrier: CachedSyncBarrier | null,
  ): boolean {
    if (effectiveEpoch > 0) {
      const cachedEpoch =
        typeof cachedActive.cacheEpoch === 'number'
          ? cachedActive.cacheEpoch
          : 0;
      return cachedEpoch !== effectiveEpoch;
    }

    if (
      syncBarrier !== null &&
      typeof syncBarrier.validAfterMs === 'number'
    ) {
      return (
        typeof cachedActive.cachedAtMs !== 'number' ||
        cachedActive.cachedAtMs <= syncBarrier.validAfterMs
      );
    }

    return false;
  }

  private async publishSyncBarrierStrict(
    validAfterMs = this.now(),
  ): Promise<CacheWriteResult> {
    if (!this.cache) {
      return { ok: false, error: new Error('Session cache is not configured') };
    }

    let nextEpoch: number;
    let effectiveValidAfterMs = validAfterMs;

    if (this.cache.incrStrict) {
      const incrRes = await this.incrCacheStrict(SESSION_CACHE_EPOCH_KEY);
      if (!incrRes.ok) {
        return incrRes;
      }
      nextEpoch = incrRes.value;
    } else {
      const currentRes = await this.readCacheStrict<CachedSyncBarrier>(
        SESSION_CACHE_VALID_AFTER_KEY,
      );
      if (!currentRes.ok) {
        return { ok: false, error: currentRes.error };
      }
      const prevEpoch =
        typeof currentRes.value?.epoch === 'number'
          ? currentRes.value.epoch
          : 0;
      const prevValidAfter =
        typeof currentRes.value?.validAfterMs === 'number'
          ? currentRes.value.validAfterMs
          : 0;
      nextEpoch = prevEpoch + 1;
      effectiveValidAfterMs = Math.max(validAfterMs, prevValidAfter);
    }

    return this.writeCacheStrict(
      SESSION_CACHE_VALID_AFTER_KEY,
      {
        validAfterMs: effectiveValidAfterMs,
        epoch: nextEpoch,
      } satisfies CachedSyncBarrier,
      this.revokedTtlSeconds,
    );
  }

  private ensureRetryTimer(): void {
    if (this.retryTimer || !this.cache) {
      return;
    }
    this.retryTimer = setInterval(() => {
      void this.flushPendingInvalidations();
    }, this.retryIntervalMs);
    this.retryTimer.unref?.();
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      clearInterval(this.retryTimer);
      this.retryTimer = undefined;
    }
  }

  private checkLocalExplicitRevocation(
    accountId: string,
    sid: string,
  ): SessionCheckResult | null {
    if (this.pendingSessionInvalidations.has(sid)) {
      return {
        active: false,
        reason: 'SESSION_REVOKED',
        source: 'redis_revoked',
      };
    }

    const pendingAccount = this.pendingAccountInvalidations.get(accountId);
    if (pendingAccount?.sessionIds.has(sid)) {
      return {
        active: false,
        reason: 'SESSION_REVOKED',
        source: 'redis_revoked',
      };
    }

    return null;
  }

  private checkLocalRevocationWithCreatedAt(
    accountId: string,
    sid: string,
    createdAtMs: number,
  ): SessionCheckResult | null {
    const explicit = this.checkLocalExplicitRevocation(accountId, sid);
    if (explicit) {
      return explicit;
    }

    const pendingAccount = this.pendingAccountInvalidations.get(accountId);
    if (pendingAccount && createdAtMs <= pendingAccount.revokedAtMs) {
      return {
        active: false,
        reason: 'ACCOUNT_REVOKED',
        source: 'redis_revoked',
      };
    }

    return null;
  }

  private computeActiveCacheTtlSeconds(
    nowMs: number,
    sessionExpiresAtMs: number,
    tokenExpSeconds?: number,
  ): number {
    const remainingSessionSec = Math.floor((sessionExpiresAtMs - nowMs) / 1000);
    const remainingTokenSec =
      typeof tokenExpSeconds === 'number' && Number.isFinite(tokenExpSeconds)
        ? Math.floor(tokenExpSeconds - nowMs / 1000)
        : this.activeCacheTtlSeconds;

    return Math.min(
      this.activeCacheTtlSeconds,
      remainingSessionSec,
      remainingTokenSec,
    );
  }

  private async readCacheStrict<T>(key: string): Promise<CacheReadResult<T>> {
    if (!this.cache) {
      return { ok: false, error: new Error('Session cache is not configured') };
    }
    try {
      const value = this.cache.getStrict
        ? await this.cache.getStrict<T>(key)
        : await this.cache.get<T>(key);
      return { ok: true, value };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(
        `Session cache strict get failed for key "${key}": ${err.message}`,
      );
      return { ok: false, error: err };
    }
  }

  private async writeCacheStrict(
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<CacheWriteResult> {
    if (!this.cache) {
      return { ok: false, error: new Error('Session cache is not configured') };
    }
    try {
      if (this.cache.setStrict) {
        await this.cache.setStrict(key, value, ttlSeconds);
      } else {
        await this.cache.set(key, value, ttlSeconds);
      }
      return { ok: true };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(
        `Session cache strict set failed for key "${key}": ${err.message}`,
      );
      return { ok: false, error: err };
    }
  }

  private async deleteCacheStrict(
    key: string | string[],
  ): Promise<CacheWriteResult> {
    if (!this.cache) {
      return { ok: false, error: new Error('Session cache is not configured') };
    }
    try {
      if (this.cache.delStrict) {
        await this.cache.delStrict(key);
      } else {
        await this.cache.del(key);
      }
      return { ok: true };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(`Session cache strict del failed: ${err.message}`);
      return { ok: false, error: err };
    }
  }

  private async incrCacheStrict(key: string): Promise<CacheIncrResult> {
    if (!this.cache?.incrStrict) {
      return {
        ok: false,
        error: new Error('Session cache incrStrict is not configured'),
      };
    }
    try {
      const value = await this.cache.incrStrict(key);
      return { ok: true, value };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(
        `Session cache strict incr failed for key "${key}": ${err.message}`,
      );
      return { ok: false, error: err };
    }
  }
}
