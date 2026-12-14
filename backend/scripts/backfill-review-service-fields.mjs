import pg from 'pg';
import { pathToFileURL } from 'node:url';

export const REVIEW_BACKFILL_BATCH_SIZE = 200;

const DATABASES = [
  ['userTrust', 'DATABASE_URL_USER_TRUST', 'user_trust_service'],
  ['orders', 'DATABASE_URL_ORDER', 'order_service'],
  ['catalog', 'DATABASE_URL_CATALOG', 'catalog_service'],
];

function resolveDatabaseUrl(envKey, schema, allowHostedDatabase) {
  const raw = process.env[envKey]?.trim();
  if (!raw) {
    throw new Error(
      `${envKey} is required; shared DATABASE_URL fallback is prohibited`,
    );
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid PostgreSQL URL in ${envKey}`);
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.replaceAll('/', '')
  ) {
    throw new Error(`Invalid PostgreSQL URL in ${envKey}`);
  }

  const configuredSchema = url.searchParams.get('schema')?.trim();
  if (configuredSchema && configuredSchema !== schema) {
    throw new Error(`Invalid database schema in ${envKey}; expected ${schema}`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (!isLocal && !allowHostedDatabase) {
    throw new Error(
      `${envKey} is non-local. Pass --allow-hosted-db only after reviewing the target database.`,
    );
  }

  url.searchParams.set('schema', schema);
  return url.toString();
}

export async function backfillReviewServiceFields(
  { userTrust, orders, catalog },
  {
    dryRun = true,
    batchSize = REVIEW_BACKFILL_BATCH_SIZE,
    warn = () => {},
  } = {},
) {
  if (!userTrust || !orders || !catalog) {
    throw new Error(
      'User Trust, Order, and Catalog database clients are required',
    );
  }
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error('batchSize must be a positive integer');
  }

  const summary = {
    mode: dryRun ? 'dry-run' : 'apply',
    inspected: 0,
    readyToBackfill: 0,
    updated: 0,
    missingOrders: 0,
    ordersWithoutServiceId: 0,
    missingCatalogNames: 0,
    catalogLookupFailures: 0,
    concurrentlyUpdated: 0,
  };
  let cursor = null;

  for (;;) {
    const { rows: reviews } = await userTrust.query(
      `
      SELECT id, order_id, service_name
      FROM user_trust_service.worker_reviews
      WHERE service_id IS NULL
        AND ($1::uuid IS NULL OR id > $1)
      ORDER BY id
      LIMIT $2
      `,
      [cursor, batchSize],
    );
    if (reviews.length === 0) break;

    cursor = reviews.at(-1).id;
    summary.inspected += reviews.length;

    const { rows: orderRows } = await orders.query(
      `
      SELECT id, service_id
      FROM order_service.orders
      WHERE id = ANY($1::uuid[])
      `,
      [reviews.map((review) => review.order_id)],
    );
    const ordersById = new Map(orderRows.map((order) => [order.id, order]));
    const serviceIds = [
      ...new Set(orderRows.map((order) => order.service_id).filter(Boolean)),
    ];

    let servicesById = new Map();
    if (serviceIds.length > 0) {
      try {
        const { rows: services } = await catalog.query(
          `
          SELECT id, name
          FROM catalog_service.services
          WHERE id = ANY($1::uuid[])
          `,
          [serviceIds],
        );
        servicesById = new Map(
          services.map((service) => [service.id, service]),
        );
      } catch {
        summary.catalogLookupFailures += 1;
        warn(
          'Catalog lookup failed during review backfill; service IDs will still be recovered and missing names left null.',
        );
      }
    }

    const updates = [];
    for (const review of reviews) {
      const order = ordersById.get(review.order_id);
      if (!order) {
        summary.missingOrders += 1;
        continue;
      }
      if (!order.service_id) {
        summary.ordersWithoutServiceId += 1;
        continue;
      }

      const catalogName = servicesById.get(order.service_id)?.name?.trim();
      const serviceName = review.service_name?.trim() || catalogName || null;
      if (!serviceName) summary.missingCatalogNames += 1;
      updates.push({
        reviewId: review.id,
        serviceId: order.service_id,
        serviceName,
      });
    }
    summary.readyToBackfill += updates.length;

    if (dryRun || updates.length === 0) continue;

    await userTrust.query('BEGIN');
    try {
      const result = await userTrust.query(
        `
        UPDATE user_trust_service.worker_reviews AS review
        SET service_id = update_row.service_id,
            service_name = COALESCE(
          NULLIF(BTRIM(review.service_name), ''),
              update_row.service_name
            ),
            updated_at = NOW()
        FROM UNNEST($1::uuid[], $2::uuid[], $3::text[])
          AS update_row(review_id, service_id, service_name)
        WHERE review.id = update_row.review_id
          AND review.service_id IS NULL
        `,
        [
          updates.map((update) => update.reviewId),
          updates.map((update) => update.serviceId),
          updates.map((update) => update.serviceName),
        ],
      );
      await userTrust.query('COMMIT');
      const updated = result.rowCount ?? 0;
      summary.updated += updated;
      summary.concurrentlyUpdated += updates.length - updated;
    } catch (error) {
      await userTrust.query('ROLLBACK');
      throw error;
    }
  }

  return summary;
}

function parseArguments(args) {
  const allowed = new Set(['--dry-run', '--apply', '--allow-hosted-db']);
  const unknown = args.filter((arg) => !allowed.has(arg));
  if (
    unknown.length > 0 ||
    (args.includes('--dry-run') && args.includes('--apply'))
  ) {
    throw new Error(
      'Usage: backfill:user-trust:review-services [--dry-run | --apply] [--allow-hosted-db]',
    );
  }
  return {
    dryRun: !args.includes('--apply'),
    allowHostedDatabase: args.includes('--allow-hosted-db'),
  };
}

async function run() {
  const { dryRun, allowHostedDatabase } = parseArguments(process.argv.slice(2));
  const connectionStrings = new Map(
    DATABASES.map(([name, envKey, schema]) => [
      name,
      resolveDatabaseUrl(envKey, schema, allowHostedDatabase),
    ]),
  );
  const pools = Object.fromEntries(
    [...connectionStrings].map(([name, connectionString]) => [
      name,
      new pg.Pool({
        connectionString,
        max: 1,
        connectionTimeoutMillis: 5000,
      }),
    ]),
  );

  try {
    const summary = await backfillReviewServiceFields(pools, {
      dryRun,
      warn: console.warn,
    });
    console.log(JSON.stringify(summary));
    if (
      summary.missingOrders > 0 ||
      summary.ordersWithoutServiceId > 0 ||
      summary.missingCatalogNames > 0 ||
      summary.catalogLookupFailures > 0
    ) {
      console.warn(
        'Some reviews remain without complete service metadata; inspect the summary before applying or declaring backfill complete.',
      );
    }
  } finally {
    await Promise.all(Object.values(pools).map((pool) => pool.end()));
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run().catch((error) => {
    const code =
      typeof error?.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)
        ? ` (${error.code})`
        : '';
    console.error(
      `Review service metadata backfill failed${code}. Check database connectivity and schema configuration.`,
    );
    process.exitCode = 1;
  });
}
