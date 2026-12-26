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
      orderSettlementClaimTombstone: { findUnique: vi.fn().mockResolvedValue(null) },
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
  it('projects only a conserving, matching inspection outcome; replay does not overwrite it', async () => {
    const decisionId = '66666666-6666-4666-8666-666666666666';
    Object.assign(order,{status:'cancelled',inspectionResolutionId:decisionId,inspectionDisposition:'valid_inspection_fee',inspectionFeeSnapshot:50000});
    const payload = { orderId, customerUserId:customer, workerUserId:worker, decisionId,
      paymentId:'77777777-7777-4777-8777-777777777777',status:'completed',
      breakdown:{paidAmount:'300000',priorRefundAmount:'0',refundAmount:'250000',inspectionGross:'50000',platformFee:'0',workerEarning:'50000'} };
    await consumer.handleInspectionResolved({eventId:'wrong',payload:{...payload,breakdown:{...payload.breakdown,workerEarning:'1'}}});
    expect(order.inspectionFinancialStatus).toBeUndefined();
    await consumer.handleInspectionResolved({eventId:'right',payload});
    expect(order.inspectionFinancialStatus).toBe('completed');
    expect(order.inspectionFinancialBreakdown).toEqual(payload.breakdown);
    const writes=tx.order.update.mock.calls.length;
    await consumer.handleInspectionResolved({eventId:'right',payload});
    await consumer.handleInspectionResolved({eventId:'different',payload:{...payload,breakdown:{...payload.breakdown,paidAmount:'300001',refundAmount:'250001'}}});
    expect(tx.order.update.mock.calls.length).toBe(writes);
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
  it('C records exactly one structured cancellation, rejects stale A/B replay and keeps the original fee snapshot', async () => {
    increase();
    order.inspectionFeeSnapshot = 50000;
    const cmd = { ...request, decision: 'reject_repair' as const, inspectionPerformed: true };
    const result = await service.decideInspection(orderId, customer, cmd);
    expect(result.orderStatus).toBe('cancelled');
    expect(result.decision).toBe('reject_repair');
    expect(await service.decideInspection(orderId, customer, cmd)).toEqual(result);
    await expect(acceptExtra()).rejects.toMatchObject({ status: 409 });
    const events = outbox.createEvent.mock.calls.map(([e]: any[]) => e).filter((e: any) => e.eventType === 'order.cancelled');
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ inspectionDisposition: 'valid_inspection_fee', inspectionFeeSnapshot: '50000', decisionId: result.decisionId });
    expect(extra.status).toBe('cancelled');
  });

  it.each([0, 50000])('declining an undecided retain-price report retains only its fee snapshot (%s), exactly once', async fee => {
    order.inspectionFeeSnapshot = fee;
    const cmd = { ...request, decision: 'reject_repair' as const, inspectionPerformed: true };
    const result = await service.decideInspection(orderId, customer, cmd);
    expect(result).toMatchObject({ orderStatus: 'cancelled', decision: 'reject_repair' });
    expect(await service.decideInspection(orderId, customer, cmd)).toEqual(result);
    expect(await internal.getInspectionResolution(orderId)).toMatchObject({
      orderStatus: 'cancelled', disposition: 'valid_inspection_fee', inspectionFeeSnapshot: String(fee),
    });
    const cancellations = outbox.createEvent.mock.calls.map(([event]) => event).filter(event => event.eventType === 'order.cancelled');
    expect(cancellations).toHaveLength(1);
    expect(cancellations[0].payload).toMatchObject({ inspectionFeeSnapshot: String(fee), inspectionDisposition: 'valid_inspection_fee' });
    expect(tx.orderExtraCost.update).not.toHaveBeenCalled();
  });

  it('does not decline a retain-price report without consent or after accepting repair', async () => {
    await expect(service.decideInspection(orderId, customer, { ...request, decision: 'reject_repair' }))
      .rejects.toMatchObject({ status: 409 });
    expect(order.status).toBe('confirmed');
    expect(outbox.createEvent).not.toHaveBeenCalled();
    await service.decideInspection(orderId, customer, request);
    await expect(service.decideInspection(orderId, customer, {
      ...request, requestId: 'different', decision: 'reject_repair', inspectionPerformed: true,
    })).rejects.toMatchObject({ status: 409 });
    expect(order.status).toBe('confirmed');
  });

  it('allows C after an approved extra cost fails, but not while pending', async () => {
    increase();
    await acceptExtra();
    await internal.reserveExtraCostPayment(orderId, extraId, { attemptId: 'one' });
    const cmd = { ...request, requestId: 'reject-2', decision: 'reject_repair' as const, inspectionPerformed: true };
    await expect(service.decideInspection(orderId, customer, cmd)).rejects.toMatchObject({ status: 409 });
    await internal.releaseExtraCostPayment(orderId, extraId, { attemptId: 'one', outcome: 'failed' });
    expect((await service.decideInspection(orderId, customer, cmd)).orderStatus).toBe('cancelled');
    expect(report.decision).toBe('accept_extra_cost'); // prior approval preserved
  });

  it('persists one reminder in the outbox during the last 5 minutes only', async () => {
    const now = new Date();
    report.decisionDeadlineAt = new Date(now.getTime() + 300_001);
    expect(await service.remindInspection(orderId, now)).toBe(false);
    report.decisionDeadlineAt = new Date(now.getTime() + 300_000);
    expect(await service.remindInspection(orderId, now)).toBe(true);
    expect(await service.remindInspection(orderId, now)).toBe(false);
    expect(outbox.createEvent.mock.calls.map(([e]: any[]) => e).filter((e: any) => e.eventType === 'order.inspection.reminder')).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ orderId, reportId: report.id, customerUserId: customer, workerUserId: worker }) }),
    ]);
  });

  it('never reminds an expired, decided, disputed or resumed inspection', async () => {
    const now = new Date();
    report.decisionDeadlineAt = now;
    expect(await service.remindInspection(orderId, now)).toBe(false);
    report.decisionDeadlineAt = new Date(now.getTime() + 1000);
    report.decisionId = 'decided';
    expect(await service.remindInspection(orderId, now)).toBe(false);
    report.decisionId = null;
    order.status = 'disputed';
    expect(await service.remindInspection(orderId, now)).toBe(false);
    order.status = 'confirmed';
    report.decisionResumedAt = now;
    expect(await service.remindInspection(orderId, now)).toBe(false);
  });

  it('expires only a report with no response; repeated scans are no-ops', async () => {
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    expect(await service.expireInspection(orderId)).toBe(true);
    expect(await service.expireInspection(orderId)).toBe(false);
    expect(order.status).toBe('cancelled');
    expect(order.inspectionDisposition).toBe('valid_inspection_fee');
    expect(order.inspectionCancellationReason).toBe('timeout');
  });

  it('does not expire after B approval or an open dispute', async () => {
    increase();
    await acceptExtra();
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    expect(await service.expireInspection(orderId)).toBe(false);
    expect(order.status).toBe('confirmed');
    await service.dispute(orderId, customer, { reason: 'Incorrect report' });
    expect(await service.expireInspection(orderId)).toBe(false);
    await expect(service.resolveDispute(orderId, worker, { action: 'complete', resolutionNote: 'Invalid' }, ['Admin'])).rejects.toMatchObject({ status: 409 });
    expect(order.status).toBe('disputed');
  });

  it('allows post-timeout customer dispute within 24 hours and no-fee outcome without reopening repair', async () => {
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    await service.expireInspection(orderId);
    const decisionId = order.inspectionResolutionId;
    await expect(service.dispute(orderId, worker, { reason: 'Wrong report' })).rejects.toMatchObject({ status: 403 });
    await service.dispute(orderId, customer, { reason: 'Wrong report' });
    await expect(service.resolveDispute(orderId, worker, { action: 'resume_previous_state', resolutionNote: 'Cannot reopen a cancelled order' }, ['Admin'])).rejects.toMatchObject({ status: 409 });
    await service.resolveDispute(orderId, worker, { action: 'cancel', resolutionNote: 'Worker fault verified', inspectionDisposition: 'no_inspection_fee' }, ['Admin']);
    expect(order).toMatchObject({ status: 'cancelled', inspectionResolutionId: decisionId, inspectionDisposition: 'no_inspection_fee' });
    await expect(service.dispute(orderId, customer, { reason: 'Already resolved' })).rejects.toMatchObject({ status: 409 });
  });

  it('resumes a disputed report without auto timeout even after the original deadline', async () => {
    await service.dispute(orderId, customer, { reason: 'Wrong report' });
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    await service.resolveDispute(orderId, worker, { action: 'resume_previous_state', resolutionNote: 'Report verified' }, ['Admin']);
    expect(await service.expireInspection(orderId)).toBe(false);
    expect((await service.decideInspection(orderId, customer, request)).decision).toBe('accept_original');
  });

  it('customer cancellation with existing report retains its snapshot, worker cannot use same route', async () => {
    order.inspectionFeeSnapshot = 50000;
    await expect(service.cancel(orderId, worker, { reason: 'cannot repair' })).rejects.toMatchObject({ status: 409 });
    // A stale client (including one opened before the report arrived) cannot
    // silently accept a fee-bearing cancellation.
    await expect(service.cancel(orderId, customer, { reason: 'No longer required' })).rejects.toMatchObject({ status: 409, response: { code: 'INSPECTION_CANCEL_TERMS_REQUIRED' } });
    await expect(service.cancel(orderId, customer, { reason: 'No longer required', inspectionReportId: extraId })).rejects.toMatchObject({ status: 409 });
    expect(order.status).toBe('confirmed');
    expect(outbox.createEvent).not.toHaveBeenCalled();
    await service.cancel(orderId, customer, { reason: 'No longer required', inspectionReportId: reportId });
    expect(await internal.getInspectionResolution(orderId)).toMatchObject({ orderStatus: 'cancelled', disposition: 'valid_inspection_fee', inspectionFeeSnapshot: '50000' });
  });

  it('customer appeal is blocked at deadline, and no deadline scan can race a committed decision', async () => {
    await service.decideInspection(orderId, customer, request);
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    expect(await service.expireInspection(orderId)).toBe(false);
    await service.cancel(orderId, customer, { reason: 'Stop', inspectionReportId: reportId });
    order.inspectionAppealDeadlineAt = new Date(Date.now() - 1);
    await expect(service.dispute(orderId, customer, { reason: 'Late appeal' })).rejects.toMatchObject({ status: 409 });
  });

  it('inspection settlement requires exact purpose and resolution, elapsed appeal hold, and paid state', async () => {
    order.inspectionFeeSnapshot = 50000;
    report.decisionDeadlineAt = new Date(Date.now() - 1);
    await service.expireInspection(orderId);
    const claim = { paymentId: '66666666-6666-4666-8666-666666666666', claimId: 'settlement-claim:payment:1', purpose: 'inspection' as const, decisionId: order.inspectionResolutionId };
    expect((await internal.claimSettlement(orderId, claim)).outcome).toBe('denied');
    order.inspectionAppealDeadlineAt = new Date(Date.now()-1);
    order.paymentState = 'partially_refunded';
    expect((await internal.claimSettlement(orderId, {paymentId:claim.paymentId,claimId:claim.claimId})).outcome).toBe('denied');
    expect((await internal.claimSettlement(orderId, {...claim, decisionId: 'wrong'})).outcome).toBe('denied');
    expect((await internal.claimSettlement(orderId, claim)).outcome).toBe('claimed');
    expect((await internal.claimSettlement(orderId, claim)).outcome).toBe('claimed');
  });

});
