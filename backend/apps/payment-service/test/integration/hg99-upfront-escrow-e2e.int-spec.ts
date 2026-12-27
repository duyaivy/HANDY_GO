import { isolatedPaymentTestDatabase } from './isolated-payment-test-database.js';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@app/config';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommissionRuleService } from '../../src/commission-rules/commission-rule.service.js';
import { AdminAuditService } from '../../src/common/audit/admin-audit.service.js';
import { OrderEligibilityClient } from '../../src/common/clients/order-eligibility.client.js';
import { WalletClient } from '../../src/common/clients/wallet.client.js';
import { PaymentPrismaService } from '../../src/common/database/payment-prisma.service.js';
import { PaymentInboxService } from '../../src/common/inbound/payment-inbox.service.js';
import { PaymentOutboxService } from '../../src/common/outbox/payment-outbox.service.js';
import { DisputeRefundService } from '../../src/order-events/dispute-refund.service.js';
import { InspectionResolutionService } from '../../src/order-events/inspection-resolution.service.js';
import { OrderEventsService } from '../../src/order-events/order-events.service.js';
import { PaymentOrdersService } from '../../src/payment-orders/payment-orders.service.js';
import { SettlementDisbursementService } from '../../src/payment-orders/settlement-disbursement.service.js';
import { PaymentInternalController } from '../../src/payment-query/payment-internal.controller.js';
import { PaymentQueryService } from '../../src/payment-query/payment-query.service.js';
import { RefundsService } from '../../src/refunds/refunds.service.js';
import { ConsumedEventRepository } from '../../../order-service/src/common/inbox/consumed-event.repository.js';
import { OrderOutboxRepository } from '../../../order-service/src/common/outbox/order-outbox.repository.js';
import { PaymentEventsConsumer } from '../../../order-service/src/consumers/payment-events.consumer.js';
import { InternalSecretGuard } from '../../../order-service/src/internal/guards/internal-secret.guard.js';
import { InternalOrderController } from '../../../order-service/src/internal/internal-order.controller.js';
import { InternalOrderService } from '../../../order-service/src/internal/internal-order.service.js';
import { CatalogPricingClient } from '../../../order-service/src/service-requests/services/catalog-pricing.client.js';
import { OrdersService } from '../../../order-service/src/orders/orders.service.js';
import { PaymentRefundClient } from '../../../order-service/src/orders/payment-refund.client.js';
import { PrismaService as OrderPrismaService } from '../../../order-service/src/prisma/prisma.service.js';
import { BigIntSerializerInterceptor } from '../../../wallet-service/src/common/interceptors/bigint-serializer.interceptor.js';
import { PaymentDebitController } from '../../../wallet-service/src/payment-debit/payment-debit.controller.js';
import { PaymentDebitService } from '../../../wallet-service/src/payment-debit/payment-debit.service.js';
import { RefundAdjustmentController } from '../../../wallet-service/src/refund-adjustment/refund-adjustment.controller.js';
import { RefundAdjustmentService } from '../../../wallet-service/src/refund-adjustment/refund-adjustment.service.js';
import { WalletLedgerService } from '../../../wallet-service/src/wallet-ledger/wallet-ledger.service.js';
import { WalletPrismaService } from '../../../wallet-service/src/wallet-ledger/wallet-prisma.service.js';
import { WalletProvisioningService } from '../../../wallet-service/src/wallet-provisioning/wallet-provisioning.service.js';

const SECRET = 'hg99-docker-postgres-e2e-internal-secret';
const HOLD_MS = 1000;

