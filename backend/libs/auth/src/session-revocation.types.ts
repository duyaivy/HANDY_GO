export const SESSION_STATUS_CHECKER = 'SESSION_STATUS_CHECKER';
export const SESSION_CACHE_STORE = 'SESSION_CACHE_STORE';
export const SESSION_STATUS_AUTHORITY = 'SESSION_STATUS_AUTHORITY';
export const SESSION_REVOCATION_OPTIONS = 'SESSION_REVOCATION_OPTIONS';

export const SESSION_ACTIVE_KEY_PREFIX = 'auth:session:active:';
export const SESSION_REVOKED_KEY_PREFIX = 'auth:session:revoked:';
export const ACCOUNT_REVOKED_BEFORE_KEY_PREFIX = 'auth:account:revoked-before:';
export const SESSION_CACHE_VALID_AFTER_KEY = 'auth:session:cache-valid-after';
export const SESSION_CACHE_EPOCH_KEY = 'auth:session:cache-epoch';

export const DEFAULT_SESSION_ACTIVE_CACHE_TTL_SECONDS = 300;
export const DEFAULT_SESSION_REVOKED_TTL_SECONDS = 86_400;
export const DEFAULT_SESSION_STATUS_TIMEOUT_MS = 2_000;
export const DEFAULT_SESSION_SYNC_RETRY_INTERVAL_MS = 1_000;

export function buildActiveSessionCacheKey(sid: string): string {
  return `${SESSION_ACTIVE_KEY_PREFIX}${sid}`;
}

export function buildRevokedSessionCacheKey(sid: string): string {
  return `${SESSION_REVOKED_KEY_PREFIX}${sid}`;
}

export function buildAccountRevokedBeforeKey(accountId: string): string {
  return `${ACCOUNT_REVOKED_BEFORE_KEY_PREFIX}${accountId}`;
}

export interface SessionCacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
  del(key: string | string[]): Promise<void>;
  /**
   * Optional strict variants (implemented by RedisService) that throw on disconnect/command failure
   * instead of swallowing errors as cache misses or no-ops.
   */
  getStrict?<T>(key: string): Promise<T | null>;
  setStrict?(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
  delStrict?(key: string | string[]): Promise<void>;
  incrStrict?(key: string): Promise<number>;
  /** Optional hook invoked when Redis connects/reconnects and becomes ready to accept commands. */
  onReconnect?(
    listener: (info?: { isInitialConnect?: boolean }) => void,
  ): () => void;
}

export interface CachedActiveSession {
  accountId: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
  /** Timestamp (ms) when this active session entry was cached in Redis. */
  cachedAtMs?: number;
  /** Monotonic Redis cache epoch observed when this active session was verified. */
  cacheEpoch?: number;
}

export interface CachedRevokedSession {
  revokedAtMs: number;
}

export interface CachedAccountRevocation {
  revokedBeforeMs: number;
}

export interface CachedSyncBarrier {
  validAfterMs: number;
  /** Monotonic epoch bumped atomically on every sync barrier (immune to cross-host clock skew). */
  epoch?: number;
}

export interface SessionStatusInput {
  accountId?: string;
  userId?: string;
  sid?: string;
  /** Unix timestamp in seconds from JWT `exp` claim. */
  tokenExp?: number;
}

export interface SessionStatusAuthorityInput {
  accountId: string;
  userId: string;
  sid: string;
}

export interface SessionStatusAuthorityResponse {
  active: boolean;
  createdAtMs?: number;
  expiresAtMs?: number;
}

export interface SessionStatusAuthority {
  inspectSession(
    input: SessionStatusAuthorityInput,
  ): Promise<SessionStatusAuthorityResponse>;
}

export type SessionRevocationReason =
  | 'MISSING_SESSION_CLAIMS'
  | 'SESSION_REVOKED'
  | 'ACCOUNT_REVOKED'
  | 'SESSION_INACTIVE'
  | 'SESSION_CHECK_UNAVAILABLE';

export type SessionCheckSource =
  | 'validation'
  | 'redis_revoked'
  | 'redis_cache'
  | 'authority'
  | 'fallback_error';

export interface SessionCheckResult {
  active: boolean;
  reason?: SessionRevocationReason;
  source: SessionCheckSource;
}

export interface SessionStatusChecker {
  isSessionActive(input: SessionStatusInput): Promise<SessionCheckResult>;
}

export interface SessionRevocationOptions {
  /** Max TTL in seconds for active session cache entries. Default: 300s. */
  activeCacheTtlSeconds?: number;
  /** TTL in seconds for revocation tombstones and account-wide revocation markers. Default: 86400s. */
  revokedTtlSeconds?: number;
  /** Retry interval in milliseconds while pending Redis invalidations await sync. Default: 1000ms. */
  retryIntervalMs?: number;
  /** Optional clock provider for deterministic testing. */
  now?: () => number;
}

export interface RevokedSessionsResult {
  accountId: string;
  sessionIds: string[];
  revokedAt: Date;
  invalidated?: boolean;
}
