import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrdersService } from './orders.service.js';
import { InternalOrderService } from '../internal/internal-order.service.js';
import { PaymentEventsConsumer } from '../consumers/payment-events.consumer.js';

describe('T05 decision and prestart payment', () => {
  const orderId = '11111111-1111-4111-8111-111111111111';
  const customer = '22222222-2222-4222-8222-222222222222';
  const worker = '33333333-3333-4333-8333-333333333333';
  const reportId = '44444444-4444-4444-8444-444444444444';
  const extraId = '55555555-5555-4555-8555-555555555555';
  const request = {
    reportId,
    requestId: 'req-1',
    decision: 'accept_original' as const,
  };
  let order: any, report: any, extra: any, tx: any, db: any, outbox: any;
  let service: OrdersService,
    internal: InternalOrderService,
    consumer: PaymentEventsConsumer;
  beforeEach(() => {
    order = {
      id: orderId,
      orderCode: 'ORD-1',
      customerUserId: customer,
      workerUserId: worker,
      status: 'confirmed',
      paymentState: 'paid',
      inspectionPolicyVersion: 'inspection-v1',
      inspectionFeeSnapshot: 0,
      agreedPrice: 300000,
    };
    report = {
      id: reportId,
      orderId,
      submittedAt: new Date(Date.now() - 1000),
      decisionDeadlineAt: new Date(Date.now() + 1799000),
      recommendation: 'retain_price',
      actualCondition: 'broken',
      extraCostId: null,
      decision: null,
      decisionId: null,
      decisionRequestId: null,
      decidedAt: null,
      decidedByUserId: null,
      photos: [],
    };
    extra = {
      id: extraId,
      orderId,
      itemName: 'Valve',
      reason: 'Broken valve',
      amount: 50000,
      status: 'pending_approval',
      paymentState: 'unpaid',
      activePaymentAttemptId: null,
      version: 0,
    };
    tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      order: {
        findUnique: vi.fn(async () => ({
          ...order,
          inspection: {
            ...report,
            extraCost: report.extraCostId ? extra : null,
          },
        })),
        findFirst: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn(async ({ data }) => {
          Object.assign(order, data);
          return { count: 1 };
        }),
        findUniqueOrThrow: vi.fn(async () => order),
        update: vi.fn(async ({ data }) => Object.assign(order, data)),
      },
      orderInspection: {
        findUnique: vi.fn(async ({ where }) =>
          where.extraCostId && report.extraCostId !== where.extraCostId
            ? null
            : { ...report, extraCost: report.extraCostId ? extra : null },
        ),
        update: vi.fn(async ({ data }) => Object.assign(report, data)),
      },
      orderExtraCost: {
        findFirst: vi.fn(async ({ where }) =>
          where.id === extra.id ? extra : null,
        ),
        update: vi.fn(async ({ data }) => Object.assign(extra, data)),
        aggregate: vi.fn(async () => ({
          _sum: { amount: extra.paymentState === 'paid' ? extra.amount : 0 },
        })),
      },
      orderStatusHistory: { create: vi.fn(async ({ data }) => data) },
    };
    // Serialize mock transactions to exercise competing decisions at the same lock boundary.
    let tail: Promise<unknown> = Promise.resolve();
    db = {
      ...tx,
      $transaction: vi.fn((cb) => {
        const result = tail.then(() => cb(tx));
        tail = result.catch(() => {});
        return result;
      }),
    };
    outbox = { createEvent: vi.fn().mockResolvedValue({}) };
    service = new OrdersService(db, outbox);
    internal = new InternalOrderService(db);
    consumer = new PaymentEventsConsumer(db, {
      recordEventIfNew: vi.fn().mockResolvedValue(true),
    } as any);
  });
  const increase = () => {
    report.recommendation = 'additional_cost';
    report.extraCostId = extraId;
  };
  const acceptExtra = () =>
    service.decideInspection(orderId, customer, {
      ...request,
      decision: 'accept_extra_cost',
    });
  it('A authorizes start and replays once, keeping base amount', async () => {
    const view = await service.decideInspection(orderId, customer, request);
    expect(view).toMatchObject({ decision: 'accept_original' });
    expect(await service.decideInspection(orderId, customer, request)).toEqual(
      view,
    );
    expect(
      await service.decideInspection(orderId, customer, {
        ...request,
        requestId: 'retry',
      }),
    ).toEqual(view);
    expect(outbox.createEvent).toHaveBeenCalledTimes(1);
    expect(await service.start(orderId, worker)).toMatchObject({
      status: 'in_progress',
      agreedPrice: '300000',
    });
  });
  it('different competing decisions do not both succeed', async () => {
    const [a, b] = await Promise.allSettled([
      service.decideInspection(orderId, customer, request),
      service.decideInspection(orderId, customer, {
        ...request,
        requestId: 'r2',
        decision: 'accept_extra_cost',
      }),
    ]);
    expect(a.status).toBe('fulfilled');
    expect(b.status).toBe('rejected');
    expect(outbox.createEvent).toHaveBeenCalledTimes(1);
  });
  it('rejects A on an increased report, wrong actor, false performed, stale report and expired deadline', async () => {
    increase();
    await expect(
      service.decideInspection(orderId, customer, request),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.decideInspection(orderId, worker, {
        ...request,
        decision: 'accept_extra_cost',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.decideInspection(orderId, customer, {
        ...request,
        decision: 'accept_extra_cost',
        inspectionPerformed: false,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.decideInspection(orderId, customer, {
        ...request,
        reportId: extraId,
        decision: 'accept_extra_cost',
      }),
    ).rejects.toMatchObject({ status: 409 });
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    await expect(acceptExtra()).rejects.toMatchObject({ status: 409 });
    expect(outbox.createEvent).not.toHaveBeenCalled();
  });
  it('B approves only linked extra, keeps start blocked until reserved matching callback pays', async () => {
    increase();
    await expect(
      internal.reserveExtraCostPayment(orderId, extraId, { attemptId: 'one' }),
    ).rejects.toMatchObject({ status: 409 });
    await acceptExtra();
    expect(extra.status).toBe('approved');
    expect(await internal.getExtraCost(orderId, extraId)).toMatchObject({
      inspectionDecisionId: report.decisionId,
    });
    await expect(service.start(orderId, worker)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      internal.reserveExtraCostPayment(orderId, extraId, { attemptId: 'one' }),
    ).resolves.toMatchObject({ outcome: 'reserved' });
    const event = (attemptId: string, extraAmount = '50000') => ({
      eventId: 'e-' + attemptId,
      payload: {
        orderId,
        extraCostId: extraId,
        attemptId,
        extraAmount,
        customerUserId: customer,
        workerUserId: worker,
      },
    });
    await consumer.handlePaymentExtraCostSucceeded(event('old'));
    await consumer.handlePaymentExtraCostSucceeded(event('one', '49999'));
    expect(extra.paymentState).toBe('pending');
    await consumer.handlePaymentExtraCostFailed(event('old'));
    expect(extra.activePaymentAttemptId).toBe('one');
    await consumer.handlePaymentExtraCostSucceeded(event('one'));
    expect(extra.paymentState).toBe('paid');
    expect(await service.start(orderId, worker)).toMatchObject({
      status: 'in_progress',
    });
  });
  it('uses the persisted decision after its response deadline and requires a matching failure attempt', async () => {
    increase();
    await acceptExtra();
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    await internal.reserveExtraCostPayment(orderId, extraId, {
      attemptId: 'attempt-2',
    });
    const payload = {
      orderId,
      extraCostId: extraId,
      extraAmount: '50000',
      customerUserId: customer,
      workerUserId: worker,
    };
    await consumer.handlePaymentExtraCostFailed({
      eventId: 'no-attempt',
      payload,
    });
    expect(extra.paymentState).toBe('pending');
    await consumer.handlePaymentExtraCostFailed({
      eventId: 'correct-attempt',
      payload: { ...payload, attemptId: 'attempt-2' },
    });
    expect(extra.paymentState).toBe('failed');
    expect(extra.activePaymentAttemptId).toBeNull();
    await expect(service.start(orderId, worker)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('does not let another approved extra cost authorize payment before repair', async () => {
    increase();
    await acceptExtra();
    extra.id = '66666666-6666-4666-8666-666666666666';
    await expect(
      internal.reserveExtraCostPayment(orderId, extra.id, { attemptId: 'one' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(extra.paymentState).toBe('unpaid');
  });
  it('rejects C until T06 and keeps retry bound to the same extra cost after verified failure', async () => {
    increase();
    await acceptExtra();
    await internal.reserveExtraCostPayment(orderId, extraId, {
      attemptId: 'one',
    });
    await expect(
      service.decideInspection(orderId, customer, {
        ...request,
        decision: 'reject_repair',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await internal.releaseExtraCostPayment(orderId, extraId, {
      attemptId: 'one',
      outcome: 'failed',
    });
    await expect(service.start(orderId, worker)).rejects.toMatchObject({
      status: 409,
    });
    await internal.reserveExtraCostPayment(orderId, extraId, {
      attemptId: 'two',
    });
    expect(extra.activePaymentAttemptId).toBe('two');
  });
  it('cannot bypass linked extra decision through generic extra endpoints', async () => {
    increase();
    await expect(
      service.approveExtraCost(orderId, extraId, customer),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.rejectExtraCost(orderId, extraId, customer),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.cancelExtraCost(orderId, extraId, worker),
    ).rejects.toMatchObject({ status: 409 });
  });
});
