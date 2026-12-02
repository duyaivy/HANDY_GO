import {
  PRICE_BATCH_SIZE,
  pricingPool,
  reportScriptError,
  validPriceRange,
} from './lib/pricing-db.mjs';

export async function reportRequestMinimumPrices(
  { orders, catalog, bidding },
  log = console.log,
) {
  const summary = {
    mode: 'dry-run',
    inspected: 0,
    existingSnapshots: 0,
    historicallyVerified: 0,
    manualReview: 0,
    historicalRecords: 0,
    missingServices: 0,
    missingPrices: 0,
    invalidPrices: 0,
    bidsBelowCurrentFloor: 0,
    proposalsBelowCurrentFloor: 0,
  };
  let cursor = null;
  for (;;) {
    const { rows } = await orders.query(
      `
      SELECT id, service_id, status, minimum_bid_price_snapshot,
        (status IN ('open_for_bidding', 'bidding_closed')
          AND (selection_expires_at IS NULL OR selection_expires_at > now())) AS active
      FROM order_service.service_requests
      WHERE published_at IS NOT NULL AND ($1::uuid IS NULL OR id > $1)
      ORDER BY id LIMIT $2
    `,
      [cursor, PRICE_BATCH_SIZE],
    );
    if (!rows.length) break;
    cursor = rows.at(-1).id;
    summary.inspected += rows.length;
    const legacy = rows.filter(
      (row) => row.minimum_bid_price_snapshot === null,
    );
    summary.existingSnapshots += rows.length - legacy.length;
    if (!legacy.length) continue;

    const serviceIds = [
      ...new Set(legacy.map((row) => row.service_id).filter(Boolean)),
    ];
    const { rows: services } = await catalog.query(
      `
      SELECT id, base_price_min, base_price_max FROM catalog_service.services WHERE id = ANY($1::uuid[])
    `,
      [serviceIds],
    );
    const byService = new Map(services.map((row) => [row.id, row]));
    const comparisons = [];
    const reports = new Map();
    for (const request of legacy) {
      const service = byService.get(request.service_id);
      const min = Number(service?.base_price_min);
      const max = Number(service?.base_price_max);
      const report = {
        requestId: request.id,
        serviceId: request.service_id,
        status: request.status,
        action: request.active ? 'manual_review' : 'historical_record',
        historicallyVerified: false,
      };
      if (request.active) summary.manualReview++;
      else summary.historicalRecords++;
      if (!service) {
        report.issue = 'missing_service';
        summary.missingServices++;
      } else if (
        service.base_price_min === null ||
        service.base_price_max === null
      ) {
        report.issue = 'missing_price';
        summary.missingPrices++;
      } else if (!validPriceRange(min, max)) {
        report.issue = 'invalid_price_range';
        summary.invalidPrices++;
      } else {
        report.currentCatalogMinimum = min;
        report.bidsBelowCurrentFloor = 0;
        report.proposalsBelowCurrentFloor = 0;
        comparisons.push([request.id, min]);
      }
      reports.set(request.id, report);
    }

    if (comparisons.length) {
      const params = [
        comparisons.map(([id]) => id),
        comparisons.map(([, min]) => min),
      ];
      const [bids, proposals] = await Promise.all([
        bidding.query(
          `
          SELECT b.service_request_id AS id, count(*)::int AS count FROM bidding_service.bids b
          JOIN unnest($1::uuid[], $2::numeric[]) AS price(id, minimum) ON b.service_request_id = price.id
          WHERE b.amount < price.minimum GROUP BY b.service_request_id
        `,
          params,
        ),
        orders.query(
          `
          SELECT p.service_request_id AS id, count(*)::int AS count FROM order_service.booking_proposals p
          JOIN unnest($1::uuid[], $2::numeric[]) AS price(id, minimum) ON p.service_request_id = price.id
          WHERE p.agreed_price < price.minimum GROUP BY p.service_request_id
        `,
          params,
        ),
      ]);
      for (const { id, count } of bids.rows) {
        reports.get(id).bidsBelowCurrentFloor = count;
        summary.bidsBelowCurrentFloor += count;
      }
      for (const { id, count } of proposals.rows) {
        reports.get(id).proposalsBelowCurrentFloor = count;
        summary.proposalsBelowCurrentFloor += count;
      }
    }
    for (const report of reports.values()) log(JSON.stringify(report));
  }
  log(JSON.stringify(summary));
  return summary;
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && args[0] !== '--dry-run')) {
    console.error(
      'Usage: backfill:order:minimum-prices [--dry-run]. Historical prices cannot be verified by this tool.',
    );
    process.exitCode = 1;
    return;
  }
  const orders = pricingPool('order');
  const catalog = pricingPool('catalog');
  const bidding = pricingPool('bidding');
  try {
    await reportRequestMinimumPrices({ orders, catalog, bidding });
  } finally {
    await Promise.all([orders.end(), catalog.end(), bidding.end()]);
  }
}

if (import.meta.main)
  run().catch((error) => reportScriptError('Request pricing review', error));
