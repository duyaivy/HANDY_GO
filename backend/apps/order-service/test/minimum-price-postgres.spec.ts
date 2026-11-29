import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/order-client';
import { expect, it, vi } from 'vitest';
import { BookingProposalsService } from '../src/booking-proposals/booking-proposals.service.js';
import type { ProposalSourceVerifierService } from '../src/booking-proposals/services/proposal-source-verifier.service.js';
import { OrderOutboxRepository } from '../src/common/outbox/order-outbox.repository.js';
import { OrdersService } from '../src/orders/orders.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { ServiceRequestsService } from '../src/service-requests/service-requests.service.js';
import type { CatalogPricingClient } from '../src/service-requests/services/catalog-pricing.client.js';

const connectionString = process.env.PRICING_TEST_DATABASE_URL;

it.skipIf(!connectionString)(
  'serializes concurrent publication and acceptance around the persisted floor',
  async () => {
    const url = new URL(connectionString!);
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.pathname).toMatch(/_test$/);
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString }, { schema: 'order_service' }),
    }) as PrismaService;
    const outbox = new OrderOutboxRepository(prisma);
    const catalog = {
      getMinimumPrice: vi.fn().mockResolvedValue(150000),
    } as unknown as CatalogPricingClient;
    const verifier = {
      verifyProposalSource: vi.fn(),
    } as unknown as ProposalSourceVerifierService;
    const requests = new ServiceRequestsService(
      prisma,
      outbox,
      undefined,
      catalog,
    );
    const proposals = new BookingProposalsService(prisma, verifier, outbox);
    const orders = new OrdersService(prisma, outbox, undefined, verifier);
    const requestId = randomUUID();
    const customer = randomUUID();
    const worker = randomUUID();

    try {
      await prisma.serviceRequest.create({
        data: {
          id: requestId,
          requestCode: `PRICE-${requestId.slice(0, 12)}`,
          customerUserId: customer,
          serviceId: randomUUID(),
          description: 'Pricing concurrency check',
          addressText: 'Test address',
          latitude: 16,
          longitude: 108,
          scheduledAt: new Date(Date.now() + 3600000),
          aiRefPriceMin: 200000,
        },
      });

      const publications = await Promise.allSettled([
        requests.publish(requestId, customer),
        requests.publish(requestId, customer),
      ]);
      expect(
        publications.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const published = await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      expect(published.minimumBidPriceSnapshot?.toString()).toBe('150000');
      expect(published.aiRefPriceMin?.toString()).toBe('200000');
      expect(
        await prisma.outboxEvent.count({
          where: {
            aggregateId: requestId,
            eventType: 'service_request.published',
          },
        }),
      ).toBe(1);

      const terms = {
        serviceRequestId: requestId,
        workerUserId: worker,
        selectionSource: 'bid' as const,
        sourceBidId: randomUUID(),
        agreedScope: 'Test scope',
        agreedPrice: 150000,
      };
      await expect(
        proposals.create(customer, { ...terms, agreedPrice: 149999 }),
      ).rejects.toMatchObject({
        response: { code: 'PROPOSAL_PRICE_BELOW_MINIMUM' },
      });
      const proposal = await proposals.create(customer, terms);
      const accepted = await Promise.allSettled([
        orders.acceptProposal(proposal.id, worker),
        orders.acceptProposal(proposal.id, worker),
      ]);
      expect(
        accepted.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(verifier.verifyProposalSource).toHaveBeenLastCalledWith(
        expect.objectContaining({
          minimumPrice: 150000,
          sourceBidId: terms.sourceBidId,
        }),
      );
      const order = await prisma.order.findUniqueOrThrow({
        where: { serviceRequestId: requestId },
      });
      expect(order.agreedPrice.toString()).toBe('150000');
      const events = await prisma.outboxEvent.findMany({
        where: { aggregateId: order.id, eventType: 'order.created' },
      });
      expect(events).toHaveLength(1);
      expect(events[0]?.payload).toMatchObject({ agreedPrice: '150000' });
    } finally {
      try {
        const orders = await prisma.order.findMany({
          where: { serviceRequestId: requestId },
          select: { id: true },
        });
        const proposals = await prisma.bookingProposal.findMany({
          where: { serviceRequestId: requestId },
          select: { id: true },
        });
        await prisma.outboxEvent.deleteMany({
          where: {
            aggregateId: {
              in: [
                requestId,
                ...orders.map((row) => row.id),
                ...proposals.map((row) => row.id),
              ],
            },
          },
        });
        await prisma.orderStatusHistory.deleteMany({
          where: { orderId: { in: orders.map((row) => row.id) } },
        });
        await prisma.order.deleteMany({
          where: { serviceRequestId: requestId },
        });
        await prisma.bookingProposal.deleteMany({
          where: { serviceRequestId: requestId },
        });
        await prisma.serviceRequest.deleteMany({ where: { id: requestId } });
      } finally {
        await prisma.$disconnect();
      }
    }
  },
);
