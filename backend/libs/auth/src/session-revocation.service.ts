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
  DEFAULT_SESSION_REVOKED_TTL_SECONDS,
  DEFAULT_SESSION_SYNC_RETRY_INTERVAL_MS,
  SESSION_CACHE_STORE,
  SESSION_REVOCATION_OPTIONS,
  SESSION_STATUS_AUTHORITY,
  type CachedAccountRevocation,
  type CachedRevokedSession,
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

/**
 * Authoritative DB-first session revocation checker with negative-only Redis tombstone fast-reject.
 *
 * Consistency guarantee (HG-100):
 * - NEVER trusts or writes a positive active-session cache in Redis (`auth:session:active:{sid}`).
 *   Even under asymmetric multi-VPS failures where `auth-service -> Redis` fails while
 *   `api-gateway / downstream -> Redis` remains healthy, every non-tombstoned session MUST be
 *   verified against `SESSION_STATUS_AUTHORITY` (PostgreSQL), providing a 0ms stale-allow window.
 * - Uses Redis strictly as a negative revocation cache (`auth:session:revoked:{sid}` and
 *   `auth:account:revoked-before:{accountId}`) to fast-reject revoked tokens with 0 DB load when
 *   Redis is healthy, with automatic pending replay on reconnect/retry if writer sync fails.
 * - Fails closed (`SESSION_CHECK_UNAVAILABLE`) whenever the authority is unavailable.
 */
@Injectable()
export class SessionRevocationService
  implements SessionStatusChecker, OnModuleDestroy
{
  private readonly logger = new Logger(SessionRevocationService.name);
  private readonly revokedTtlSeconds: number;
  private readonly retryIntervalMs: number;
  private readonly now: () => number;

  private readonly pendingSessionInvalidations = new Map<string, number>();
  private readonly pendingAccountInvalidations = new Map<
    string,
    { revokedAtMs: number; sessionIds: Set<string> }
  >();
  private retryTimer?: ReturnType<typeof setInterval>;
  private unsubscribeReconnect?: () => void;
  private inFlightFlush?: Promise<boolean>;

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
      this.unsubscribeReconnect = this.cache.onReconnect(() => {
        if (this.hasPendingInvalidations()) {
          void this.flushPendingInvalidations();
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
      this.pendingAccountInvalidations.size > 0
    );
  }

  /**
   * Replays all pending Redis negative-tombstone invalidations accumulated while the writer's
   * Redis connection was unavailable.
   */
  async flushPendingInvalidations(): Promise<boolean> {
    if (!this.cache) {
      return false;
    }

    if (!this.hasPendingInvalidations()) {
      this.clearRetryTimer();
      return true;
    }

    if (this.inFlightFlush) {
      return this.inFlightFlush;
    }

    this.inFlightFlush = this.executePendingInvalidationsFlush().finally(() => {
      this.inFlightFlush = undefined;
    });
    return this.inFlightFlush;
  }

  private async executePendingInvalidationsFlush(): Promise<boolean> {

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

    if (allSucceeded && !this.hasPendingInvalidations()) {
      this.clearRetryTimer();
      return true;
    }

    if (this.hasPendingInvalidations()) {
      this.ensureRetryTimer();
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

    const { accountId, userId, sid } = input;
    const revokedKey = buildRevokedSessionCacheKey(sid);
    const accountRevokedKey = buildAccountRevokedBeforeKey(accountId);

    // 1. If this instance has pending tombstones waiting to sync to Redis, attempt immediate replay.
    if (this.cache && this.hasPendingInvalidations()) {
      await this.flushPendingInvalidations();
    }

    // 2. Never allow a session that is explicitly pending revocation locally.
    const localRevocation = this.checkLocalExplicitRevocation(accountId, sid);
    if (localRevocation) {
      return localRevocation;
    }

    // 3. Negative-only Redis tombstone fast-reject (0 DB calls for already-revoked sessions).
    //    Positive active cache is intentionally NOT consulted so asymmetric writer->Redis
    //    failures can never serve a stale allow hit.
    if (this.cache) {
      const revokedRes =
        await this.readCacheStrict<CachedRevokedSession>(revokedKey);
      if (revokedRes.ok && revokedRes.value) {
        return {
          active: false,
          reason: 'SESSION_REVOKED',
          source: 'redis_revoked',
        };
      }
    }

    // 4. Authoritative PostgreSQL session check via SESSION_STATUS_AUTHORITY (fail-closed).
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
        : Number.POSITIVE_INFINITY;

    if (expiresAtMs <= nowMs) {
      return {
        active: false,
        reason: 'SESSION_INACTIVE',
        source: 'authority',
      };
    }

    // 5. Re-check local pending revocations & Redis tombstones after the authority RPC to close
    //    the concurrent race window where logout/changePassword commits right after DB read.
    const localRevocationAfter = this.checkLocalRevocationWithCreatedAt(
      accountId,
      sid,
      createdAtMs,
    );
    if (localRevocationAfter) {
      return localRevocationAfter;
    }

    if (this.cache) {
      const [revokedAfterRes, accountRevokedAfterRes] = await Promise.all([
        this.readCacheStrict<CachedRevokedSession>(revokedKey),
        this.readCacheStrict<CachedAccountRevocation>(accountRevokedKey),
      ]);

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
    }

    return {
      active: true,
      source: 'authority',
    };
  }

  /**
   * Records a single-session revocation tombstone in Redis (and evicts any legacy positive key).
   * On any Redis failure, queues replay for reconnect/retry while DB authority continues enforcing
   * immediate rejection across all services.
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
      this.ensureRetryTimer();
      const errMsg = !delResult.ok
        ? delResult.error.message
        : (setResult as { ok: false; error: Error }).error.message;
      this.logger.error(
        `Failed to sync session revocation tombstone to Redis for sid=${sid} (${errMsg}); queuing replay`,
      );
      return;
    }

    const existingPending = this.pendingSessionInvalidations.get(sid);
    if (existingPending !== undefined && existingPending <= revokedAtMs) {
      this.pendingSessionInvalidations.delete(sid);
    }

    if (!this.hasPendingInvalidations()) {
      this.clearRetryTimer();
    }
  }

  /**
   * Records account-wide revocation tombstones in Redis (e.g., changePassword, resetPassword).
   * On any Redis failure, queues replay for reconnect/retry while DB authority continues enforcing
   * immediate rejection across all services.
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
      this.ensureRetryTimer();
      this.logger.error(
        `Failed to sync account session revocation tombstones to Redis for accountId=${accountId} (${failed.error.message}); queuing replay`,
      );
      return;
    }

    const existingPending = this.pendingAccountInvalidations.get(accountId);
    if (existingPending) {
      for (const sid of uniqueIds) {
        existingPending.sessionIds.delete(sid);
      }
      existingPending.revokedAtMs = Math.max(
        existingPending.revokedAtMs,
        revokedAtMs,
      );
      if (
        existingPending.sessionIds.size === 0 &&
        existingPending.revokedAtMs <= revokedAtMs
      ) {
        this.pendingAccountInvalidations.delete(accountId);
      }
    }

    if (!this.hasPendingInvalidations()) {
      this.clearRetryTimer();
    }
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
}
