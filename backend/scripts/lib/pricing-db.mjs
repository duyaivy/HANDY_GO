import pg from 'pg';

export const PRICE_BATCH_SIZE = 100;

export function pricingPool(service) {
  const key = `DATABASE_URL_${service.toUpperCase()}`;
  const connectionString =
    process.env[key]?.trim() || process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('Missing database configuration');
  return new pg.Pool({
    connectionString,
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
