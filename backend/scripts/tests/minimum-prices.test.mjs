import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { seedCatalogBasePrices } from '../seed-catalog-base-prices.mjs';
import { reportRequestMinimumPrices } from '../backfill-service-request-minimum-prices.mjs';

const connectionString = process.env.PRICING_TEST_DATABASE_URL?.trim();
const catalogUrl = process.env.PRICING_TEST_CATALOG_URL?.trim();
const biddingUrl = process.env.PRICING_TEST_BIDDING_URL?.trim();
const configured = connectionString && catalogUrl && biddingUrl;
const required = process.env.PRICING_TEST_REQUIRED === '1';

if (required && !configured) {
  throw new Error(
    'Order, Catalog and Bidding pricing test URLs are required when PRICING_TEST_REQUIRED=1',
  );
}

test(
  'seed and legacy review preserve configured prices and transaction history',
  { skip: !required && !configured },
  async () => {
    const urls = [connectionString, catalogUrl, biddingUrl].map((raw) => new URL(raw));
    assert.equal(new Set(urls.map((url) => url.pathname)).size, 3);
    for (const url of urls) {
      assert.equal(url.hostname, '127.0.0.1');
      assert.match(url.pathname, /_test$/);
    }
    const [orders, catalog, bidding] = urls.map((url) => new pg.Client({ connectionString: url.href }));
    const sources = { orders, catalog, bidding };
    const clients = Object.values(sources);
    try {
      await Promise.all(clients.map(async (client) => {
        await client.connect();
        await client.query('BEGIN');
      }));
      const [
        category,
        partial,
        invalid,
        missing,
        customer,
        worker,
        historical,
        active,
        snapshotted,
        missingServiceRequest,
        missingPriceRequest,
        invalidPriceRequest,
        proposal,
        order,
        round,
        bid,
      ] = Array.from({ length: 16 }, () => randomUUID());
      await catalog.query(
        'INSERT INTO catalog_service.categories (id, name, updated_at) VALUES ($1, $2, now())',
        [category, 'Pricing tests'],
      );
      await catalog.query(
        `
      INSERT INTO catalog_service.services (id, category_id, name, base_price_min, base_price_max, updated_at)
      VALUES ($1, $4, 'Sửa máy lạnh', 170000, NULL, now()),
        ($2, $4, 'Invalid configured range', -1, 200000, now()),
        ($3, $4, 'Missing range', NULL, NULL, now())
    `,
        [partial, invalid, missing, category],
      );
      const dry = await seedCatalogBasePrices(catalog, { log: () => {} });
      assert.equal(dry.updated, 0);
      assert.equal(dry.wouldUpdate, 2);
      assert.equal(dry.invalid, 1);
      assert.deepEqual(
        (
          await catalog.query(
            'SELECT base_price_max FROM catalog_service.services WHERE id = $1',
            [partial],
          )
        ).rows,
        [{ base_price_max: null }],
      );
      const apply = await seedCatalogBasePrices(catalog, {
        apply: true,
        log: () => {},
      });
      assert.equal(apply.updated, 2);
      assert.equal(
        (await seedCatalogBasePrices(catalog, { apply: true, log: () => {} }))
          .updated,
        0,
      );
      assert.deepEqual(
        (
          await catalog.query(
            'SELECT base_price_min, base_price_max FROM catalog_service.services WHERE id = $1',
            [partial],
          )
        ).rows,
        [{ base_price_min: '170000.00', base_price_max: '450000.00' }],
      );
      assert.equal(
        (
          await catalog.query(
            'SELECT base_price_min FROM catalog_service.services WHERE id = $1',
            [invalid],
          )
        ).rows[0].base_price_min,
        '-1.00',
      );
      await catalog.query(
        'UPDATE catalog_service.services SET base_price_min = NULL WHERE id = $1',
        [missing],
      );

      await orders.query(
        `
      INSERT INTO order_service.service_requests
        (id, request_code, customer_user_id, service_id, status, published_at, updated_at, minimum_bid_price_snapshot)
      VALUES ($1, 'PRICE-TEST-1', $7, $8, 'converted_to_order', now(), now(), NULL),
        ($2, 'PRICE-TEST-2', $7, $8, 'open_for_bidding', now(), now(), NULL),
        ($3, 'PRICE-TEST-3', $7, $8, 'open_for_bidding', now(), now(), 150000),
        ($4, 'PRICE-TEST-4', $7, NULL, 'open_for_bidding', now(), now(), NULL),
        ($5, 'PRICE-TEST-5', $7, $9, 'bidding_closed', now(), now(), NULL),
        ($6, 'PRICE-TEST-6', $7, $10, 'bidding_closed', now(), now(), NULL)
    `,
        [
          historical,
          active,
          snapshotted,
          missingServiceRequest,
          missingPriceRequest,
          invalidPriceRequest,
          customer,
          partial,
          missing,
          invalid,
        ],
      );
      await orders.query(
        `
      INSERT INTO order_service.booking_proposals
        (id, service_request_id, customer_user_id, worker_user_id, selection_source, agreed_price, agreed_scope, status, expires_at, updated_at)
      VALUES ($1, $2, $3, $4, 'bid', 90000, 'Test scope', 'finalized', now(), now())
    `,
        [proposal, historical, customer, worker],
      );
      await orders.query(
        `
      INSERT INTO order_service.orders
        (id, order_code, service_request_id, booking_proposal_id, customer_user_id, worker_user_id, service_id,
          selection_source, agreed_price, agreed_scope, address_text, latitude, longitude, status, updated_at)
      VALUES ($1, 'PRICE-TEST-ORDER', $2, $3, $4, $5, $6, 'bid', 90000, 'Test scope', 'Test address', 0, 0, 'confirmed', now())
    `,
        [order, historical, proposal, customer, worker, partial],
      );
      await bidding.query(
        `
      INSERT INTO bidding_service.bidding_rounds (id, service_request_id, closes_at, updated_at)
      VALUES ($1, $2, now(), now())
    `,
        [round, active],
      );
      await bidding.query(
        `
      INSERT INTO bidding_service.bids (id, bidding_round_id, service_request_id, worker_id, amount, updated_at)
      VALUES ($1, $2, $3, $4, 100000, now())
    `,
        [bid, round, active, worker],
      );

      const reports = [];
      const summary = await reportRequestMinimumPrices(sources, (line) =>
        reports.push(JSON.parse(line)),
      );
      assert.equal(summary.existingSnapshots, 1);
      assert.equal(summary.historicallyVerified, 0);
      assert.equal(summary.historicalRecords, 1);
      assert.equal(summary.manualReview, 4);
      assert.equal(summary.missingServices, 1);
      assert.equal(summary.missingPrices, 1);
      assert.equal(summary.invalidPrices, 1);
      assert.equal(summary.bidsBelowCurrentFloor, 1);
      assert.equal(summary.proposalsBelowCurrentFloor, 1);
      assert.equal(
        reports.find((row) => row.requestId === active).currentCatalogMinimum,
        170000,
      );
      assert.deepEqual(
        await reportRequestMinimumPrices(sources, () => {}),
        summary,
      );
      assert.deepEqual(
        (
          await orders.query(
            'SELECT id, minimum_bid_price_snapshot FROM order_service.service_requests WHERE id = ANY($1::uuid[])',
            [[historical, active, snapshotted]],
          )
        ).rows.sort((a, b) => a.id.localeCompare(b.id)),
        [
          { id: historical, minimum_bid_price_snapshot: null },
          { id: active, minimum_bid_price_snapshot: null },
          { id: snapshotted, minimum_bid_price_snapshot: '150000.00' },
        ].sort((a, b) => a.id.localeCompare(b.id)),
      );
      assert.equal(
        (
          await orders.query(
            'SELECT agreed_price FROM order_service.orders WHERE id = $1',
            [order],
          )
        ).rows[0].agreed_price,
        '90000.00',
      );
      await assert.rejects(
        orders.query(
          'UPDATE order_service.service_requests SET minimum_bid_price_snapshot = 0 WHERE id = $1',
          [active],
        ),
        { code: '23514' },
      );
    } finally {
      await Promise.all(clients.map((client) => client.end()));
    }
  },
);
