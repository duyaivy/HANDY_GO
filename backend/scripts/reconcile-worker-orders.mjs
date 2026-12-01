import pg from 'pg';
import { pathToFileURL } from 'node:url';

const { Client } = pg;
const ORDER_BATCH_SIZE = 500;

function countsAsCompleted(order) {
  return order.status === 'completed' || order.completed_at !== null || order.first_completed_at !== null;
}

function resolveScriptDatabaseUrl(envKey, expectedSchema) {
  const raw = process.env[envKey]?.trim();
  if (!raw) {
    throw new Error(`${envKey} is required; shared DATABASE_URL fallback is prohibited`);
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid PostgreSQL URL in ${envKey}`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.replaceAll('/', '')) {
    throw new Error(`Invalid PostgreSQL URL in ${envKey}`);
  }
  const configuredSchema = url.searchParams.get('schema')?.trim();
  if (configuredSchema && configuredSchema !== expectedSchema) {
    throw new Error(`Invalid database schema in ${envKey}; expected ${expectedSchema}`);
  }
  url.searchParams.set('schema', expectedSchema);
  return url.toString();
}

/**
 * Bootstraps and reconciles `user_trust_service.worker_order_contributions` and
 * `user_trust_service.worker_profiles` counters from independent `order_service.orders`
 * and `user_trust_service` database connections without cross-database SQL JOINs or
 * cross-database transactions.
 */
export async function reconcileWorkerOrders(
  { userTrust, orders },
  { dryRun = false } = {},
) {
  if (!userTrust || !orders) {
    throw new Error('Both userTrust and orders database clients are required');
  }

  const profilesRes = await userTrust.query(`
    SELECT id, user_id, completed_order_count, order_count_total
    FROM user_trust_service.worker_profiles
    ORDER BY created_at ASC;
  `);

  const knownProfileKeys = new Set();
  for (const profile of profilesRes.rows) {
    knownProfileKeys.add(profile.user_id);
    knownProfileKeys.add(profile.id);
  }

  // Scan source orders by UUID so PostgreSQL timestamp precision cannot affect pagination.
  const ordersByWorker = new Map();
  const skippedOrders = [];
  let lastId = null;

  for (;;) {
    const ordersRes = await orders.query(
      `
      SELECT id AS order_id, worker_user_id, status, completed_at, first_completed_at
      FROM order_service.orders
      WHERE worker_user_id IS NOT NULL
        AND ($1::uuid IS NULL OR id > $1)
      ORDER BY id
      LIMIT $2;
      `,
      [lastId, ORDER_BATCH_SIZE],
    );

    if (ordersRes.rows.length === 0) break;

    for (const order of ordersRes.rows) {
      if (!knownProfileKeys.has(order.worker_user_id)) {
        skippedOrders.push({
          orderId: order.order_id,
          workerUserId: order.worker_user_id,
          reason: 'MISSING_WORKER_PROFILE',
        });
        continue;
      }
      const list = ordersByWorker.get(order.worker_user_id) ?? [];
      list.push(order);
      ordersByWorker.set(order.worker_user_id, list);
    }

    lastId = ordersRes.rows.at(-1).order_id;
    if (ordersRes.rows.length < ORDER_BATCH_SIZE) break;
  }

  let syncedOrders = 0;
  let updatedWorkers = 0;
  const summary = [];
  const failedWorkers = [];

  for (const profileRow of profilesRes.rows) {
    const workerOrders = [
      ...(ordersByWorker.get(profileRow.user_id) ?? []),
      ...(profileRow.id !== profileRow.user_id
        ? ordersByWorker.get(profileRow.id) ?? []
        : []),
    ];

    if (dryRun) {
      syncedOrders += workerOrders.length;
      const existingCompleted = Number(profileRow.completed_order_count ?? 0);
      const existingTotal = Number(profileRow.order_count_total ?? 0);
      const { rows } = await userTrust.query(
        `SELECT order_id, worker_user_id, has_contributed_total, has_contributed_completed
         FROM user_trust_service.worker_order_contributions
         WHERE worker_user_id = $1 OR order_id = ANY($2::uuid[])`,
        [profileRow.user_id, workerOrders.map((order) => order.order_id)],
      );
      const projections = new Map(rows.map((row) => [row.order_id, row]));
      for (const order of workerOrders) {
        const existing = projections.get(order.order_id);
        if (existing && existing.worker_user_id !== profileRow.user_id) continue;
        projections.set(order.order_id, {
          worker_user_id: profileRow.user_id,
          has_contributed_total: true,
          has_contributed_completed: existing?.has_contributed_completed || countsAsCompleted(order),
        });
      }
      const contributions = [...projections.values()].filter((row) => row.worker_user_id === profileRow.user_id);
      const targetCompleted = contributions.filter((row) => row.has_contributed_completed).length;
      const targetTotal = Math.max(contributions.filter((row) => row.has_contributed_total).length, targetCompleted);
      if (existingCompleted !== targetCompleted || existingTotal !== targetTotal) {
        updatedWorkers++;
        summary.push({
          workerUserId: profileRow.user_id,
          prevCompleted: existingCompleted,
          prevTotal: existingTotal,
          targetCompleted,
          targetTotal,
        });
      }
      continue;
    }

    await userTrust.query('BEGIN');
    try {
      // Lock worker_profiles row first (same order as live consumers to prevent deadlocks)
      const lockedProfileRes = await userTrust.query(
        `
        SELECT id, user_id, completed_order_count, order_count_total
        FROM user_trust_service.worker_profiles
        WHERE id = $1
        FOR UPDATE;
        `,
        [profileRow.id],
      );

      if (lockedProfileRes.rows.length === 0) {
        await userTrust.query('ROLLBACK');
        failedWorkers.push({
          workerUserId: profileRow.user_id,
          profileId: profileRow.id,
          error: 'WORKER_PROFILE_DISAPPEARED',
        });
        continue;
      }

      const workerProfile = lockedProfileRes.rows[0];

      for (const order of workerOrders) {
        await userTrust.query(
          `
          INSERT INTO user_trust_service.worker_order_contributions (
            order_id, worker_user_id, has_contributed_total, has_contributed_completed, created_at, updated_at
          ) VALUES ($1, $2, true, $3, NOW(), NOW())
          ON CONFLICT (order_id) DO UPDATE SET
            has_contributed_total = true,
            has_contributed_completed = user_trust_service.worker_order_contributions.has_contributed_completed OR EXCLUDED.has_contributed_completed,
            updated_at = NOW()
          WHERE user_trust_service.worker_order_contributions.worker_user_id = EXCLUDED.worker_user_id;
          `,
          [order.order_id, workerProfile.user_id, countsAsCompleted(order)],
        );
      }

      // Recompute authoritative counters from the contribution projection
      const countsRes = await userTrust.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE has_contributed_total)::int AS total_count,
          COUNT(*) FILTER (WHERE has_contributed_completed)::int AS completed_count
        FROM user_trust_service.worker_order_contributions
        WHERE worker_user_id = $1;
        `,
        [workerProfile.user_id],
      );

      const totalCount = Number(countsRes.rows[0]?.total_count ?? 0);
      const completedCount = Number(countsRes.rows[0]?.completed_count ?? 0);
      const targetCompleted = completedCount;
      const targetTotal = Math.max(totalCount, completedCount);

      const prevCompleted = Number(workerProfile.completed_order_count ?? 0);
      const prevTotal = Number(workerProfile.order_count_total ?? 0);

      if (prevCompleted !== targetCompleted || prevTotal !== targetTotal) {
        await userTrust.query(
          `
          UPDATE user_trust_service.worker_profiles
          SET completed_order_count = $1,
              order_count_total = $2,
              updated_at = NOW()
          WHERE id = $3;
          `,
          [targetCompleted, targetTotal, workerProfile.id],
        );
        updatedWorkers++;
        summary.push({
          workerUserId: workerProfile.user_id,
          prevCompleted,
          prevTotal,
          targetCompleted,
          targetTotal,
        });
      }

      await userTrust.query('COMMIT');
      syncedOrders += workerOrders.length;
    } catch (err) {
      await userTrust.query('ROLLBACK');
      const message = typeof err?.code === 'string' ? err.code : 'WORKER_RECONCILIATION_FAILED';
      console.error(`Error reconciling worker ${profileRow.user_id}:`, message);
      failedWorkers.push({
        workerUserId: profileRow.user_id,
        profileId: profileRow.id,
        error: message,
      });
    }
  }

  const hasErrors = failedWorkers.length > 0 || skippedOrders.length > 0;

  return {
    mode: dryRun ? 'dry-run' : 'apply',
    workersChecked: profilesRes.rows.length,
    syncedOrders,
    updatedWorkers,
    summary,
    skippedOrders,
    failedWorkers,
    hasErrors,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  let userTrustUrl;
  let orderUrl;
  try {
    userTrustUrl = resolveScriptDatabaseUrl(
      'DATABASE_URL_USER_TRUST',
      'user_trust_service',
    );
    orderUrl = resolveScriptDatabaseUrl('DATABASE_URL_ORDER', 'order_service');
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  const userTrust = new Client({
    connectionString: userTrustUrl,
    connectionTimeoutMillis: 5000,
  });
  const orders = new Client({
    connectionString: orderUrl,
    connectionTimeoutMillis: 5000,
  });

  try {
    console.log('Connecting to User Trust and Order databases independently...');
    await userTrust.connect();
    await orders.connect();
    const result = await reconcileWorkerOrders(
      { userTrust, orders },
      { dryRun },
    );
    console.log(`--- Reconciliation Summary (${result.mode}) ---`);
    console.log(`Workers checked: ${result.workersChecked}`);
    console.log(`Orders synced into projection: ${result.syncedOrders}`);
    console.log(`Workers updated: ${result.updatedWorkers}`);
    for (const item of result.summary) {
      console.log(
        `  Worker ${item.workerUserId}: completed ${item.prevCompleted}->${item.targetCompleted}, total ${item.prevTotal}->${item.targetTotal}`,
      );
    }

    if (result.skippedOrders.length > 0) {
      console.error(
        `Skipped orders (${result.skippedOrders.length}) due to missing worker profile:`,
      );
      for (const skipped of result.skippedOrders) {
        console.error(
          `  Order ${skipped.orderId} (worker ${skipped.workerUserId}): ${skipped.reason}`,
        );
      }
    }

    if (result.failedWorkers.length > 0) {
      console.error(`Failed workers (${result.failedWorkers.length}):`);
      for (const failed of result.failedWorkers) {
        console.error(
          `  Worker ${failed.workerUserId} (${failed.profileId}): ${failed.error}`,
        );
      }
    }

    if (result.hasErrors) {
      console.error(
        'Reconciliation finished with errors/skipped orders. Resolve issues and re-run.',
      );
      process.exitCode = 1;
      return;
    }

    console.log('Projection-based reconciliation completed successfully.');
  } catch (err) {
    const code = typeof err?.code === 'string' ? ` (${err.code})` : '';
    console.error(`Reconciliation error${code}: check database connectivity and schema state`);
    process.exitCode = 1;
  } finally {
    await Promise.all([userTrust.end(), orders.end()]);
  }
}

const isCli =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  main();
}
