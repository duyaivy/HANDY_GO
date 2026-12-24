import { randomUUID } from 'node:crypto';
import { type INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@app/config';
import { PrismaClient as CatalogDb } from '@prisma/catalog-client';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/order-client';
import { expect, it, vi } from 'vitest';
import { BookingProposalsService } from '../src/booking-proposals/booking-proposals.service.js';
import type { ProposalSourceVerifierService } from '../src/booking-proposals/services/proposal-source-verifier.service.js';
import { OrderOutboxRepository } from '../src/common/outbox/order-outbox.repository.js';
import { OrdersService } from '../src/orders/orders.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { ServiceRequestsService } from '../src/service-requests/service-requests.service.js';
import { CatalogPricingClient } from '../src/service-requests/services/catalog-pricing.client.js';
import { ServicesService as CatalogServices } from '../../catalog-service/src/services/services.service.js';
import { DashboardServicesController } from '../../catalog-service/src/services/dashboard-services.controller.js';
import { InternalServiceGuard } from '../../catalog-service/src/services/internal-service.guard.js';

const connectionString = process.env.PRICING_TEST_DATABASE_URL?.trim();
const required = process.env.PRICING_TEST_REQUIRED === '1';

if (required && !connectionString) {
  throw new Error(
    'PRICING_TEST_DATABASE_URL is required when PRICING_TEST_REQUIRED=1',
  );
}

const runPricingTest = required ? it : it.skipIf(!connectionString);

runPricingTest(
  'serializes concurrent publication and acceptance around the persisted floor',
  async () => {
    const url = new URL(connectionString!);
    expect(['postgres:', 'postgresql:']).toContain(url.protocol);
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
    const legacyRequestId = randomUUID();
    const requestIds = [requestId, legacyRequestId];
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

      vi.mocked(catalog.getMinimumPrice).mockResolvedValue(220000);
      await expect(requests.publish(requestId, customer)).rejects.toMatchObject({
        status: 400,
      });
      expect(
        (
          await prisma.serviceRequest.findUniqueOrThrow({
            where: { id: requestId },
          })
        ).minimumBidPriceSnapshot?.toString(),
      ).toBe('150000');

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

      await prisma.serviceRequest.create({
        data: {
          id: legacyRequestId,
          requestCode: `PRICE-${legacyRequestId.slice(0, 12)}`,
          customerUserId: customer,
          serviceId: randomUUID(),
          status: 'bidding_closed',
          selectionExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      const historical = await prisma.bookingProposal.create({
        data: {
          ...terms,
          serviceRequestId: legacyRequestId,
          agreedPrice: 999,
          customerUserId: customer,
          status: 'proposed',
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const outboxCount = await prisma.outboxEvent.count();
      vi.mocked(verifier.verifyProposalSource).mockRejectedValueOnce(new ServiceUnavailableException());
      await expect(orders.acceptProposal(historical.id, worker)).rejects.toMatchObject({ status: 503 });

      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.mocked(verifier.verifyProposalSource).mockImplementationOnce(async () => {
          vi.setSystemTime(historical.expiresAt);
        });
        await expect(orders.acceptProposal(historical.id, worker)).rejects.toMatchObject({
          response: { code: 'DEADLINE_EXPIRED' },
        });
      } finally {
        vi.useRealTimers();
      }

      expect(await prisma.order.count({ where: { serviceRequestId: legacyRequestId } })).toBe(0);
      expect(await prisma.bookingProposal.findUnique({ where: { id: historical.id } })).toMatchObject({ status: 'proposed' });
      expect(await prisma.serviceRequest.findUnique({ where: { id: legacyRequestId } })).toMatchObject({ status: 'bidding_closed' });
      expect(await prisma.outboxEvent.count()).toBe(outboxCount);

      await expect(orders.acceptProposal(historical.id, worker)).resolves.toMatchObject({ agreedPrice: '999' });
      const legacyOrder = await prisma.order.findUniqueOrThrow({ where: { serviceRequestId: legacyRequestId } });
      expect(legacyOrder.agreedPrice.toString()).toBe('999');
      const legacyEvents = await prisma.outboxEvent.findMany({
        where: { aggregateId: legacyOrder.id, eventType: 'order.created' },
      });
      expect(legacyEvents).toHaveLength(1);
      expect(legacyEvents[0]?.payload).toMatchObject({ agreedPrice: '999' });
    } finally {
      try {
        const orders = await prisma.order.findMany({
          where: { serviceRequestId: { in: requestIds } },
          select: { id: true },
        });
        const proposals = await prisma.bookingProposal.findMany({
          where: { serviceRequestId: { in: requestIds } },
          select: { id: true },
        });
        await prisma.outboxEvent.deleteMany({
          where: {
            aggregateId: {
              in: [
                ...requestIds,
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
          where: { serviceRequestId: { in: requestIds } },
        });
        await prisma.bookingProposal.deleteMany({
          where: { serviceRequestId: { in: requestIds } },
        });
        await prisma.serviceRequest.deleteMany({ where: { id: { in: requestIds } } });
      } finally {
        await prisma.$disconnect();
      }
    }
  },
);


// The explicit pricing integration CI step supplies both owner DB URLs. The ordinary unit
// step only supplies the Order DB and therefore does not execute this cross-owner case.
const catalogConnectionString = process.env.PRICING_TEST_CATALOG_URL?.trim();
it.skipIf(!connectionString || !catalogConnectionString)(
  'HG-111 TC07/19: real Catalog HTTP and separate PostgreSQL snapshot rejects newly raised floor then freezes accepted fee',
  async () => {
    for (const value of [connectionString!, catalogConnectionString!]) {
      const url = new URL(value);
      expect(url.hostname).toBe('127.0.0.1');
      expect(url.pathname).toMatch(/_test$/);
    }
    expect(new URL(connectionString!).pathname).not.toBe(new URL(catalogConnectionString!).pathname);
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: connectionString! }, { schema: 'order_service' }) }) as PrismaService;
    const catalogDb = new CatalogDb({ adapter: new PrismaPg({ connectionString: catalogConnectionString! }, { schema: 'catalog_service' }) });
    // External Redis/publisher and Bidding source-verification are intentionally mocked.
    // Catalog's DB write/read and actual HTTP controller + guard, Order locking and snapshots are real.
    const catalogService = new CatalogServices(catalogDb as never,
      { triggerPublish: vi.fn().mockResolvedValue(undefined) } as never,
      { delByPattern: vi.fn().mockResolvedValue(undefined) } as never);
    const customer = randomUUID(), worker = randomUUID(), categoryId = randomUUID(), serviceId = randomUUID(), requestId = randomUUID();
    const secret = 'hg111-local-pricing-test-secret';
    let catalogApp: INestApplication | undefined;
    try {
      await catalogDb.category.create({ data: { id: categoryId, name: 'HG111 integration ' + categoryId } });
      await catalogDb.service.create({ data: { id: serviceId, categoryId, name: 'Inspection fixture', basePriceMin: 30000, basePriceMax: 500000, inspectionFee: 50000 } });
      const module = await Test.createTestingModule({
        controllers: [DashboardServicesController],
        providers: [InternalServiceGuard,
          { provide: CatalogServices, useValue: catalogService },
          { provide: ConfigService, useValue: { internalServiceSecret: secret } },
        ],
      }).compile();
      catalogApp = module.createNestApplication();
      catalogApp.setGlobalPrefix('api/v1');
      await catalogApp.listen(0, '127.0.0.1');
      const origin = await catalogApp.getUrl();
      const config = { internalServiceSecret: secret, get: (key: string) => key === 'ORDER_INSPECTION_ENABLED' ? 'true' : key === 'CATALOG_SERVICE_URL' ? origin : undefined } as never;
      const catalog = new CatalogPricingClient(config);
      const outbox = new OrderOutboxRepository(prisma);
      const verifier = { verifyProposalSource: vi.fn().mockResolvedValue(undefined) } as unknown as ProposalSourceVerifierService;
      const requests = new ServiceRequestsService(prisma, outbox, undefined, catalog, config);
      const proposals = new BookingProposalsService(prisma, verifier, outbox, catalog);
      const orders = new OrdersService(prisma, outbox, undefined, verifier, catalog);
      expect((await fetch(`${origin}/api/v1/internal/services/${serviceId}/pricing`)).status).toBe(403);
      await prisma.serviceRequest.create({ data: { id: requestId, requestCode: 'HG111-' + requestId.slice(0, 12),
        customerUserId: customer, serviceId, description: 'Inspection fee change', addressText: 'Test address',
        latitude: 16, longitude: 108, scheduledAt: new Date(Date.now() + 3600000),
        aiRefPriceMin: 50000, aiRefPriceMax: 300000 } });
      await requests.publish(requestId, customer);
      expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({ inspectionPolicyVersion: 'inspection-v1' });
      const terms = { serviceRequestId: requestId, workerUserId: worker, selectionSource: 'bid' as const,
        sourceBidId: randomUUID(), agreedScope: 'Test scope', agreedPrice: 60000 };
      await expect(proposals.create(customer, { ...terms, agreedPrice: 49999 })).rejects.toMatchObject({ response: { code: 'PROPOSAL_PRICE_BELOW_MINIMUM' } });
      const proposal = await proposals.create(customer, terms);
      await catalogService.update(serviceId, { inspectionFee: 70000 });
      expect(await catalog.getServicePricing(serviceId)).toMatchObject({ inspectionFee: 70000 });
      await expect(orders.acceptProposal(proposal.id, worker)).rejects.toMatchObject({ response: { code: 'PROPOSAL_PRICE_BELOW_MINIMUM' } });
      expect(await prisma.order.count({ where: { serviceRequestId: requestId } })).toBe(0);
      await catalogService.update(serviceId, { inspectionFee: 50000 });
      const order = await orders.acceptProposal(proposal.id, worker);
      expect(order.inspectionFeeSnapshot).toBe('50000');
      await catalogService.update(serviceId, { inspectionFee: 70000 });
      expect(await catalog.getServicePricing(serviceId)).toMatchObject({ inspectionFee: 70000 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).inspectionFeeSnapshot?.toString()).toBe('50000');
      const created = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: order.id, eventType: 'order.created' } });
      expect(created.payload).toMatchObject({ agreedPrice: '60000', inspectionFeeSnapshot: '50000', inspectionPolicyVersion: 'inspection-v1' });
      await expect(orders.acknowledgeInspection(order.id, customer, { inspectionFeeSnapshot: '70000', policyVersion: 'inspection-v1' })).rejects.toMatchObject({ response: { code: 'INSPECTION_TERMS_CHANGED' } });
      expect(await orders.acknowledgeInspection(order.id, customer, { inspectionFeeSnapshot: '50000', policyVersion: 'inspection-v1' })).toMatchObject({ inspectionFeeSnapshot: '50000' });
    } finally {
      try {
        const orderRows = await prisma.order.findMany({ where: { serviceRequestId: requestId }, select: { id: true } });
        const proposalRows = await prisma.bookingProposal.findMany({ where: { serviceRequestId: requestId }, select: { id: true } });
        await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: [requestId, ...orderRows.map(row => row.id), ...proposalRows.map(row => row.id)] } } });
        await prisma.orderStatusHistory.deleteMany({ where: { orderId: { in: orderRows.map(row => row.id) } } });
        await prisma.order.deleteMany({ where: { serviceRequestId: requestId } });
        await prisma.bookingProposal.deleteMany({ where: { serviceRequestId: requestId } });
        await prisma.serviceRequest.deleteMany({ where: { id: requestId } });
        await catalogDb.outboxEvent.deleteMany({ where: { payload: { path: ['id'], equals: serviceId } } });
        await catalogDb.service.deleteMany({ where: { id: serviceId } });
        await catalogDb.category.deleteMany({ where: { id: categoryId } });
      } finally {
        await catalogApp?.close();
        await Promise.all([prisma.$disconnect(), catalogDb.$disconnect()]);
      }
    }
  },
  30000,
);
