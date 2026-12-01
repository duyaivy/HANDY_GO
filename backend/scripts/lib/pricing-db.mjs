import pg from 'pg';

export const PRICE_BATCH_SIZE = 100;

const EXPECTED_SCHEMAS = {
  order: 'order_service',
  catalog: 'catalog_service',
  bidding: 'bidding_service',
};

export function pricingPool(service) {
  const normalized = service.trim().toLowerCase().replace(/-service$/, '');
  const key = `DATABASE_URL_${normalized.toUpperCase().replaceAll('-', '_')}`;
  const raw = process.env[key]?.trim();
  if (!raw) throw new Error(`${key} is required`);

  const expectedSchema = EXPECTED_SCHEMAS[normalized];
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid PostgreSQL URL for ${normalized}; check ${key}`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.replaceAll('/', '')) {
    throw new Error(`Invalid PostgreSQL URL for ${normalized}; check ${key}`);
  }
  const configuredSchema = url.searchParams.get('schema')?.trim();
  if (expectedSchema && configuredSchema && configuredSchema !== expectedSchema) {
    throw new Error(`Invalid database schema for ${normalized}; expected ${expectedSchema}`);
  }
  if (expectedSchema) {
    url.searchParams.set('schema', expectedSchema);
  }

  return new pg.Pool({
    connectionString: url.toString(),
    max: 1,
    connectionTimeoutMillis: 5000,
  });
}

export function validPriceRange(min, max) {
  return (
    [min, max].every(
      (price) =>
        Number.isSafeInteger(price) && price > 0 && price <= 9_999_999_999,
    ) && min < max
  );
}

export function reportScriptError(operation, error) {
  const code =
    typeof error?.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)
      ? ` (${error.code})`
      : '';
  console.error(
    `${operation} failed${code}. Check the applicable database and service configuration.`,
  );
  process.exitCode = 1;
}
