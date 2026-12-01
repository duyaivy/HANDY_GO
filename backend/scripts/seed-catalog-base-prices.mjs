import Redis from 'ioredis';
import {
  PRICE_BATCH_SIZE,
  pricingPool,
  reportScriptError,
  validPriceRange,
} from './lib/pricing-db.mjs';

const DEFAULT_SERVICE_PRICE_MAP = [
  { keyword: 'máy lạnh', min: 150000, max: 450000 },
  { keyword: 'điều hòa', min: 150000, max: 450000 },
  { keyword: 'tủ lạnh', min: 150000, max: 500000 },
  { keyword: 'máy giặt', min: 150000, max: 400000 },
  { keyword: 'nước', min: 100000, max: 350000 },
  { keyword: 'điện', min: 100000, max: 350000 },
  { keyword: 'khóa', min: 100000, max: 300000 },
  { keyword: 'vệ sinh', min: 120000, max: 350000 },
  { keyword: 'sơn', min: 200000, max: 800000 },
  { keyword: 'mộc', min: 150000, max: 600000 },
  { keyword: 'nhà', min: 150000, max: 500000 },
];

export async function seedCatalogBasePrices(
  pool,
  { apply = false, log = console.log } = {},
) {
  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    inspected: 0,
    updated: 0,
    wouldUpdate: 0,
    skipped: 0,
    invalid: 0,
  };
  let cursor = null;
  for (;;) {
    const { rows } = await pool.query(
      `
      SELECT id, name, base_price_min, base_price_max FROM catalog_service.services
      WHERE ($1::uuid IS NULL OR id > $1) ORDER BY id LIMIT $2
    `,
      [cursor, PRICE_BATCH_SIZE],
    );
    if (rows.length === 0) break;
    cursor = rows.at(-1).id;
    for (const {
      id,
      name,
      base_price_min: currentMin,
      base_price_max: currentMax,
    } of rows) {
      summary.inspected++;
      const defaults = DEFAULT_SERVICE_PRICE_MAP.find(({ keyword }) =>
        name.toLowerCase().includes(keyword),
      );
      const min =
        currentMin === null ? (defaults?.min ?? 150000) : Number(currentMin);
      const max =
        currentMax === null ? (defaults?.max ?? 350000) : Number(currentMax);
      if (!validPriceRange(min, max)) {
        summary.invalid++;
        log(
          JSON.stringify({
            serviceId: id,
            issue: 'invalid_existing_or_combined_range',
          }),
        );
      } else if (currentMin !== null && currentMax !== null) {
        summary.skipped++;
      } else if (!apply) {
        summary.wouldUpdate++;
      } else {
        const { rowCount } = await pool.query(
          `
          UPDATE catalog_service.services SET base_price_min = COALESCE(base_price_min, $2),
            base_price_max = COALESCE(base_price_max, $3), updated_at = now()
          WHERE id = $1 AND base_price_min IS NOT DISTINCT FROM $4::numeric
            AND base_price_max IS NOT DISTINCT FROM $5::numeric
        `,
          [id, min, max, currentMin, currentMax],
        );
        if (rowCount) summary.updated++;
        else summary.skipped++;
      }
    }
  }
  log(JSON.stringify(summary));
  return summary;
}

async function run() {
  const args = process.argv.slice(2);
  if (
    args.length > 1 ||
    (args[0] && !['--apply', '--dry-run'].includes(args[0]))
  ) {
    console.error('Usage: seed:catalog:base-prices [--dry-run|--apply]');
    process.exitCode = 1;
    return;
  }
  const apply = args[0] === '--apply';
  const pool = pricingPool('catalog');
  const redis = apply
    ? new Redis(process.env.REDIS_URL?.trim() || 'redis://localhost:6379', {
        lazyConnect: true,
        retryStrategy: () => null,
        connectTimeout: 5000,
        commandTimeout: 5000,
      })
    : null;
  // ioredis error messages may include connection details.
  redis?.on('error', () => {});
  try {
    await redis?.connect();
    try {
      await seedCatalogBasePrices(pool, { apply });
    } finally {
      if (redis) {
        for (const pattern of [
          'catalog:services:*',
          'catalog:service:*',
          'catalog:categories:*',
          'catalog:category:*',
        ]) {
          for await (const keys of redis.scanStream({
            match: pattern,
            count: 100,
          })) {
            if (keys.length) await redis.del(...keys);
          }
        }
      }
    }
  } finally {
    redis?.disconnect();
    await pool.end();
  }
}

if (import.meta.main)
  run().catch((error) => reportScriptError('Catalog price seed', error));