describe('HG-99 PostgreSQL + Cross-Service Escrow E2E & SQL Verification', () => {
  const apps: INestApplication[] = [];
  const savedEnv = new Map<string, string | undefined>();
  const createdOrderIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const ruleId = randomUUID();
  const adminId = randomUUID();

  let paymentPg: Client;
  let walletPg: Client;
  let orderPg: Client;
  let paymentDb: PaymentPrismaService;
  let walletDb: WalletPrismaService;
  let orderDb: OrderPrismaService;

  let ordersService: OrdersService;
  let paymentOrders: PaymentOrdersService;
  let paymentQuery: PaymentQueryService;
  let disbursement: SettlementDisbursementService;
  let inspectionResolution: InspectionResolutionService;
  let paymentInbox: PaymentInboxService;
  let orderEvents: OrderEventsService;
  let refundsService: RefundsService;
  let orderPaymentConsumer: PaymentEventsConsumer;
  let walletDebitService: PaymentDebitService;
  let walletHttpApp: INestApplication;
  let startWalletHttp: () => Promise<void>;

  async function stopWalletHttp() {
    await walletHttpApp.close();
    apps.splice(apps.indexOf(walletHttpApp), 1);
  }

  function setEnv(k: string, v: string) {
    if (!savedEnv.has(k)) savedEnv.set(k, process.env[k]);
    process.env[k] = v;
  }

  async function syncPendingOutboxes(orderIds: string[]) {
    let moved = true;
    while (moved) {
      moved = false;
      const orderEventsRows = await orderDb.outboxEvent.findMany({
        where: { aggregateId: { in: orderIds }, status: 'pending' },
        orderBy: { createdAt: 'asc' },
      });
      for (const row of orderEventsRows) {
        await orderDb.outboxEvent.update({ where: { id: row.id }, data: { status: 'published' } });
        moved = true;
        const env = { eventId: row.id, eventType: row.eventType, data: row.payload, payload: row.payload };
        if (
          [
            'order.created',
            'order.completed',
            'order.cancelled',
            'order.warranty.completed',
            'order.disputed',
            'order.dispute.resolved',
            'order.inspection.resolution_updated',
            'order.extra_cost.approved',
            'order.extra_cost.cancelled',
            'order.dispute.decision.recorded',
          ].includes(row.eventType)
        ) {
          await paymentInbox.handle(row.eventType, env);
          if (row.eventType === 'order.cancelled') {
            await orderEvents.executeCancelRefundAfterInbox(env);
          }
          if (row.eventType === 'order.extra_cost.cancelled') {
            await orderEvents.executeExtraCostCompensationAfterInbox(env);
          }
          if (row.eventType === 'order.dispute.decision.recorded') {
            const resId = (row.payload as Record<string, string>).resolutionId;
            const ref = await paymentDb.client.refund.findUnique({
              where: { disputeResolutionId: resId },
            });
            if (ref && ['needs_review', 'processing'].includes(ref.status)) {
              await refundsService.execute(ref.id);
            }
          }
        }
      }

      const payments = await paymentDb.client.payment.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true },
      });
      const pIds = payments.map((p) => p.id);
      for (const pid of pIds) {
        if (!createdPaymentIds.includes(pid)) createdPaymentIds.push(pid);
      }
      const refIds = (
        await paymentDb.client.refund.findMany({
          where: { paymentId: { in: pIds } },
          select: { id: true },
        })
      ).map((r) => r.id);

      const payOutboxRows = await paymentDb.client.outboxEvent.findMany({
        where: { aggregateId: { in: [...pIds, ...refIds] }, status: 'pending' },
        orderBy: { createdAt: 'asc' },
      });
      for (const row of payOutboxRows) {
        await paymentDb.client.outboxEvent.update({
          where: { id: row.id },
          data: { status: 'published' },
        });
        moved = true;
        const env = { eventId: row.id, eventType: row.eventType, payload: row.payload, data: row.payload };
        if (row.eventType === 'payment.succeeded') {
          await orderPaymentConsumer.handlePaymentSucceeded(env as never);
        } else if (row.eventType === 'payment.failed') {
          await orderPaymentConsumer.handlePaymentFailed(env as never);
        } else if (row.eventType === 'payment.refunded') {
          await orderPaymentConsumer.handlePaymentRefunded(env as never);
        } else if (row.eventType === 'payment.extra_cost.succeeded') {
          await orderPaymentConsumer.handlePaymentExtraCostSucceeded(env as never);
        } else if (row.eventType === 'payment.extra_cost.failed') {
          await orderPaymentConsumer.handlePaymentExtraCostFailed(env as never);
        } else if (row.eventType === 'payment.inspection.resolved') {
          await orderPaymentConsumer.handleInspectionResolved(env as never);
        } else if (row.eventType === 'payment.settled') {
          await orderPaymentConsumer.handlePaymentSettled(env as never);
        } else if (row.eventType === 'payment.dispute.refund.completed') {
          await orderPaymentConsumer.handleDisputeRefundCompleted(env as never);
        }
      }
    }
  }

  beforeAll(async () => {
    const raw = process.env.PAYMENT_TEST_DATABASE_URL;
    if (!raw) throw new Error('PAYMENT_TEST_DATABASE_URL is required');
    const parsed = new URL(raw);
    if (
      !['localhost', '127.0.0.1'].includes(parsed.hostname) ||
      parsed.pathname !== '/handygo_hg51_payment_test'
    ) {
      throw new Error('Isolated handygo_hg51_payment_test DB required');
    }

    isolatedPaymentTestDatabase('WALLET');
    isolatedPaymentTestDatabase('ORDER');

    setEnv('DATABASE_URL_PAYMENT', raw);
    setEnv('SETTLEMENT_HOLD_MS', String(HOLD_MS));
    setEnv('INTERNAL_SERVICE_SECRET', SECRET);

    const cleanConnectionString = (urlStr: string) => {
      const u = new URL(urlStr);
      u.searchParams.delete('schema');
      return u.toString();
    };
    paymentPg = new Client({ connectionString: cleanConnectionString(raw) });
    walletPg = new Client({
      connectionString: cleanConnectionString(process.env.DATABASE_URL_WALLET!),
    });
    orderPg = new Client({
      connectionString: cleanConnectionString(process.env.DATABASE_URL_ORDER!),
    });
    await Promise.all([paymentPg.connect(), walletPg.connect(), orderPg.connect()]);

    paymentDb = new PaymentPrismaService();
    walletDb = new WalletPrismaService();
    orderDb = new OrderPrismaService();

    await new WalletProvisioningService(walletDb).onModuleInit();
    await paymentDb.client.commissionRule.create({
      data: {
        id: ruleId,
        ratePercent: '10.00',
        effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
        effectiveTo: new Date('2025-01-02T00:00:00.000Z'),
        isActive: false,
        createdByUserId: adminId,
      },
    });

    const urls: Record<string, string> = {};
    const config = {
      internalServiceSecret: SECRET,
      apiPrefix: 'api/v1',
      upstreamTimeoutMs: 3000,
      getUrl: (k: string) => urls[k] ?? '',
      get: (k: string) => (k === 'INTERNAL_SERVICE_SECRET' ? SECRET : undefined),
    };

    const ledger = new WalletLedgerService(walletDb);
    walletDebitService = new PaymentDebitService(ledger);
    startWalletHttp = async () => {
      const walletMod = await Test.createTestingModule({
        controllers: [PaymentDebitController, RefundAdjustmentController],
        providers: [
          { provide: ConfigService, useValue: config },
          { provide: PaymentDebitService, useValue: walletDebitService },
          { provide: RefundAdjustmentService, useValue: new RefundAdjustmentService(ledger) },
        ],
      }).compile();
      walletHttpApp = walletMod.createNestApplication();
      walletHttpApp.setGlobalPrefix('api/v1');
      walletHttpApp.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
      walletHttpApp.useGlobalInterceptors(new BigIntSerializerInterceptor());
      await walletHttpApp.listen(0, '127.0.0.1');
      apps.push(walletHttpApp);
      urls.WALLET_SERVICE_URL = await walletHttpApp.getUrl();
    };
    await startWalletHttp();

    const orderMod = await Test.createTestingModule({
      controllers: [InternalOrderController],
      providers: [
        { provide: ConfigService, useValue: config },
        { provide: OrderPrismaService, useValue: orderDb },
        InternalSecretGuard,
        InternalOrderService,
        CatalogPricingClient,
      ],
    }).compile();
    const orderApp = orderMod.createNestApplication();
    orderApp.setGlobalPrefix('api/v1');
    await orderApp.listen(0, '127.0.0.1');
    apps.push(orderApp);
    urls.ORDER_SERVICE_URL = await orderApp.getUrl();

    paymentQuery = new PaymentQueryService(paymentDb);
    const payMod = await Test.createTestingModule({
      controllers: [PaymentInternalController],
      providers: [
        { provide: ConfigService, useValue: config },
        { provide: PaymentQueryService, useValue: paymentQuery },
      ],
    }).compile();
    const payApp = payMod.createNestApplication();
    payApp.setGlobalPrefix('api/v1');
    await payApp.listen(0, '127.0.0.1');
    apps.push(payApp);
    urls.PAYMENT_SERVICE_URL = await payApp.getUrl();

    const orderOutbox = new OrderOutboxRepository(orderDb);
    ordersService = new OrdersService(
      orderDb,
      orderOutbox,
      new PaymentRefundClient(config as never),
      undefined, undefined,
      // External media provider stub only: all Order transactions, Payment/Wallet HTTP and ledgers are real.
      { verifyInspectionPhoto: async ({ publicId, ownerId, uploadReceipt }: { publicId: string; ownerId: string; uploadReceipt: string }) =>
        publicId === `inspection/${ownerId}` && uploadReceipt === 'a'.repeat(64) ? 'https://cdn.example.test/verified-inspection.jpg' : null } as never,
    );
    orderPaymentConsumer = new PaymentEventsConsumer(
      orderDb,
      new ConsumedEventRepository(orderDb),
      orderOutbox,
    );

    const walletClient = new WalletClient(config as never);
    const orderClient = new OrderEligibilityClient(config as never);
    const paymentOutbox = new PaymentOutboxService(paymentDb);
    const audit = new AdminAuditService(paymentDb);
    refundsService = new RefundsService(paymentDb, audit, walletClient, paymentOutbox);
    paymentInbox = new PaymentInboxService(paymentDb, {
      ack: () => undefined,
      nack: () => undefined,
    } as never);
    inspectionResolution = new InspectionResolutionService(paymentDb, orderClient, paymentOutbox);
    orderEvents = new OrderEventsService(
      paymentInbox,
      new CommissionRuleService(),
      paymentOutbox,
      paymentDb,
      refundsService,
      inspectionResolution,
    );
    orderEvents.onModuleInit();
    new DisputeRefundService(paymentInbox, paymentDb, paymentOutbox, audit, refundsService).onModuleInit();

    paymentOrders = new PaymentOrdersService(
      paymentDb,
      orderClient,
      walletClient,
      paymentOutbox,
      paymentQuery,
      refundsService,
    );
    disbursement = new SettlementDisbursementService(
      paymentDb,
      orderClient,
      walletClient,
      paymentOutbox,
    );
  });

  afterAll(async () => {
    for (const app of apps.reverse()) await app.close();
    if (paymentDb) {
      await paymentDb.client.paymentInspectionResolution.deleteMany({ where: { paymentId: { in: createdPaymentIds } } });
      await paymentDb.client.refund.deleteMany({ where: { paymentId: { in: createdPaymentIds } } });
      await paymentDb.client.paymentAttempt.deleteMany({
        where: { paymentId: { in: createdPaymentIds } },
      });
      await paymentDb.client.paymentExtraCharge.deleteMany({
        where: { paymentId: { in: createdPaymentIds } },
      });
      await paymentDb.client.paymentSettlement.deleteMany({
        where: { paymentId: { in: createdPaymentIds } },
      });
      await paymentDb.client.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
      await paymentDb.client.commissionRule.deleteMany({ where: { id: ruleId } });
      await paymentDb.onModuleDestroy();
    }
    if (orderDb) {
      await orderDb.order.deleteMany({ where: { id: { in: createdOrderIds } } });
      await orderDb.$disconnect();
    }
    if (walletDb) await walletDb.$disconnect();
    if (paymentPg) await paymentPg.end();
    if (walletPg) await walletPg.end();
    if (orderPg) await orderPg.end();
    for (const [k, v] of savedEnv) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  async function createFundedInspectionOrder(balance: bigint, fee = 50000n) {
    const customerUserId = randomUUID(), workerUserId = randomUUID(), serviceId = randomUUID();
    await walletDb.wallet.createMany({ data: [{ userId: customerUserId, balance }, { userId: workerUserId, balance: 0n }] });
    const req = await orderDb.serviceRequest.create({ data: { requestCode: randomUUID().slice(0, 20), customerUserId, serviceId } });
    const prop = await orderDb.bookingProposal.create({ data: { serviceRequestId: req.id, customerUserId, workerUserId,
      selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 real lifecycle', status: 'proposed', expiresAt: new Date(Date.now() + 60000) } });
    const order = await orderDb.order.create({ data: { orderCode: randomUUID().slice(0, 20), serviceRequestId: req.id, bookingProposalId: prop.id,
      customerUserId, workerUserId, serviceId, selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 real lifecycle',
      addressText: 'Test', latitude: 16, longitude: 108, status: 'created', inspectionFeeSnapshot: fee.toString(), inspectionPolicyVersion: 'inspection-v1' } });
    createdOrderIds.push(order.id);
    const payment = await paymentDb.client.payment.create({ data: { orderId: order.id, customerUserId, workerUserId,
      amount: 300000n, baseAmount: 300000n, commissionRuleId: ruleId, commissionRatePercent: '10.00', platformFee: 30000n,
      workerEarning: 270000n, inspectionFeeSnapshot: fee, inspectionPolicyVersion: 'inspection-v1' } });
    createdPaymentIds.push(payment.id);
    // TC20: open and debit must fail before a customer acknowledges the exact frozen terms.
    await expect(paymentOrders.open(customerUserId, { orderId: order.id, method: 'point' })).rejects.toThrow();
    await expect(ordersService.acknowledgeInspection(order.id, customerUserId, { inspectionFeeSnapshot: '70001', policyVersion: 'inspection-v1' })).rejects.toThrow();
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(balance);
    expect(await paymentDb.client.paymentAttempt.count({ where: { paymentId: payment.id } })).toBe(0);
    await ordersService.acknowledgeInspection(order.id, customerUserId, { inspectionFeeSnapshot: fee.toString(), policyVersion: 'inspection-v1' });
    await paymentOrders.open(customerUserId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerUserId, payment.id);
    await syncPendingOutboxes([order.id]);
    await ordersService.confirmReadiness(order.id, workerUserId);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(balance - 300000n);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).paymentState).toBe('paid');
    await orderPaymentConsumer.handlePaymentFailed({ eventId: randomUUID(), payload: { orderId: order.id, paymentId: payment.id, customerUserId, workerUserId } } as never);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).paymentState).toBe('paid');
    return { order, payment, customerUserId, workerUserId };
  }

  async function submitVerifiedFixtureReport(orderId: string, workerUserId: string, additional: boolean) {
    const dto = {
      clientReportId: randomUUID(), actualCondition: 'Verified condition fixture', arrivalConfirmed: true,
      photos: [{ publicId: `inspection/${workerUserId}`, uploadReceipt: 'a'.repeat(64) }],
      recommendation: additional ? 'additional_cost' as const : 'retain_price' as const,
      ...(additional ? { extraCost: { itemName: 'Linh kiện', amount: 40000, reason: 'Phát sinh khảo sát thực tế' } } : {}),
    };
    await expect(ordersService.submitInspection(orderId, randomUUID(), dto)).rejects.toThrow();
    await expect(ordersService.submitInspection(orderId, workerUserId, { ...dto, photos: [] })).rejects.toThrow();
    await expect(ordersService.submitInspection(orderId, workerUserId, { ...dto, photos: [{ ...dto.photos[0], uploadReceipt: 'b'.repeat(64) }] })).rejects.toThrow();
    expect(await orderDb.orderInspection.count({ where: { orderId } })).toBe(0);
    const report = await ordersService.submitInspection(orderId, workerUserId, dto);
    expect((await ordersService.submitInspection(orderId, workerUserId, dto)).reportId).toBe(report.reportId);
    expect(await orderDb.orderInspection.count({ where: { orderId } })).toBe(1);
    expect(await orderDb.orderEvidence.count({ where: { orderId, evidenceType: 'inspection' } })).toBe(1);
    expect(new Date(report.decisionDeadlineAt).getTime() - new Date(report.submittedAt).getTime()).toBe(30 * 60_000);
    return report;
  }

  it.each([false, true])('HG-111 real lifecycle A/B (additional=%s): ack, report, decisions and start gate', async (additional) => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(additional ? 340000n : 300000n);
    await expect(ordersService.start(order.id, workerUserId)).rejects.toThrow();
    const report = await submitVerifiedFixtureReport(order.id, workerUserId, additional);
    await expect(ordersService.start(order.id, workerUserId)).rejects.toThrow();
    const dto = { reportId: report.reportId, requestId: randomUUID(),
      decision: additional ? 'accept_extra_cost' as const : 'accept_original' as const };
    await expect(ordersService.decideInspection(order.id, randomUUID(), dto)).rejects.toThrow();
    const result = await ordersService.decideInspection(order.id, customerUserId, dto);
    expect((await ordersService.decideInspection(order.id, customerUserId, dto)).decisionId).toBe(result.decisionId);
    expect(await orderDb.outboxEvent.count({ where: { aggregateId: order.id, eventType: 'order.inspection.decided' } })).toBe(1);
    if (additional) {
      await syncPendingOutboxes([order.id]);
      await expect(ordersService.start(order.id, workerUserId)).rejects.toThrow();
      await paymentOrders.payExtraCostWithPoints(customerUserId, payment.id, report.extraCostId!);
      await syncPendingOutboxes([order.id]);
      const extra = await orderDb.orderExtraCost.findUniqueOrThrow({ where: { id: report.extraCostId! } });
      expect(extra.paymentState).toBe('paid');
      expect((await paymentDb.client.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount).toBe(340000n);
    }
    expect((await ordersService.start(order.id, workerUserId)).status).toBe('in_progress');
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(0n);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).inspectionFeeSnapshot?.toString()).toBe('50000');
    // A completed repair uses normal commission on the agreed total; no separate survey credit.
    await ordersService.addEvidence(order.id, workerUserId, { mediaType: 'image', mediaUrl: 'https://cdn.example.test/repair-proof.jpg' });
    await ordersService.finish(order.id, workerUserId);
    await ordersService.confirmCompletion(order.id, customerUserId);
    await syncPendingOutboxes([order.id]);
    await new Promise(resolve => setTimeout(resolve, HOLD_MS + 100));
    await disbursement.processDueSettlements();
    await syncPendingOutboxes([order.id]);
    const total = additional ? 340000n : 300000n;
    const settlement = await paymentDb.client.paymentSettlement.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(settlement).toMatchObject({ status: 'settled', grossAmount: total, workerEarning: total * 9n / 10n, platformFee: total / 10n });
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(total * 9n / 10n);
    expect(await paymentDb.client.paymentInspectionResolution.count({ where: { paymentId: payment.id } })).toBe(0);
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(0);
  });

  it('HG-111 TC03: insufficient funds for linked extra cost never opens start, customer can reject after verified failure', async () => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(300000n);
    const report = await submitVerifiedFixtureReport(order.id, workerUserId, true);
    await ordersService.decideInspection(order.id, customerUserId, { reportId: report.reportId, requestId: randomUUID(), decision: 'accept_extra_cost' });
    await syncPendingOutboxes([order.id]);
    await paymentOrders.payExtraCostWithPoints(customerUserId, payment.id, report.extraCostId!);
    await syncPendingOutboxes([order.id]);
    const extra = await orderDb.orderExtraCost.findUniqueOrThrow({ where: { id: report.extraCostId! } });
    expect(extra.paymentState).toBe('failed');
    expect(extra.activePaymentAttemptId).toBeNull();
    await expect(ordersService.start(order.id, workerUserId)).rejects.toThrow();
    await ordersService.decideInspection(order.id, customerUserId, { reportId: report.reportId, requestId: randomUUID(), decision: 'reject_repair', inspectionPerformed: true });
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('cancelled');
  });

  it('HG-111 TC32: paid linked extra cost then cancel before start refunds both repair portions once', async () => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(340000n);
    const report = await submitVerifiedFixtureReport(order.id, workerUserId, true);
    await ordersService.decideInspection(order.id, customerUserId, { reportId: report.reportId, requestId: randomUUID(), decision: 'accept_extra_cost' });
    await syncPendingOutboxes([order.id]);
    await paymentOrders.payExtraCostWithPoints(customerUserId, payment.id, report.extraCostId!);
    await syncPendingOutboxes([order.id]);
    expect((await paymentDb.client.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount).toBe(340000n);
    await ordersService.cancel(order.id, customerUserId, { reason: 'Cancel after extra cost paid before repair', inspectionReportId: report.reportId });
    await syncPendingOutboxes([order.id]);
    const sweep = new Date(Date.now() + 1000);
    await inspectionResolution.processDue(sweep);
    const intent = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(intent.refundId).toBeTruthy();
    await refundsService.execute(intent.refundId!);
    await refundsService.execute(intent.refundId!);
    await syncPendingOutboxes([order.id]);
    await inspectionResolution.processDue(new Date(sweep.getTime() + 31000));
    expect((await paymentDb.client.refund.findUniqueOrThrow({ where: { id: intent.refundId! } })).amountVnd).toBe(290000n);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(290000n);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await walletDb.walletTransfer.count({ where: { operationId: `${payment.id}:refund:${intent.refundId}` } })).toBe(1);
  });

  it('HG-111 TC17: customer decision versus deadline worker under real PostgreSQL locks records exactly one outcome', async () => {
    const { order, customerUserId, workerUserId } = await createFundedInspectionOrder(300000n);
    const report = await submitVerifiedFixtureReport(order.id, workerUserId, false);
    const results = await Promise.allSettled([
      ordersService.decideInspection(order.id, customerUserId, { reportId: report.reportId, requestId: randomUUID(), decision: 'accept_original' }),
      ordersService.expireInspection(order.id, new Date(report.decisionDeadlineAt)),
    ]);
    const after = await orderDb.order.findUniqueOrThrow({ where: { id: order.id } });
    const afterReport = await orderDb.orderInspection.findUniqueOrThrow({ where: { id: report.reportId } });
    const decisionEvents = await orderDb.outboxEvent.count({ where: { aggregateId: order.id, eventType: 'order.inspection.decided' } });
    const cancelEvents = await orderDb.outboxEvent.count({ where: { aggregateId: order.id, eventType: 'order.cancelled' } });
    expect(decisionEvents + cancelEvents).toBe(1);
    if (after.status === 'cancelled') {
      expect(after.inspectionResolutionId).toBeTruthy();
      expect(afterReport.decisionId).toBeNull();
      expect(results[0].status).toBe('rejected');
    } else {
      expect(afterReport.decision).toBe('accept_original');
      expect(after.inspectionResolutionId).toBeNull();
      expect(results[1]).toMatchObject({ status: 'fulfilled', value: false });
    }
    expect(await ordersService.expireInspection(order.id, new Date(report.decisionDeadlineAt))).toBe(false);
  });

  it('HG-111 TC10/24: cancel before report, Wallet HTTP offline during refund, restart recovers same operation once', async () => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(300000n);
    const cancelled = await ordersService.cancel(order.id, customerUserId, { reason: 'Cancel before inspection' });
    expect(cancelled).toMatchObject({ status: 'cancelled', inspectionDisposition: 'no_inspection_fee' });
    // Order committed cancellation/outbox, no Payment delivery yet.
    expect(await orderDb.outboxEvent.count({ where: { aggregateId: order.id, eventType: 'order.cancelled', status: 'pending' } })).toBe(1);
    expect(await paymentDb.client.paymentInspectionResolution.count({ where: { paymentId: payment.id } })).toBe(0);
    await syncPendingOutboxes([order.id]);
    const now = new Date(Date.now() + 1000);
    await inspectionResolution.processDue(now);
    const intent = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    const refundId = intent.refundId!;
    expect(refundId).toBeTruthy();
    await stopWalletHttp();
    try {
      await refundsService.execute(refundId);
      const pending = await paymentDb.client.refund.findUniqueOrThrow({ where: { id: refundId } });
      expect(pending.status).not.toBe('completed');
      expect(pending.walletTransferId).toBeNull();
      expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(0n);
      expect(await walletDb.walletTransfer.count({ where: { operationId: `${payment.id}:refund:${refundId}` } })).toBe(0);
    } finally {
      await startWalletHttp();
    }
    await refundsService.execute(refundId);
    await refundsService.execute(refundId);
    await syncPendingOutboxes([order.id]);
    await inspectionResolution.processDue(new Date(now.getTime() + 31000));
    await syncPendingOutboxes([order.id]);
    const finalRefund = await paymentDb.client.refund.findUniqueOrThrow({ where: { id: refundId } });
    expect(finalRefund).toMatchObject({ status: 'completed', amountVnd: 300000n });
    expect(finalRefund.walletTransferId).toBeTruthy();
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await walletDb.walletTransfer.count({ where: { operationId: `${payment.id}:refund:${refundId}` } })).toBe(1);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(300000n);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).inspectionFinancialStatus).toBe('completed');
  });

  it('HG-111 TC11: admin determines worker fault in pre-repair dispute and refunds all held escrow', async () => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(300000n);
    await submitVerifiedFixtureReport(order.id, workerUserId, false);
    await ordersService.dispute(order.id, customerUserId, { reason: 'Worker never completed valid inspection' });
    await expect(ordersService.resolveDispute(order.id, adminId, { action: 'complete', resolutionNote: 'Cannot skip repair' }, ['Admin'])).rejects.toThrow();
    const resolved = await ordersService.resolveDispute(order.id, adminId, {
      action: 'cancel', inspectionDisposition: 'no_inspection_fee', resolutionNote: 'Worker fault confirmed',
    }, ['Admin']);
    expect(resolved).toMatchObject({ status: 'cancelled', inspectionDisposition: 'no_inspection_fee' });
    await syncPendingOutboxes([order.id]);
    const sweep = new Date(Date.now() + 1000);
    await inspectionResolution.processDue(sweep);
    const intent = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    await refundsService.execute(intent.refundId!);
    await syncPendingOutboxes([order.id]);
    await inspectionResolution.processDue(new Date(sweep.getTime() + 31000));
    await syncPendingOutboxes([order.id]);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(300000n);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).inspectionFinancialStatus).toBe('completed');
  });

  it('HG-111 TC11/22: open appeal blocks fee even after 24h; admin no-fee decision adds only held fee refund', async () => {
    const { order, payment, customerUserId, workerUserId } = await createFundedInspectionOrder(300000n);
    const report = await submitVerifiedFixtureReport(order.id, workerUserId, false);
    await expect(ordersService.cancel(order.id, customerUserId, { reason: 'Stale cancel' })).rejects.toMatchObject({ status: 409 });
    const cancelled = await ordersService.cancel(order.id, customerUserId, { reason: 'Cancel after valid inspection', inspectionReportId: report.reportId });
    expect(cancelled).toMatchObject({ status: 'cancelled', inspectionDisposition: 'valid_inspection_fee' });
    await syncPendingOutboxes([order.id]);
    const now = new Date(Date.now() + 1000);
    await inspectionResolution.processDue(now);
    const initial = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    await refundsService.execute(initial.refundId!);
    await syncPendingOutboxes([order.id]);
    await inspectionResolution.processDue(new Date(now.getTime() + 31000));
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(250000n);
    await ordersService.dispute(order.id, customerUserId, { reason: 'Worker fault during inspection' });
    await syncPendingOutboxes([order.id]);
    const pastAppeal = new Date(now.getTime() + 86400000 + 31000);
    await inspectionResolution.processDue(pastAppeal);
    await disbursement.processDueSettlements(20, pastAppeal);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('disputed');
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    const adminDecision = await ordersService.resolveDispute(order.id, adminId, {
      action: 'cancel', inspectionDisposition: 'no_inspection_fee', resolutionNote: 'Worker at fault, refund held fee',
    }, ['Admin']);
    expect(adminDecision).toMatchObject({ status: 'cancelled', inspectionDisposition: 'no_inspection_fee' });
    await syncPendingOutboxes([order.id]);
    const afterAppealSweep = new Date(pastAppeal.getTime() + 31000);
    await inspectionResolution.processDue(afterAppealSweep);
    const adjusted = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(adjusted.decisionId).toBe(initial.decisionId);
    expect(adjusted.appealRefundId).toBeTruthy();
    expect(adjusted.appealRefundId).not.toBe(initial.refundId);
    await refundsService.execute(adjusted.appealRefundId!);
    await refundsService.execute(adjusted.appealRefundId!);
    await syncPendingOutboxes([order.id]);
    await inspectionResolution.processDue(new Date(afterAppealSweep.getTime() + 31000));
    await syncPendingOutboxes([order.id]);
    const refunds = await paymentDb.client.refund.findMany({ where: { paymentId: payment.id }, orderBy: { amountVnd: 'asc' } });
    expect(refunds.map(row => row.amountVnd)).toEqual([50000n, 250000n]);
    expect(refunds.every(row => row.status === 'completed' && row.walletTransferId)).toBe(true);
    expect(new Set(refunds.map(row => row.walletTransferId)).size).toBe(2);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(300000n);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    const final = await orderDb.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final.inspectionFinancialStatus).toBe('completed');
    expect(final.inspectionFinancialBreakdown).toMatchObject({ refundAmount: '300000', workerEarning: '0', platformFee: '0' });
  });

  it('HG-111 TC26: cancellation arrives before order.created, durable inbox retries after snapshot arrives without charging', async () => {
    const customerUserId = randomUUID(), workerUserId = randomUUID(), serviceId = randomUUID();
    const req = await orderDb.serviceRequest.create({ data: { requestCode: randomUUID().slice(0, 20), customerUserId, serviceId } });
    const prop = await orderDb.bookingProposal.create({ data: { serviceRequestId: req.id, customerUserId, workerUserId,
      selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 out-of-order', status: 'proposed', expiresAt: new Date(Date.now() + 60000) } });
    const order = await orderDb.order.create({ data: { orderCode: randomUUID().slice(0, 20), serviceRequestId: req.id, bookingProposalId: prop.id,
      customerUserId, workerUserId, serviceId, selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 out-of-order',
      addressText: 'Test', latitude: 16, longitude: 108, status: 'created', inspectionFeeSnapshot: '50000', inspectionPolicyVersion: 'inspection-v1' } });
    createdOrderIds.push(order.id);
    await ordersService.cancel(order.id, customerUserId, { reason: 'Cancel before payment' });
    const cancelled = await orderDb.outboxEvent.findFirstOrThrow({ where: { aggregateId: order.id, eventType: 'order.cancelled' } });
    const cancellation = { eventId: cancelled.id, data: cancelled.payload };
    expect(await paymentInbox.handle('order.cancelled', cancellation)).toBe('retry_scheduled');
    expect(await paymentDb.client.failedInboundEvent.findUniqueOrThrow({ where: { eventId: cancelled.id } })).toMatchObject({ status: 'retrying' });
    expect(await paymentDb.client.payment.findUnique({ where: { orderId: order.id } })).toBeNull();

    const occurredAt = new Date();
    const active = await paymentDb.client.commissionRule.findFirst({ where: { isActive: true, effectiveFrom: { lte: occurredAt }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: occurredAt } }] } });
    if (!active) await paymentDb.client.commissionRule.update({ where: { id: ruleId }, data: { isActive: true, effectiveFrom: new Date('2025-01-01'), effectiveTo: null } });
    try {
      const created = { eventId: randomUUID(), data: { orderId: order.id, customerUserId, workerUserId, agreedPrice: '300000',
        currency: 'VND', paymentFlow: 'upfront_escrow', inspectionFeeSnapshot: '50000', inspectionPolicyVersion: 'inspection-v1', createdAt: occurredAt.toISOString() } };
      expect(await paymentInbox.handle('order.created', created)).toBe('processed');
      expect(await paymentInbox.handle('order.created', created)).toBe('duplicate');
    } finally {
      if (!active) await paymentDb.client.commissionRule.update({ where: { id: ruleId }, data: { isActive: false, effectiveTo: new Date('2025-01-02') } });
    }
    const payment = await paymentDb.client.payment.findUniqueOrThrow({ where: { orderId: order.id } });
    createdPaymentIds.push(payment.id);
    await paymentInbox.retryDue(20, new Date(Date.now() + 60000));
    expect(await paymentDb.client.consumedEvent.count({ where: { eventId: cancelled.id } })).toBe(1);
    await inspectionResolution.processDue(new Date(Date.now() + 61000));
    expect((await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } })).state).toBe('no_payment');
    expect((await paymentDb.client.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('cancelled');
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(0);
    expect(await paymentDb.client.paymentAttempt.count({ where: { paymentId: payment.id } })).toBe(0);
    expect(await walletDb.walletTransfer.count({ where: { operationId: { contains: payment.id } } })).toBe(0);
  });

  it('HG-111 persists exactly one reminder under concurrent real PostgreSQL transactions', async () => {
    const customerUserId = randomUUID(), workerUserId = randomUUID(), serviceId = randomUUID();
    const req = await orderDb.serviceRequest.create({ data: { requestCode: randomUUID().slice(0, 20), customerUserId, serviceId } });
    const prop = await orderDb.bookingProposal.create({ data: { serviceRequestId: req.id, customerUserId, workerUserId,
      selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'Reminder', status: 'proposed', expiresAt: new Date(Date.now() + 60000) } });
    const order = await orderDb.order.create({ data: { orderCode: randomUUID().slice(0, 20), serviceRequestId: req.id, bookingProposalId: prop.id,
      customerUserId, workerUserId, serviceId, selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'Reminder',
      addressText: 'Test', latitude: 16, longitude: 108, status: 'confirmed', paymentState: 'paid',
      inspectionFeeSnapshot: 50000, inspectionPolicyVersion: 'inspection-v1' } });
    createdOrderIds.push(order.id);
    const now = new Date(), deadline = new Date(now.getTime() + 300000);
    const report = await orderDb.orderInspection.create({ data: { orderId: order.id, clientReportId: randomUUID(), reportFingerprint: 'a'.repeat(64),
      submittedByUserId: workerUserId, actualCondition: 'Verified report fixture', arrivalConfirmed: true,
      recommendation: 'retain_price', submittedAt: new Date(deadline.getTime() - 1800000), decisionDeadlineAt: deadline } });
    const results = await Promise.all(Array.from({ length: 4 }, () => ordersService.remindInspection(order.id, now)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await orderDb.orderInspection.findUniqueOrThrow({ where: { id: report.id } })).reminderEnqueuedAt).toEqual(now);
    const outbox = await orderDb.outboxEvent.findMany({ where: { aggregateId: order.id, eventType: 'order.inspection.reminder' } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].payload).toMatchObject({ orderId: order.id, reportId: report.id, customerUserId, workerUserId, decisionDeadlineAt: deadline.toISOString() });
    expect(await ordersService.remindInspection(order.id, deadline)).toBe(false);
  });

  it.each([
    { fee: 0n, disposition: 'valid_inspection_fee' as const },
    { fee: 30000n, disposition: 'valid_inspection_fee' as const },
    { fee: 50000n, disposition: 'valid_inspection_fee' as const },
    { fee: 70000n, disposition: 'valid_inspection_fee' as const },
    { fee: 50000n, disposition: 'no_inspection_fee' as const },
  ])('HG-111 real escrow: fee $fee, disposition $disposition, refund and credit exactly once', async ({ fee, disposition }) => {
    const customerUserId = randomUUID(), workerUserId = randomUUID(), serviceId = randomUUID(), decisionId = randomUUID();
    const entitlement = disposition === 'valid_inspection_fee' ? fee : 0n;
    await walletDb.wallet.createMany({ data: [{ userId: customerUserId, balance: 300000n }, { userId: workerUserId, balance: 0n }] });
    const req = await orderDb.serviceRequest.create({ data: { requestCode: randomUUID().slice(0, 20), customerUserId, serviceId } });
    const prop = await orderDb.bookingProposal.create({ data: { serviceRequestId: req.id, customerUserId, workerUserId,
      selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 escrow', status: 'proposed', expiresAt: new Date(Date.now() + 60000) } });
    const now = new Date(), cancelledAt = new Date(now.getTime() - 3600000), deadline = new Date(cancelledAt.getTime() + 86400000);
    const order = await orderDb.order.create({ data: { orderCode: randomUUID().slice(0, 20), serviceRequestId: req.id, bookingProposalId: prop.id,
      customerUserId, workerUserId, serviceId, selectionSource: 'bid', agreedPrice: '300000', agreedScope: 'HG-111 escrow',
      addressText: 'Test', latitude: 16, longitude: 108, status: 'cancelled', paymentState: 'paid', inspectionFeeSnapshot: fee.toString(),
      inspectionPolicyVersion: 'inspection-v1', inspectionResolutionId: decisionId, inspectionDisposition: disposition,
      inspectionCancellationReason: disposition === 'valid_inspection_fee' ? 'timeout' : 'before_report', cancelledAt,
      ...(disposition === 'valid_inspection_fee' ? { inspectionAppealDeadlineAt: deadline } : {}) } });
    createdOrderIds.push(order.id);
    const payment = await paymentDb.client.payment.create({ data: { orderId: order.id, customerUserId, workerUserId,
      amount: 300000n, baseAmount: 300000n, commissionRuleId: ruleId, commissionRatePercent: '10.00', platformFee: 30000n,
      workerEarning: 270000n, status: 'succeeded', method: 'point', paidAt: cancelledAt, inspectionFeeSnapshot: fee, inspectionPolicyVersion: 'inspection-v1' } });
    createdPaymentIds.push(payment.id);
    await walletDebitService.debit(customerUserId, { paymentId: payment.id, attemptId: randomUUID(), workerUserId, grossAmount: '300000' });
    await paymentDb.client.paymentSettlement.create({ data: { paymentId: payment.id, grossAmount: 300000n, platformFee: 30000n, workerEarning: 270000n } });
    const event = { eventId: randomUUID(), data: { orderId: order.id, customerUserId, workerUserId, decisionId,
      inspectionDisposition: disposition, inspectionFeeSnapshot: fee.toString(), cancelledAt: cancelledAt.toISOString() } };
    expect(await paymentInbox.handle('order.cancelled', event)).toBe('processed');
    expect(await paymentInbox.handle('order.cancelled', event)).toBe('duplicate');
    // A new transport event ID with same business decision must not create another intent.
    expect(await paymentInbox.handle('order.cancelled', { ...event, eventId: randomUUID() })).toBe('processed');
    await orderEvents.executeCancelRefundAfterInbox(event);
    expect(await paymentDb.client.paymentInspectionResolution.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(0);
    const sweepAt = new Date(Date.now() + 1000);
    await inspectionResolution.processDue(sweepAt);
    const intent = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(intent.refundId).not.toBeNull();
    if (entitlement === 30000n) {
      // Wallet committed the exact operation while Payment never recorded its response.
      const response = await fetch(`${await walletHttpApp.getUrl()}/api/v1/internal/wallets/${customerUserId}/refund-credit`, {
        method: 'POST', headers: { 'x-internal-secret': SECRET, 'content-type': 'application/json' },
        body: JSON.stringify({ paymentId: payment.id, refundId: intent.refundId, amount: (300000n - entitlement).toString(), method: 'point', grossAmount: '300000' }),
      });
      expect(response.ok).toBe(true);
      await response.json(); // Do not forward this reply to Payment; simulate lost acknowledgement at the boundary.
      expect((await paymentDb.client.refund.findUniqueOrThrow({ where: { id: intent.refundId! } })).walletTransferId).toBeNull();
      expect(await walletDb.walletTransfer.count({ where: { operationId: `${payment.id}:refund:${intent.refundId}`, status: 'completed' } })).toBe(1);
    }
    await Promise.all([refundsService.execute(intent.refundId!), refundsService.execute(intent.refundId!)]);
    const refund = await paymentDb.client.refund.findUniqueOrThrow({ where: { id: intent.refundId! } });
    expect(refund).toMatchObject({ status: 'completed', amountVnd: 300000n - entitlement });
    expect(refund.walletTransferId).toBeTruthy();
    const refundEvent = await paymentDb.client.outboxEvent.findFirstOrThrow({ where: { aggregateId: intent.refundId!, eventType: 'payment.refunded' } });
    expect(refundEvent.payload).toMatchObject({ purpose: 'inspection', decisionId, refundId: intent.refundId });
    await syncPendingOutboxes([order.id]);
    const refundedState = (await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).paymentState;
    await orderPaymentConsumer.handlePaymentSucceeded({ eventId: randomUUID(), payload: { orderId: order.id, paymentId: payment.id, customerUserId, workerUserId } } as never);
    expect((await orderDb.order.findUniqueOrThrow({ where: { id: order.id } })).paymentState).toBe(refundedState);
    await inspectionResolution.processDue(new Date(sweepAt.getTime() + 31000));
    const afterRefund = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(afterRefund.state).toBe(disposition === 'valid_inspection_fee' ? 'refund_verified' : 'settled');
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(300000n - entitlement);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    // Do not pay during the 24h appeal window.
    await disbursement.processDueSettlements(20, new Date(sweepAt.getTime() + 32000));
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
    if (disposition === 'valid_inspection_fee') {
      const expired = new Date(Date.now() - 1000);
      await orderDb.order.update({ where: { id: order.id }, data: { cancelledAt: new Date(expired.getTime() - 86400000), inspectionAppealDeadlineAt: expired } });
    }
    const settlementSweepAt = new Date(sweepAt.getTime() + 62000);
    await inspectionResolution.processDue(settlementSweepAt);
    const next = await paymentDb.client.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(next.state).toBe(entitlement > 0n ? 'settlement_ready' : 'settled');
    if (entitlement === 50000n) {
      await stopWalletHttp();
      try {
        await disbursement.processDueSettlements(20, settlementSweepAt);
        expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(0n);
        expect((await paymentDb.client.paymentSettlement.findUniqueOrThrow({ where: { paymentId: payment.id } })).status).not.toBe('settled');
      } finally {
        await startWalletHttp();
      }
      // Recovery may fence the missing operation and create a fresh attempt; never bypass the stored lease/retry.
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const row = await paymentDb.client.paymentSettlement.findUniqueOrThrow({ where: { paymentId: payment.id } });
        if (row.status === 'settled') break;
        await disbursement.processDueSettlements(20, new Date(Math.max(settlementSweepAt.getTime(), row.nextRetryAt.getTime(), row.leaseExpiresAt?.getTime() ?? 0) + 1000));
        await syncPendingOutboxes([order.id]);
      }
    } else {
      await disbursement.processDueSettlements(20, settlementSweepAt);
      await syncPendingOutboxes([order.id]);
    }
    await disbursement.processDueSettlements(20, settlementSweepAt);
    await syncPendingOutboxes([order.id]);
    await refundsService.execute(intent.refundId!);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: customerUserId } })).balance).toBe(300000n - entitlement);
    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerUserId } })).balance).toBe(entitlement);
    if (entitlement > 0n) {
      const settlement = await paymentDb.client.paymentSettlement.findUniqueOrThrow({ where: { paymentId: payment.id } });
      expect(settlement).toMatchObject({ status: 'settled', grossAmount: entitlement, workerEarning: entitlement, platformFee: 0n });
    }
    expect(await paymentDb.client.refund.count({ where: { paymentId: payment.id } })).toBe(1);
    expect(await walletDb.walletTransfer.count({ where: { operationId: `${payment.id}:refund:${intent.refundId}` } })).toBe(1);
    expect(await walletDb.walletTransfer.count({ where: { operationId: { startsWith: `settlement:${payment.id}:` }, status: 'completed' } })).toBe(entitlement > 0n ? 1 : 0);
    const final = await orderDb.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final.inspectionFinancialStatus).toBe('completed');
    expect(final.inspectionFinancialBreakdown).toMatchObject({
      paidAmount: '300000', refundAmount: (300000n - entitlement).toString(),
      inspectionGross: entitlement.toString(), platformFee: '0', workerEarning: entitlement.toString(),
    });
  });

  it('verifies DATABASE_CHANGES.md SQL schema checks and executes end-to-end upfront escrow + extra cost + 36h settlement on PostgreSQL', async () => {
    const orderCols = await orderPg.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'order_service'
         AND table_name IN ('orders', 'order_extra_costs', 'order_settlement_claim_tombstones')
         AND column_name IN (
           'extra_costs_total',
           'payment_flow',
           'settlement_claim_state',
           'settlement_claim_generation',
           'active_payment_attempt_id',
           'item_name',
           'status',
           'payment_state',
           'claim_id',
           'released_at'
         )`,
    );
    expect(orderCols.rowCount).toBeGreaterThanOrEqual(10);

    const paymentCols = await paymentPg.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'payment_service'
         AND table_name = 'payment_settlements'
         AND column_name IN (
           'pending_release_claim_id',
           'pending_release_settled',
           'pending_release_settled_at',
           'lease_token',
           'lease_expires_at',
           'lease_version',
           'claim_generation'
         )`,
    );
    expect(paymentCols.rowCount).toBe(7);

    const enumLabels = await paymentPg.query(
      `SELECT enumlabel FROM pg_enum e
       JOIN pg_type t ON e.enumtypid = t.oid
       JOIN pg_namespace n ON t.typnamespace = n.oid
       WHERE n.nspname = 'payment_service' AND t.typname = 'settlement_status'`,
    );
    expect(enumLabels.rows.map((r) => r.enumlabel)).toContain('cancelled');

    const nullBase = await paymentPg.query(
      `SELECT COUNT(*)::int AS c FROM "payment_service"."payments" WHERE "base_amount" IS NULL`,
    );
    expect(nullBase.rows[0].c).toBe(0);

    const legacyRelease = await paymentPg.query(
      `SELECT COUNT(*)::int AS c FROM "payment_service"."payment_settlements"
       WHERE "status" IN ('settled', 'receivable') AND "release_at" IS NOT NULL
         AND "settled_at" < '2026-11-29T00:00:00Z'`,
    );
    expect(legacyRelease.rows[0].c).toBe(0);

    const sysWallets = await walletPg.query(
      `SELECT system_key FROM "wallet_service"."wallets" WHERE system_key IN ('PLATFORM_FEES', 'ORDER_ESCROW')`,
    );
    expect(sysWallets.rows.map((r) => r.system_key).sort()).toEqual([
      'ORDER_ESCROW',
      'PLATFORM_FEES',
    ]);

    // End-to-end order + extra cost + settlement against real PostgreSQL constraints
    const customerId = randomUUID();
    const workerId = randomUUID();
    const serviceId = randomUUID();
    await walletDb.wallet.createMany({
      data: [
        { userId: customerId, balance: 500000n },
        { userId: workerId, balance: 0n },
      ],
    });

    const req = await orderDb.serviceRequest.create({
      data: { requestCode: randomUUID().slice(0, 20), customerUserId: customerId, serviceId },
    });
    const prop = await orderDb.bookingProposal.create({
      data: {
        serviceRequestId: req.id,
        customerUserId: customerId,
        workerUserId: workerId,
        selectionSource: 'bid',
        agreedPrice: '300000',
        agreedScope: 'E2E Postgres HG-99',
        status: 'proposed',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const order = await orderDb.order.create({
      data: {
        orderCode: randomUUID().slice(0, 20),
        serviceRequestId: req.id,
        bookingProposalId: prop.id,
        customerUserId: customerId,
        workerUserId: workerId,
        serviceId,
        selectionSource: 'bid',
        agreedPrice: '300000',
        agreedScope: 'E2E Postgres HG-99',
        addressText: '123 Test',
        latitude: 16,
        longitude: 108,
        status: 'created',
      },
    });
    createdOrderIds.push(order.id);
    const payment = await paymentDb.client.payment.create({
      data: {
        orderId: order.id,
        customerUserId: customerId,
        workerUserId: workerId,
        baseAmount: 300000n,
        amount: 300000n,
        commissionRuleId: ruleId,
        commissionRatePercent: '10.00',
        platformFee: 30000n,
        workerEarning: 270000n,
      },
    });
    createdPaymentIds.push(payment.id);

    await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, payment.id);
    await syncPendingOutboxes([order.id]);

    await ordersService.confirmReadiness(order.id, workerId);
    await ordersService.start(order.id, workerId);
    await ordersService.addEvidence(order.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/pg-e2e.jpg',
    });

    const extra = await ordersService.createExtraCost(order.id, workerId, {
      itemName: 'Vật tư phụ',
      amount: 100000,
      reason: 'Bổ sung vật tư thực tế',
    });
    await ordersService.approveExtraCost(order.id, extra.id, customerId);
    await syncPendingOutboxes([order.id]);

    await paymentOrders.payExtraCostWithPoints(customerId, payment.id, extra.id);
    await syncPendingOutboxes([order.id]);

    await ordersService.finish(order.id, workerId);
    await ordersService.confirmCompletion(order.id, customerId);
    await syncPendingOutboxes([order.id]);

    await new Promise((r) => setTimeout(r, HOLD_MS + 100));
    expect(await disbursement.processDueSettlements()).toBeGreaterThanOrEqual(1);

    expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerId } })).balance).toBe(
      360000n,
    );
  });

  it('verifies PR #116 P1 #07 atomic Wallet fence under real PostgreSQL Serializable + advisory lock concurrency', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletDb.wallet.createMany({
      data: [
        { userId: customerId, balance: 200000n },
        { userId: workerId, balance: 0n },
      ],
    });

    const paymentId = randomUUID();
    await walletDebitService.debit(customerId, {
      paymentId,
      attemptId: 'pg-fence-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });

    // Race real PostgreSQL Serializable + pg_advisory_xact_lock transactions
    const [disburseRes, fenceRes] = await Promise.allSettled([
      walletDebitService.disburseSettlement({
        paymentId,
        attemptNo: 1,
        workerUserId: workerId,
        grossAmount: '200000',
        workerEarning: '180000',
        platformFee: '20000',
      }),
      walletDebitService.cancelSettlementOperation({
        paymentId,
        operationId: `settlement:${paymentId}:1`,
        grossAmount: '200000',
        reason: 'Real PostgreSQL advisory lock fence race test',
      }),
    ]);

    expect(fenceRes.status).toBe('fulfilled');
    if (fenceRes.status !== 'fulfilled') throw new Error('Expected fence to resolve');

    if (fenceRes.value.outcome === 'cancelled') {
      expect(disburseRes.status).toBe('rejected');
      expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerId } })).balance).toBe(
        0n,
      );
      const retry = await walletDebitService.disburseSettlement({
        paymentId,
        attemptNo: 2,
        workerUserId: workerId,
        grossAmount: '200000',
        workerEarning: '180000',
        platformFee: '20000',
      });
      expect(retry.status).toBe('completed');
      expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerId } })).balance).toBe(
        180000n,
      );
    } else {
      expect(fenceRes.value.outcome).toBe('already_completed');
      expect(disburseRes.status).toBe('fulfilled');
      expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerId } })).balance).toBe(
        180000n,
      );
    }
  });

  it('verifies PR #116 P1 #10 Order claim tombstones prevent resurrection under real PostgreSQL FOR UPDATE concurrency (delayed replay, release-before-claim, and claim B progress)', async () => {
    const orderDb2 = new OrderPrismaService();
    const internalOrder1 = new InternalOrderService(orderDb);
    const internalOrder2 = new InternalOrderService(orderDb2);

    try {
      const customerId = randomUUID();
      const workerId = randomUUID();
      const serviceId = randomUUID();
      const completedAt = new Date(Date.now() - HOLD_MS - 5_000);

      const req = await orderDb.serviceRequest.create({
        data: { requestCode: randomUUID().slice(0, 20), customerUserId: customerId, serviceId },
      });
      const prop = await orderDb.bookingProposal.create({
        data: {
          serviceRequestId: req.id,
          customerUserId: customerId,
          workerUserId: workerId,
          selectionSource: 'bid',
          agreedPrice: '250000',
          agreedScope: 'PG Concurrency Tombstone #10',
          status: 'proposed',
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const order = await orderDb.order.create({
        data: {
          orderCode: randomUUID().slice(0, 20),
          serviceRequestId: req.id,
          bookingProposalId: prop.id,
          customerUserId: customerId,
          workerUserId: workerId,
          serviceId,
          selectionSource: 'bid',
          agreedPrice: '250000',
          agreedScope: 'PG Concurrency Tombstone #10',
          addressText: '456 Concurrency St',
          latitude: 16,
          longitude: 108,
          status: 'completed',
          paymentState: 'paid',
          paymentFlow: 'upfront_escrow',
          completedAt,
          firstCompletedAt: completedAt,
        },
      });
      createdOrderIds.push(order.id);

      const paymentId = randomUUID();
      const claimA = `settlement-claim:${paymentId}:1`;
      const claimB = `settlement-claim:${paymentId}:2`;
      const claimC = `settlement-claim:${paymentId}:3`;

      // 1. Race claim(A) and release(A) concurrently across TWO real PostgreSQL connections under SELECT ... FOR UPDATE:
      // Regardless of whether claim(A) or release(A) wins the row lock first (release-after-claim OR release-before-claim),
      // the final state MUST be 'none' with a durable tombstone on (order.id, claimA), and late replay of claim(A) MUST be denied!
      const [raceClaim, raceRelease] = await Promise.all([
        internalOrder1.claimSettlement(order.id, { paymentId, claimId: claimA }),
        internalOrder2.releaseSettlementClaim(order.id, { claimId: claimA, settled: false }),
      ]);
      expect(raceRelease.outcome).toBe('released');
      expect(['claimed', 'denied']).toContain(raceClaim.outcome);

      const afterRace = await orderDb.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(afterRace.settlementClaimState).toBe('none');
      expect(afterRace.settlementClaimId).toBeNull();

      // Delayed replay of claim(A) after release MUST be rejected with CLAIM_RELEASED!
      const replayA = await internalOrder1.claimSettlement(order.id, {
        paymentId,
        claimId: claimA,
      });
      expect(replayA).toMatchObject({
        outcome: 'denied',
        denyCode: 'CLAIM_RELEASED',
      });

      // 2. Explicit release-before-claim on claim(B) followed by delayed claim(B):
      await expect(
        internalOrder2.releaseSettlementClaim(order.id, { claimId: claimB, settled: false }),
      ).resolves.toMatchObject({ outcome: 'released', settlementClaimState: 'none' });
      await expect(
        internalOrder1.claimSettlement(order.id, { paymentId, claimId: claimB }),
      ).resolves.toMatchObject({ outcome: 'denied', denyCode: 'CLAIM_RELEASED' });

      // 3. Fresh claim(C) grants cleanly and idempotent retry while active still returns 'claimed'!
      await expect(
        internalOrder1.claimSettlement(order.id, { paymentId, claimId: claimC }),
      ).resolves.toMatchObject({ outcome: 'claimed', claimId: claimC });
      await expect(
        internalOrder2.claimSettlement(order.id, { paymentId, claimId: claimC }),
      ).resolves.toMatchObject({ outcome: 'claimed', claimId: claimC });
    } finally {
      await orderDb2.$disconnect();
    }
  });

  it('verifies PR #116 P2 #11 atomic settlement FOR UPDATE lock + CAS across two real PostgreSQL connections with barrier between reading leaseToken and updating settlement', async () => {
    const paymentDb2 = new PaymentPrismaService();

    try {
      const customerId = randomUUID();
      const workerId = randomUUID();
      const serviceId = randomUUID();

      await walletDb.wallet.createMany({
        data: [
          { userId: customerId, balance: 300000n },
          { userId: workerId, balance: 0n },
        ],
      });

      const req = await orderDb.serviceRequest.create({
        data: { requestCode: randomUUID().slice(0, 20), customerUserId: customerId, serviceId },
      });
      const prop = await orderDb.bookingProposal.create({
        data: {
          serviceRequestId: req.id,
          customerUserId: customerId,
          workerUserId: workerId,
          selectionSource: 'bid',
          agreedPrice: '200000',
          agreedScope: 'PG Concurrency Barrier #11',
          status: 'proposed',
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const order = await orderDb.order.create({
        data: {
          orderCode: randomUUID().slice(0, 20),
          serviceRequestId: req.id,
          bookingProposalId: prop.id,
          customerUserId: customerId,
          workerUserId: workerId,
          serviceId,
          selectionSource: 'bid',
          agreedPrice: '200000',
          agreedScope: 'PG Concurrency Barrier #11',
          addressText: '789 Lock Order Ave',
          latitude: 16,
          longitude: 108,
          status: 'created',
        },
      });
      createdOrderIds.push(order.id);

      const payment = await paymentDb.client.payment.create({
        data: {
          orderId: order.id,
          customerUserId: customerId,
          workerUserId: workerId,
          baseAmount: 200000n,
          amount: 200000n,
          commissionRuleId: ruleId,
          commissionRatePercent: '10.00',
          platformFee: 20000n,
          workerEarning: 180000n,
        },
      });
      createdPaymentIds.push(payment.id);

      await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
      await paymentOrders.payWithPoints(customerId, payment.id);
      await syncPendingOutboxes([order.id]);
      await ordersService.confirmReadiness(order.id, workerId);
      await ordersService.start(order.id, workerId);
      await ordersService.addEvidence(order.id, workerId, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/pg-barrier-11.jpg',
      });
      await ordersService.finish(order.id, workerId);
      await ordersService.confirmCompletion(order.id, customerId);
      await syncPendingOutboxes([order.id]);
      await new Promise((r) => setTimeout(r, HOLD_MS + 100));

      const settlement = await paymentDb.client.paymentSettlement.findUniqueOrThrow({
        where: { paymentId: payment.id },
      });

      // Part A: Direct 2-transaction PostgreSQL interleaving between token read and CAS update!
      // Tx 1 reads (tokenA, leaseVersion = 1); Connection 2 commits acquireWorkerLease -> (tokenB, leaseVersion = 2);
      // Tx 1 attempts CAS update with (tokenA, leaseVersion = 1) -> PostgreSQL affects 0 rows!
      const tokenA = randomUUID();
      const tokenB = randomUUID();
      const t0 = new Date();
      await paymentDb.client.paymentSettlement.update({
        where: { id: settlement.id },
        data: {
          leaseToken: tokenA,
          leaseExpiresAt: new Date(t0.getTime() + 10_000),
          nextRetryAt: new Date(t0.getTime() + 10_000),
          leaseVersion: 1,
        },
      });

      let tx1ReadComplete!: () => void;
      const tx1ReadCompletePromise = new Promise<void>((r) => {
        tx1ReadComplete = r;
      });
      let resumeTx1Update!: () => void;
      const resumeTx1UpdateGate = new Promise<void>((r) => {
        resumeTx1Update = r;
      });

      const tx1Promise = paymentDb.client.$transaction(async (tx) => {
        const snap = await tx.paymentSettlement.findUniqueOrThrow({ where: { id: settlement.id } });
        expect(snap.leaseToken).toBe(tokenA);
        expect(snap.leaseVersion).toBe(1);
        tx1ReadComplete();
        await resumeTx1UpdateGate;
        return tx.paymentSettlement.updateMany({
          where: {
            id: settlement.id,
            leaseToken: tokenA,
            leaseVersion: snap.leaseVersion,
            status: 'pending',
          },
          data: { status: 'processing' },
        });
      });

      await tx1ReadCompletePromise;
      const tExpired = new Date(t0.getTime() + 11_000);
      const bClaimed = await paymentDb2.client.paymentSettlement.updateMany({
        where: {
          id: settlement.id,
          status: 'pending',
          leaseVersion: 1,
          OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: tExpired } }],
        },
        data: {
          leaseToken: tokenB,
          leaseExpiresAt: new Date(tExpired.getTime() + 30_000),
          nextRetryAt: new Date(tExpired.getTime() + 30_000),
          leaseVersion: { increment: 1 },
        },
      });
      expect(bClaimed.count).toBe(1);

      resumeTx1Update();
      const tx1CasResult = await tx1Promise;
      expect(tx1CasResult.count).toBe(0);

      const afterCas = await paymentDb2.client.paymentSettlement.findUniqueOrThrow({
        where: { id: settlement.id },
      });
      expect(afterCas.status).toBe('pending');
      expect(afterCas.leaseToken).toBe(tokenB);
      expect(afterCas.leaseVersion).toBe(2);

      // Reset lease so full scannerA vs scannerB runs Step 3 FOR UPDATE barrier across two real PG pools:
      await paymentDb.client.paymentSettlement.update({
        where: { id: settlement.id },
        data: {
          leaseToken: null,
          leaseExpiresAt: null,
          nextRetryAt: new Date(0),
        },
      });

      // Part B: Full SettlementDisbursementService Step 3 barrier AFTER lockPaymentAndSettlement + leaseToken read
      // and BEFORE updateSettlementOwned on paymentDb, while scanner2 on paymentDb2 attempts acquireWorkerLease!
      const origTx = paymentDb.client.$transaction.bind(paymentDb.client);
      let step3EnteredAfterTokenRead!: () => void;
      const step3EnteredPromise = new Promise<void>((r) => {
        step3EnteredAfterTokenRead = r;
      });
      let releaseStep3BeforeUpdate!: () => void;
      const releaseStep3Gate = new Promise<void>((r) => {
        releaseStep3BeforeUpdate = r;
      });
      let txCount = 0;

      const wrappedPaymentDb = {
        client: new Proxy(paymentDb.client, {
          get(target, prop, receiver) {
            if (prop === '$transaction') {
              return async (cb: (tx: any) => Promise<any>) =>
                origTx(async (realTx: any) => {
                  txCount += 1;
                  const currentTxNo = txCount;
                  const proxiedTx = new Proxy(realTx, {
                    get(txTarget, txProp, txReceiver) {
                      if (txProp === 'refund' && currentTxNo === 2) {
                        return new Proxy(txTarget.refund, {
                          get(refTarget, refProp, refReceiver) {
                            if (refProp === 'aggregate') {
                              return async (...args: any[]) => {
                                const res = await refTarget.aggregate(...args);
                                // Right here: payments & payment_settlements are locked FOR UPDATE,
                                // settlement snapshot & leaseToken check already passed, and updateMany has NOT run yet!
                                step3EnteredAfterTokenRead();
                                await releaseStep3Gate;
                                return res;
                              };
                            }
                            return Reflect.get(refTarget, refProp, refReceiver);
                          },
                        });
                      }
                      return Reflect.get(txTarget, txProp, txReceiver);
                    },
                  });
                  return cb(proxiedTx);
                });
            }
            return Reflect.get(target, prop, receiver);
          },
        }),
      } as unknown as PaymentPrismaService;

      const realWalletClient = (disbursement as unknown as { wallet: WalletClient }).wallet;
      const realOrderClient = (disbursement as unknown as { orders: OrderEligibilityClient }).orders;
      const outbox1 = new PaymentOutboxService(paymentDb);
      const outbox2 = new PaymentOutboxService(paymentDb2);

      const scanner1 = new SettlementDisbursementService(
        wrappedPaymentDb,
        realOrderClient,
        realWalletClient,
        outbox1,
      );
      const scanner2 = new SettlementDisbursementService(
        paymentDb2,
        realOrderClient,
        realWalletClient,
        outbox2,
      );

      const tStart = new Date();
      const s1Promise = scanner1.processDueSettlements(20, tStart);
      await step3EnteredPromise;

      // Scanner 2 on independent PG pool paymentDb2 tries to steal expired lease at tStart + 31s while Scanner 1 holds FOR UPDATE!
      let s2Finished = false;
      const s2Promise = scanner2
        .processDueSettlements(20, new Date(tStart.getTime() + 31_000))
        .then((n) => {
          s2Finished = true;
          return n;
        });

      await new Promise((r) => setTimeout(r, 80));
      // PostgreSQL row lock on payment_settlements MUST block scanner2's acquireWorkerLease until scanner1's Step 3 tx commits!
      expect(s2Finished).toBe(false);

      releaseStep3BeforeUpdate();
      const [s1Count, s2Count] = await Promise.all([s1Promise, s2Promise]);
      expect(s1Count).toBe(1);
      expect(s2Count).toBe(0);

      expect((await walletDb.wallet.findUniqueOrThrow({ where: { userId: workerId } })).balance).toBe(
        180000n,
      );
      const finalSettlement = await paymentDb.client.paymentSettlement.findUniqueOrThrow({
        where: { id: settlement.id },
      });
      expect(finalSettlement.status).toBe('settled');
    } finally {
      await paymentDb2.onModuleDestroy();
    }
  });
});
