import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  buildAccountRevokedBeforeKey,
  buildActiveSessionCacheKey,
  buildRevokedSessionCacheKey,
  DEFAULT_SESSION_ACTIVE_CACHE_TTL_SECONDS,
  DEFAULT_SESSION_REVOKED_TTL_SECONDS,
  SESSION_CACHE_STORE,
  SESSION_REVOCATION_OPTIONS,
  SESSION_STATUS_AUTHORITY,
  type CachedAccountRevocation,
  type CachedActiveSession,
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

@Injectable()
export class SessionRevocationService implements SessionStatusChecker {
  private readonly logger = new Logger(SessionRevocationService.name);
  private readonly activeCacheTtlSeconds: number;
  private readonly revokedTtlSeconds: number;
  private readonly now: () => number;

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
    this.now = options?.now ?? (() => Date.now());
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

    // 1. Check revocation tombstones & cached active state in Redis first
    if (this.cache) {
      const [revokedSession, accountRevocation] = await Promise.all([
        this.safeCacheGet<CachedRevokedSession>(revokedKey),
        this.safeCacheGet<CachedAccountRevocation>(accountRevokedKey),
      ]);

      if (revokedSession) {
        return {
          active: false,
          reason: 'SESSION_REVOKED',
          source: 'redis_revoked',
        };
      }

      const cachedActive =
        await this.safeCacheGet<CachedActiveSession>(activeKey);
      if (cachedActive) {
        const nowMs = this.now();
        const matchesIdentity =
          cachedActive.accountId === accountId &&
          cachedActive.userId === userId;
        const notExpired =
          typeof cachedActive.expiresAtMs === 'number' &&
          cachedActive.expiresAtMs > nowMs;

        if (
          accountRevocation &&
          typeof accountRevocation.revokedBeforeMs === 'number' &&
          typeof cachedActive.createdAtMs === 'number' &&
          cachedActive.createdAtMs <= accountRevocation.revokedBeforeMs
        ) {
          await this.safeCacheDel(activeKey);
          return {
            active: false,
            reason: 'ACCOUNT_REVOKED',
            source: 'redis_revoked',
          };
        }

        if (matchesIdentity && notExpired) {
          return {
            active: true,
            source: 'redis_cache',
          };
        }

        // Stale or mismatched cache entry: evict and consult authority
        await this.safeCacheDel(activeKey);
      }
    }

    // 2. Cache miss or Redis unavailable: query source of truth (fail-closed)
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
        : nowMs + this.activeCacheTtlSeconds * 1000;

    if (expiresAtMs <= nowMs) {
      return {
        active: false,
        reason: 'SESSION_INACTIVE',
        source: 'authority',
      };
    }

    // 3. Re-check tombstones to prevent concurrent logout/password-change race resurrection
    if (this.cache) {
      const [revokedAfterFlight, accountRevokedAfterFlight] = await Promise.all(
        [
          this.safeCacheGet<CachedRevokedSession>(revokedKey),
          this.safeCacheGet<CachedAccountRevocation>(accountRevokedKey),
        ],
      );

      if (revokedAfterFlight) {
        return {
          active: false,
          reason: 'SESSION_REVOKED',
          source: 'redis_revoked',
        };
      }

      if (
        accountRevokedAfterFlight &&
        typeof accountRevokedAfterFlight.revokedBeforeMs === 'number' &&
        createdAtMs <= accountRevokedAfterFlight.revokedBeforeMs
      ) {
        return {
          active: false,
          reason: 'ACCOUNT_REVOKED',
          source: 'redis_revoked',
        };
      }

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
        };
        await this.safeCacheSet(activeKey, entry, ttlSeconds);
      }
    }

    return {
      active: true,
      source: 'authority',
    };
  }

  /**
   * Immediately invalidates a single session (e.g., on logout or absolute 7-day expiry).
   * Evicts active cache and writes a revocation tombstone so concurrent reads cannot resurrect it.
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
    await Promise.all([
      this.safeCacheDel(activeKey),
      this.safeCacheSet(revokedKey, { revokedAtMs } satisfies CachedRevokedSession, this.revokedTtlSeconds),
    ]);
  }

  /**
   * Rollback-safe cache eviction of active session keys (safe to call inside a transaction).
   * Does not write revocation tombstones; a rollback merely triggers a harmless DB cache miss.
   */
  async clearActiveSessions(sessionIds: readonly string[]): Promise<void> {
    if (!this.cache || sessionIds.length === 0) {
      return;
    }
    const uniqueIds = [...new Set(sessionIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return;
    }
    await this.safeCacheDel(uniqueIds.map(buildActiveSessionCacheKey));
  }

  /**
   * Immediately invalidates all sessions of an account (e.g., changePassword, resetPassword, account ban).
   * Evicts active keys, writes per-session tombstones, and records an account-level revocation timestamp.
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
    const operations: Promise<void>[] = [
      this.safeCacheSet(
        buildAccountRevokedBeforeKey(accountId),
        { revokedBeforeMs: revokedAtMs } satisfies CachedAccountRevocation,
        this.revokedTtlSeconds,
      ),
    ];

    if (uniqueIds.length > 0) {
      operations.push(
        this.safeCacheDel(uniqueIds.map(buildActiveSessionCacheKey)),
      );
      for (const sid of uniqueIds) {
        operations.push(
          this.safeCacheSet(
            buildRevokedSessionCacheKey(sid),
            { revokedAtMs } satisfies CachedRevokedSession,
            this.revokedTtlSeconds,
          ),
        );
      }
    }

    await Promise.all(operations);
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

  private async safeCacheGet<T>(key: string): Promise<T | null> {
    if (!this.cache) return null;
    try {
      return await this.cache.get<T>(key);
    } catch (error) {
      this.logger.warn(
        `Session cache get failed for key "${key}": ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async safeCacheSet(
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.set(key, value, ttlSeconds);
    } catch (error) {
      this.logger.warn(
        `Session cache set failed for key "${key}": ${(error as Error).message}`,
      );
    }
  }

  private async safeCacheDel(key: string | string[]): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.del(key);
    } catch (error) {
      this.logger.warn(
        `Session cache del failed: ${(error as Error).message}`,
      );
    }
  }
}
