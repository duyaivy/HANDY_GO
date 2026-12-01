import { Logger } from '@nestjs/common';
import type { PoolConfig } from 'pg';

export const SERVICE_DATABASE_SCHEMAS: Record<string, string> = {
  auth: 'auth_service',
  'user-trust': 'user_trust_service',
  catalog: 'catalog_service',
  order: 'order_service',
  bidding: 'bidding_service',
  matching: 'matching_service',
  payment: 'payment_service',
  wallet: 'wallet_service',
  tracking: 'tracking_service',
  notification: 'notification_service',
  message: 'message',
};

export function normalizeDatabaseServiceKey(service: string): string {
  return service.trim().toLowerCase().replace(/-service$/, '');
}

export function serviceDatabaseEnvKey(service: string): string {
  const key = normalizeDatabaseServiceKey(service);
  return `DATABASE_URL_${key.toUpperCase().replaceAll('-', '_')}`;
}

export function expectedDatabaseSchema(service: string): string {
  const key = normalizeDatabaseServiceKey(service);
  const schema = SERVICE_DATABASE_SCHEMAS[key];
  if (!schema) {
    throw new Error(`Unknown database-owning service: ${service}`);
  }
  return schema;
}

/** Validate and normalize a service-specific PostgreSQL URL without global fallbacks or credential leakage. */
export function resolveServiceDatabaseConfig(
  service: string,
  expectedSchema?: string,
  rawOverride?: string,
): { connectionString: string; schema: string } {
  const key = normalizeDatabaseServiceKey(service);
  const envKey = serviceDatabaseEnvKey(key);
  const schema = expectedSchema ?? expectedDatabaseSchema(key);
  const raw = (rawOverride ?? process.env[envKey])?.trim();
  if (!raw) {
    throw new Error(`${envKey} is required`);
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid PostgreSQL URL for ${key}; check ${envKey}`);
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.pathname.replaceAll('/', '') ||
    url.port === '0'
  ) {
    throw new Error(`Invalid PostgreSQL URL for ${key}; check ${envKey}`);
  }
  if (['host', 'hostaddr', 'port', 'user', 'password', 'dbname', 'database'].some((key) => url.searchParams.has(key))) {
    throw new Error(`Invalid PostgreSQL URL for ${key}; use URL authority and path for connection settings`);
  }
  if (url.searchParams.has('connection_limit') || url.searchParams.has('pool_timeout')) {
    throw new Error(`Invalid PostgreSQL URL for ${key}; use DB_POOL_* for adapter limits`);
  }

  const schemas = url.searchParams.getAll('schema');
  if (schemas.length > 1 || (schemas.length === 1 && schemas[0] !== schema)) {
    throw new Error(`Invalid database schema for ${key}; expected ${schema}`);
  }
  url.searchParams.set('schema', schema);

  return { connectionString: url.toString(), schema };
}

/** Prisma v7 delegates pooling to pg, not Prisma URL connection_limit. */
export function databasePoolConfig(connectionString: string, service: string): PoolConfig {
  const key = `DB_POOL_MAX_${service.toUpperCase().replaceAll('-', '_')}`;
  const raw = process.env[key]?.trim() || process.env.DB_POOL_MAX?.trim() || undefined;
  if (process.env.NODE_ENV === 'production' && raw === undefined) {
    throw new Error(`${key} or DB_POOL_MAX is required in production`);
  }
  const integer = (value: string, name: string, max: number): number => {
    if (!/^[1-9][0-9]*$/.test(value) || Number(value) > max) {
      throw new Error(`${name} must be an integer between 1 and ${max}`);
    }
    return Number(value);
  };
  try {
    const url = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.replaceAll('/', '') || url.port === '0') throw new Error();
    // These parameters do not configure pg's pool; reject misleading budgets.
    if (url.searchParams.has('connection_limit') || url.searchParams.has('pool_timeout')) {
      throw new Error();
    }
  } catch {
    throw new Error(`Invalid PostgreSQL URL for ${service}; use DB_POOL_* for adapter limits`);
  }
  return {
    connectionString,
    max: integer(raw ?? '5', key, 100),
    connectionTimeoutMillis: integer(process.env.DB_POOL_TIMEOUT_MS?.trim() || '5000', 'DB_POOL_TIMEOUT_MS', 60000),
    idleTimeoutMillis: integer(process.env.DB_POOL_IDLE_MS?.trim() || '10000', 'DB_POOL_IDLE_MS', 300000),
    application_name: `handygo-${service}`,
  };
}

/** Do not log driver messages: they can contain URLs, SQL and credentials. */
export function databasePoolError(service: string): () => void {
  const logger = new Logger('DatabasePool');
  return () => logger.error(`PostgreSQL idle connection failed for ${service}; check endpoint availability and connection budget`);
}

export function sanitizeDatabaseErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, '[database URL]');
}

/** Require explicit service-specific database URL; never fall back to global DATABASE_URL or hardcoded URLs. */
export function runtimeDatabaseUrl(service: string, expectedSchema?: string): string {
  return resolveServiceDatabaseConfig(service, expectedSchema).connectionString;
}
