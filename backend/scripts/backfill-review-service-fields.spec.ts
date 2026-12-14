import { describe, expect, it, vi } from 'vitest';
import { backfillReviewServiceFields } from './backfill-review-service-fields.mjs';

const serviceId = '11111111-1111-4111-8111-111111111111';
const reviewIds = {
  mapped: '00000000-0000-4000-8000-000000000001',
  snapshot: '00000000-0000-4000-8000-000000000002',
  missingOrder: '00000000-0000-4000-8000-000000000003',
};

function createClients() {
  const state = {
    reviews: [
      {
        id: reviewIds.mapped,
        order_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        service_id: null,
        service_name: null,
      },
      {
        id: reviewIds.snapshot,
        order_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        service_id: null,
        service_name: 'Tên đã lưu trước đó',
      },
      {
        id: reviewIds.missingOrder,
        order_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        service_id: null,
        service_name: null,
      },
    ],
    orders: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        service_id: serviceId,
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        service_id: serviceId,
      },
    ],
  };

  const userTrust = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(normalized)) {
        return { rows: [] };
      }
      if (normalized.includes('FROM user_trust_service.worker_reviews')) {
        const [cursor, limit] = params as [string | null, number];
        const rows = state.reviews
          .filter(
            (review) =>
              review.service_id === null && (!cursor || review.id > cursor),
          )
          .sort((left, right) => left.id.localeCompare(right.id))
          .slice(0, limit)
          .map(({ id, order_id, service_name }) => ({
            id,
            order_id,
            service_name,
          }));
        return { rows };
      }
      if (normalized.startsWith('UPDATE user_trust_service.worker_reviews')) {
        const [ids, serviceIds, names] = params as [
          string[],
          string[],
          Array<string | null>,
        ];
        let updated = 0;
        for (let index = 0; index < ids.length; index += 1) {
          const review = state.reviews.find((item) => item.id === ids[index]);
          if (review?.service_id === null) {
            review.service_id = serviceIds[index];
            review.service_name = review.service_name || names[index];
            updated += 1;
          }
        }
        return { rowCount: updated };
      }
      throw new Error(`Unexpected User Trust query: ${normalized}`);
    }),
  };

  const orders = {
    query: vi.fn(async (_sql: string, [ids]: [string[]]) => ({
      rows: state.orders.filter((order) => ids.includes(order.id)),
    })),
  };
  const catalog = {
    query: vi.fn(async (_sql: string, [ids]: [string[]]) => ({
      rows: ids.includes(serviceId)
        ? [{ id: serviceId, name: 'Sửa chữa điện' }]
        : [],
    })),
  };

  return { state, userTrust, orders, catalog };
}

describe('backfillReviewServiceFields', () => {
  it('reports matches without writing during dry-run and preserves existing names', async () => {
    const clients = createClients();

    const result = await backfillReviewServiceFields(clients, { dryRun: true });

    expect(result).toMatchObject({
      mode: 'dry-run',
      inspected: 3,
      readyToBackfill: 2,
      updated: 0,
      missingOrders: 1,
    });
    expect(
      clients.state.reviews.every((review) => review.service_id === null),
    ).toBe(true);
    expect(clients.userTrust.query).not.toHaveBeenCalledWith(
      expect.stringContaining('UPDATE user_trust_service.worker_reviews'),
      expect.anything(),
    );
  });

  it('backfills service IDs and catalog names idempotently without overwriting existing names', async () => {
    const clients = createClients();

    const result = await backfillReviewServiceFields(clients, {
      dryRun: false,
    });

    expect(result).toMatchObject({
      mode: 'apply',
      readyToBackfill: 2,
      updated: 2,
      missingOrders: 1,
    });
    expect(clients.state.reviews).toEqual([
      expect.objectContaining({
        id: reviewIds.mapped,
        service_id: serviceId,
        service_name: 'Sửa chữa điện',
      }),
      expect.objectContaining({
        id: reviewIds.snapshot,
        service_id: serviceId,
        service_name: 'Tên đã lưu trước đó',
      }),
      expect.objectContaining({
        id: reviewIds.missingOrder,
        service_id: null,
      }),
    ]);
  });

  it('still resolves service IDs when Catalog lookup is unavailable', async () => {
    const clients = createClients();
    clients.catalog.query.mockRejectedValue(new Error('Catalog unavailable'));
    const warn = vi.fn();

    const result = await backfillReviewServiceFields(clients, {
      dryRun: false,
      warn,
    });

    expect(result).toMatchObject({
      readyToBackfill: 2,
      updated: 2,
      missingCatalogNames: 1,
      catalogLookupFailures: 1,
    });
    expect(clients.state.reviews[0]).toMatchObject({
      service_id: serviceId,
      service_name: null,
    });
    expect(warn).toHaveBeenCalledOnce();
  });
});
