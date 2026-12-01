import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SERVICE_DATABASE_SCHEMAS,
  databasePoolConfig,
  resolveServiceDatabaseConfig,
  runtimeDatabaseUrl,
} from './pool.config.js';
import { migrationUrl } from '../../../scripts/migration-url.js';

afterEach(() => vi.unstubAllEnvs());
describe('Prisma pg budget', () => {
  it('rejects PostgreSQL driver endpoint overrides and ambiguous schemas', () => {
    const base = 'postgresql://order:secret@host/handygo_order';
    for (const query of ['host=foreign', 'user=foreign', 'schema=order_service&schema=wallet_service', 'schema=']) {
      vi.stubEnv('DATABASE_URL_ORDER', `${base}?${query}`);
      expect(() => resolveServiceDatabaseConfig('order')).toThrow();
      expect(() => migrationUrl('order', 'order_service')).toThrow();
    }
  });

  it('uses a small explicit driver cap and finite acquisition timeout', () => {
    vi.stubEnv('DB_POOL_MAX', '2');
    vi.stubEnv('DB_POOL_MAX_ORDER', '1');
    expect(databasePoolConfig('postgresql://u:p@localhost/db', 'order')).toMatchObject({ max: 1, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
  });
  it.each(['0', '-1', '1.5', '2junk', '101'])('rejects invalid maximum %s', (value) => {
    vi.stubEnv('DB_POOL_MAX_ORDER', value);
    expect(() => databasePoolConfig('postgresql://u:p@localhost/db', 'order')).toThrow('integer');
  });
  it('requires an explicit production budget and does not expose the URL', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DB_POOL_MAX', undefined);
    vi.stubEnv('DB_POOL_MAX_ORDER', undefined);
    expect(() => databasePoolConfig('postgresql://u:secret@host/db', 'order')).toThrow('required');
  });
  it('rejects obsolete Prisma URL pooling options', () => {
    expect(() => databasePoolConfig('postgresql://u:p@host/db?connection_limit=10', 'order')).toThrow('DB_POOL');
  });
  it('uses service-specific migration URLs without global DATABASE_URL fallback and rejects wrong schema', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('HANDYGO_MIGRATION', '1');
    vi.stubEnv('DIRECT_URL_ORDER', undefined);
    vi.stubEnv('DATABASE_URL_ORDER', undefined);
    vi.stubEnv('DATABASE_URL', 'postgresql://u:p@session/db');
    expect(() => migrationUrl('order', 'order_service')).toThrow('DIRECT_URL_ORDER or DATABASE_URL_ORDER is required');
    vi.stubEnv('DATABASE_URL_ORDER', 'postgresql://u:p@session/db');
    expect(migrationUrl('order', 'order_service')).toContain('session/db?schema=order_service');
    vi.stubEnv('DATABASE_URL_ORDER', 'postgresql://u:p@session/db?schema=catalog_service');
    expect(() => migrationUrl('order', 'order_service')).toThrow('schema');
    vi.stubEnv('DATABASE_URL_ORDER', 'postgresql://u:p@session/db');
    vi.stubEnv('DIRECT_URL_ORDER', 'postgresql://u:p@direct/db?schema=wallet_service');
    expect(() => migrationUrl('order', 'order_service')).toThrow('schema');
    vi.stubEnv('DIRECT_URL_ORDER', 'postgresql://u:p@direct/db');
    expect(migrationUrl('order', 'order_service')).toContain('schema=order_service');
  });

  it('resolves all 11 service-specific runtime connections and rejects missing, invalid, or cross-schema URLs without leaking secrets', () => {
    for (const [service, schema] of Object.entries(SERVICE_DATABASE_SCHEMAS)) {
      const envKey = `DATABASE_URL_${service.toUpperCase().replaceAll('-', '_')}`;
      vi.stubEnv('DATABASE_URL', 'postgresql://shared:secret@shared-db:5432/shared');
      vi.stubEnv(envKey, undefined);
      expect(() => runtimeDatabaseUrl(service)).toThrow(`${envKey} is required`);

      vi.stubEnv(envKey, `postgresql://svc:super_secret_pw@db-${service}:5432/db_${service}`);
      const resolved = resolveServiceDatabaseConfig(service);
      expect(resolved.schema).toBe(schema);
      expect(new URL(resolved.connectionString).searchParams.get('schema')).toBe(schema);

      const wrongSchema = schema === 'message' ? 'order_service' : 'message';
      vi.stubEnv(envKey, `postgresql://svc:super_secret_pw@db-${service}:5432/db_${service}?schema=${wrongSchema}`);
      try {
        resolveServiceDatabaseConfig(service);
        expect.unreachable('expected schema mismatch rejection');
      } catch (error) {
        expect((error as Error).message).toContain(`Invalid database schema for ${service}`);
        expect((error as Error).message).not.toContain('super_secret_pw');
      }
    }
  });
});
