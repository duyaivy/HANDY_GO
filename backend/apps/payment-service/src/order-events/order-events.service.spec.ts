import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PermanentInboundError, RetryableInboundError } from '../common/inbound/inbound-event.js';
import { CommissionRuleMissingError } from '../commission-rules/commission-rule.service.js';
import { OrderEventsConsumer } from './order-events.consumer.js';
import { OrderEventsService, parseOrderEvent } from './order-events.service.js';

const orderId = randomUUID();
const customerUserId = randomUUID();
const workerUserId = randomUUID();
const created = {
  orderId,
  customerUserId,
  workerUserId,
  agreedPrice: '350000.00',
  currency: 'VND',
  createdAt: '2026-11-05T01:00:00.000Z',
};

function setup(
  payment: Record<string, unknown> | null = null,
  options: {
    settlement?: Record<string, unknown> | null;
    existingRefund?: Record<string, unknown> | null;
    reservedSum?: bigint;
    extraCharge?: Record<string, unknown> | null;
  } = {},
) {
  const createdPaymentId = randomUUID();
  const tx = {
    $queryRaw: vi.fn(),
    payment: {
      findUnique: vi.fn().mockResolvedValue(payment),
      create: vi.fn().mockImplementation(async ({ data }) => ({
        id: createdPaymentId,
        method: null,
        paidAt: null,
        ...data,
      })),
      update: vi.fn().mockImplementation(async ({ data }) => ({ ...payment, ...data })),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    paymentExtraCharge: {
      findUnique: vi.fn().mockResolvedValue(options.extraCharge ?? null),
      upsert: vi.fn().mockImplementation(async ({ create }) => ({ id: randomUUID(), ...create })),
      update: vi.fn().mockImplementation(async ({ data }) => ({ ...options.extraCharge, ...data })),
    },
    paymentSettlement: {
      findUnique: vi.fn().mockResolvedValue(options.settlement ?? null),
      updateMany: vi.fn().mockResolvedValue({ count: options.settlement ? 1 : 0 }),
    },
    refund: {
      findUnique: vi.fn().mockResolvedValue(options.existingRefund ?? null),
      aggregate: vi.fn().mockResolvedValue({ _sum: { amountVnd: options.reservedSum ?? 0n } }),
      create: vi.fn().mockImplementation(async ({ data }) => ({ id: randomUUID(), ...data })),
    },
  };
  const database = {
    client: {
      refund: {
        findUnique: vi.fn(),
      },
    },
  };
  const refunds = {
    execute: vi.fn().mockResolvedValue(undefined),
  };
  const commission = {
    snapshotFor: vi.fn().mockResolvedValue({
      commissionRuleId: 'rule',
      commissionRatePercent: '10.00',
      platformFee: 35000n,
      workerEarning: 315000n,
    }),
  };
  const outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const inbox = { register: vi.fn(), consume: vi.fn().mockResolvedValue(undefined) };
  const service = new OrderEventsService(
    inbox as never,
    commission as never,
    outbox as never,
    database as never,
    refunds as never,
  );
  return { service, tx: tx as never, txMock: tx, commission, outbox, inbox, database, refunds };
}

const stored = (status = 'pending', extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  orderId,
  customerUserId,
  workerUserId,
  baseAmount: 350000n,
  amount: 350000n,
  platformFee: 35000n,
  workerEarning: 315000n,
  status,
  method: null,
  paidAt: null,
  orderCompletedAt: null,
  ...extra,
});

describe('parseOrderEvent', () => {
  it('accepts exact whole VND and legacy id aliases', () => {
    const parsed = parseOrderEvent({ ...created, customerUserId: undefined, customerId: customerUserId }, 'createdAt');
    expect(parsed).toMatchObject({ orderId, customerUserId, workerUserId, amount: 350000n });
  });

  it('rejects fractional VND, foreign currency and identical parties as permanent', () => {
    expect(() => parseOrderEvent({ ...created, agreedPrice: '350000.50' }, 'createdAt')).toThrow(PermanentInboundError);
    expect(() => parseOrderEvent({ ...created, currency: 'USD' }, 'createdAt')).toThrow(PermanentInboundError);
    expect(() => parseOrderEvent({ ...created, workerUserId: customerUserId }, 'createdAt')).toThrow(PermanentInboundError);
    expect(() => parseOrderEvent({ ...created, orderId: 'nope' }, 'createdAt')).toThrow(PermanentInboundError);
  });
});

describe('OrderEventsService', () => {
  it('persists a zero-fee enabled snapshot and rejects replay with different terms', async () => {
    const terms = { inspectionFeeSnapshot: '0', inspectionPolicyVersion: 'inspection-v1' };
    const fresh = setup();
    await fresh.service.onCreated({ ...created, ...terms }, fresh.tx);
    expect(fresh.txMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', amount: 350000n,
    }) }));
    const existing = setup(stored('pending', { ...terms, inspectionFeeSnapshot: 0n }));
    await expect(existing.service.onCreated({ ...created, ...terms, inspectionFeeSnapshot: '1' }, existing.tx))
      .rejects.toThrow(PermanentInboundError);
    expect(existing.txMock.payment.create).not.toHaveBeenCalled();
  });

  it('registers order lifecycle, inspection, dispute, and extra-cost handlers', () => {
    const { service, inbox } = setup();
    service.onModuleInit();
    expect(inbox.register.mock.calls.map(([type]) => type)).toEqual([
      'order.created',
      'order.completed',
      'order.inspection.resolution_updated',
      'order.cancelled',
      'order.warranty.completed',
      'order.disputed',
      'order.dispute.resolved',
      'order.extra_cost.approved',
      'order.extra_cost.cancelled',
    ]);
  });

  it('pre-creates the payment with baseAmount + commission snapshot and emits payment.pending immediately', async () => {
    const { service, tx, txMock, commission, outbox } = setup(null);
    await service.onCreated(created, tx);
    expect(commission.snapshotFor).toHaveBeenCalledWith(tx, 350000n, new Date('2026-11-05T01:00:00.000Z'));
    expect(txMock.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId,
        baseAmount: 350000n,
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        commissionRuleId: 'rule',
      }),
    });
    expect(outbox.enqueue).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        eventType: 'payment.pending',
        payload: expect.objectContaining({
          orderId,
          customerUserId,
          workerUserId,
          amount: '350000',
        }),
      }),
    );
  });

  it('fails closed (retryable) while no commission rule exists', async () => {
    const { service, tx, commission, txMock } = setup(null);
    commission.snapshotFor.mockRejectedValue(new CommissionRuleMissingError());
    await expect(service.onCreated(created, tx)).rejects.toBeInstanceOf(RetryableInboundError);
    expect(txMock.payment.create).not.toHaveBeenCalled();
  });

  it('treats a replayed order.created as a no-op but rejects a contradicting baseAmount', async () => {
    const same = setup(stored());
    await same.service.onCreated(created, same.tx);
    expect(same.txMock.payment.create).not.toHaveBeenCalled();
    expect(same.outbox.enqueue).not.toHaveBeenCalled();

    const different = setup(stored('pending', { baseAmount: 1n, amount: 1n }));
    await expect(different.service.onCreated(created, different.tx)).rejects.toBeInstanceOf(PermanentInboundError);
  });

  it('stamps orderCompletedAt on order.completed for legacy pending payments', async () => {
    const { service, tx, txMock, outbox } = setup(stored());
    await service.onCompleted({ ...created, completedAt: '2026-11-05T02:00:00.000Z' }, tx);
    expect(txMock.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { orderCompletedAt: new Date('2026-11-05T02:00:00.000Z') } }),
    );
    expect(outbox.enqueue).toHaveBeenCalledWith(tx, expect.objectContaining({ eventType: 'payment.pending' }));

    const again = setup(stored('pending', { orderCompletedAt: new Date() }));
    await again.service.onCompleted({ ...created, completedAt: new Date().toISOString() }, again.tx);
    expect(again.outbox.enqueue).not.toHaveBeenCalled();
  });

  it('waits (retryable) when order.completed arrives before order.created', async () => {
    const { service, tx } = setup(null);
    await expect(service.onCompleted(created, tx)).rejects.toBeInstanceOf(RetryableInboundError);
  });

  it('cancels open pending/failed payments using compare-and-set', async () => {
    const open = setup(stored('pending'));
    await open.service.onCancelled(created, open.tx);
    expect(open.txMock.payment.updateMany).toHaveBeenCalledWith({
      where: { id: expect.any(String), status: { in: ['pending', 'failed'] } },
      data: { status: 'cancelled' },
    });
    expect(open.outbox.enqueue).toHaveBeenCalledWith(
      open.tx,
      expect.objectContaining({ eventType: 'payment.cancelled' }),
    );

    const inFlight = setup(stored('processing'));
    await expect(inFlight.service.onCancelled(created, inFlight.tx)).rejects.toBeInstanceOf(RetryableInboundError);
  });

  it('creates an approved 100% escrow Refund on order.cancelled when point payment is succeeded and settlement is pending', async () => {
    const payment = stored('succeeded', { method: 'point', paidAt: new Date('2026-11-05T01:05:00.000Z') });
    const h = setup(payment, {
      settlement: { id: randomUUID(), paymentId: payment.id, status: 'pending', grossAmount: 350000n },
    });

    await h.service.onCancelled({ ...created, cancelledAt: '2026-11-05T01:10:00.000Z' }, h.tx);

    expect(h.txMock.refund.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paymentId: payment.id,
        amountVnd: 350000n,
        idempotencyKey: `cancel:${orderId}`,
        status: 'needs_review',
        approvedAt: expect.any(Date),
        approvedByUserId: '00000000-0000-0000-0000-000000000000',
        reason: 'Order cancelled before work started',
      }),
    });
    expect(h.txMock.payment.updateMany).not.toHaveBeenCalled();
  });

  it('does not run generic full refund for an inspection cancellation before T07', async () => {
    const h = setup(stored('succeeded', { method: 'point', inspectionPolicyVersion: 'inspection-v1', inspectionFeeSnapshot: 50000n }), {
      settlement: { id: randomUUID(), status: 'pending', grossAmount: 350000n },
    });
    await expect(h.service.onCancelled({ ...created, inspectionDisposition: 'valid_inspection_fee' }, h.tx)).rejects.toBeInstanceOf(RetryableInboundError);
    expect(h.txMock.refund.create).not.toHaveBeenCalled();
  });

  it('is idempotent on replayed order.cancelled and ignores already-settled payments', async () => {
    const payment = stored('succeeded', { method: 'point' });
    const replayed = setup(payment, {
      settlement: { id: randomUUID(), paymentId: payment.id, status: 'pending' },
      existingRefund: { id: 'ref-existing', idempotencyKey: `cancel:${orderId}`, status: 'needs_review' },
    });
    await replayed.service.onCancelled(created, replayed.tx);
    expect(replayed.txMock.refund.create).not.toHaveBeenCalled();

    const alreadySettled = setup(payment, {
      settlement: { id: randomUUID(), paymentId: payment.id, status: 'settled' },
    });
    await alreadySettled.service.onCancelled(created, alreadySettled.tx);
    expect(alreadySettled.txMock.refund.create).not.toHaveBeenCalled();
  });

  it('triggers refunds.execute after order.cancelled inbox commit and tolerates transient wallet errors', async () => {
    const h = setup();
    const refundId = randomUUID();
    h.database.client.refund.findUnique.mockResolvedValue({
      id: refundId,
      idempotencyKey: `cancel:${orderId}`,
      status: 'needs_review',
    });
    const consumer = new OrderEventsConsumer(h.inbox as never, undefined, h.service);
    const envelope = {
      eventId: randomUUID(),
      eventType: 'order.cancelled',
      data: { orderId, customerUserId, workerUserId },
    };

    await consumer.cancelled(envelope, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.cancelled', envelope, {});
    expect(h.refunds.execute).toHaveBeenCalledWith(refundId);

    h.refunds.execute.mockRejectedValueOnce(new Error('wallet busy'));
    await expect(consumer.cancelled(envelope, {})).resolves.toBeUndefined();
  });

  it('starts the 36h settlement timer on order.completed for upfront succeeded payments without re-emitting payment.pending, accepting finalTotalAmount', async () => {
    const payment = stored('succeeded', {
      method: 'point',
      baseAmount: 350000n,
      amount: 400000n,
      paidAt: new Date('2026-11-05T01:05:00.000Z'),
    });
    const h = setup(payment, {
      settlement: { id: randomUUID(), paymentId: payment.id, status: 'pending', releaseAt: null },
    });
    const completedAt = '2026-11-05T10:00:00.000Z';

    await h.service.onCompleted(
      { ...created, agreedPrice: '350000.00', finalTotalAmount: '400000.00', completedAt },
      h.tx,
    );

    expect(h.txMock.payment.update).toHaveBeenCalledWith({
      where: { id: payment.id },
      data: { orderCompletedAt: new Date(completedAt) },
    });
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: payment.id, status: 'pending' },
      data: {
        releaseAt: new Date(new Date(completedAt).getTime() + 36 * 60 * 60 * 1000),
        disputeFrozenAt: null,
      },
    });
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
  });

  it('freezes pending settlement on order.disputed, unfreezes on dismiss, clears releaseAt on rework, and restarts 36h on order.warranty.completed', async () => {
    const payment = stored('succeeded', {
      method: 'point',
      orderCompletedAt: new Date('2026-11-05T10:00:00.000Z'),
    });
    const settlement = {
      id: randomUUID(),
      paymentId: payment.id,
      status: 'pending',
      releaseAt: new Date('2026-11-06T22:00:00.000Z'),
      disputeFrozenAt: null,
    };
    const h = setup(payment, { settlement });

    const disputedAt = '2026-11-05T14:00:00.000Z';
    await h.service.onDisputed(
      { orderId, customerUserId, workerUserId, disputedAt },
      h.tx,
    );
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: payment.id, status: { in: ['pending', 'processing'] } },
      data: { disputeFrozenAt: new Date(disputedAt) },
    });
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenLastCalledWith({
      where: {
        paymentId: payment.id,
        status: { in: ['pending', 'processing'] },
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: expect.any(Date) } }],
      },
      data: { nextRetryAt: expect.any(Date) },
    });

    await h.service.onDisputeResolved(
      { orderId, customerUserId, workerUserId, action: 'dismiss', resolvedAt: '2026-11-06T01:00:00.000Z' },
      h.tx,
    );
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: payment.id, status: { in: ['pending', 'processing'] } },
      data: { disputeFrozenAt: null },
    });

    await h.service.onDisputeResolved(
      { orderId, customerUserId, workerUserId, action: 'rework', resolvedAt: '2026-11-06T02:00:00.000Z' },
      h.tx,
    );
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: payment.id, status: { in: ['pending', 'processing'] } },
      data: { disputeFrozenAt: expect.any(Date), releaseAt: null },
    });

    const warrantyCompletedAt = '2026-11-07T08:00:00.000Z';
    await h.service.onWarrantyCompleted(
      { ...created, completedAt: warrantyCompletedAt },
      h.tx,
    );
    expect(h.txMock.payment.update).toHaveBeenCalledWith({
      where: { id: payment.id },
      data: { orderCompletedAt: new Date(warrantyCompletedAt) },
    });
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: payment.id, status: { in: ['pending', 'processing'] } },
      data: {
        disputeFrozenAt: null,
        releaseAt: new Date(new Date(warrantyCompletedAt).getTime() + 36 * 60 * 60 * 1000),
      },
    });
    expect(h.txMock.paymentSettlement.updateMany).toHaveBeenLastCalledWith({
      where: {
        paymentId: payment.id,
        status: { in: ['pending', 'processing'] },
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: expect.any(Date) } }],
      },
      data: { nextRetryAt: expect.any(Date) },
    });

    const consumer = new OrderEventsConsumer(h.inbox as never, undefined, h.service);
    await consumer.warrantyCompleted({ eventId: 'e1' }, {});
    await consumer.disputed({ eventId: 'e2' }, {});
    await consumer.disputeResolved({ eventId: 'e3' }, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.warranty.completed', { eventId: 'e1' }, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.disputed', { eventId: 'e2' }, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.dispute.resolved', { eventId: 'e3' }, {});
  });

  it('never overwrites leaseToken, leaseExpiresAt, or active nextRetryAt when settlement events arrive mid-lease (PR #116 P1 #09)', async () => {
    const payment = stored('succeeded', {
      method: 'point',
      orderCompletedAt: new Date('2026-11-05T10:00:00.000Z'),
    });
    const activeLeaseToken = randomUUID();
    const activeLeaseExpiresAt = new Date(Date.now() + 30_000);
    const activeNextRetryAt = new Date(Date.now() + 30_000);
    const settlement: Record<string, any> = {
      id: randomUUID(),
      paymentId: payment.id,
      status: 'pending',
      releaseAt: new Date('2026-11-06T22:00:00.000Z'),
      disputeFrozenAt: null,
      leaseToken: activeLeaseToken,
      leaseExpiresAt: activeLeaseExpiresAt,
      nextRetryAt: activeNextRetryAt,
    };
    const h = setup(payment, { settlement });
    h.txMock.paymentSettlement.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (where.status?.in && !where.status.in.includes(settlement.status)) return { count: 0 };
      if (Array.isArray(where.OR)) {
        const canWake = where.OR.some((branch: any) => {
          if (branch.leaseExpiresAt === null) return settlement.leaseExpiresAt === null;
          if (branch.leaseExpiresAt?.lte instanceof Date) {
            return (
              settlement.leaseExpiresAt instanceof Date &&
              settlement.leaseExpiresAt.getTime() <= branch.leaseExpiresAt.lte.getTime()
            );
          }
          return false;
        });
        if (!canWake) return { count: 0 };
      }
      Object.assign(settlement, data);
      return { count: 1 };
    });

    await h.service.onDisputed(
      { orderId, customerUserId, workerUserId, disputedAt: '2026-11-06T23:00:00.000Z' },
      h.tx,
    );
    expect(settlement.disputeFrozenAt).toEqual(new Date('2026-11-06T23:00:00.000Z'));
    expect(settlement.leaseToken).toBe(activeLeaseToken);
    expect(settlement.leaseExpiresAt).toEqual(activeLeaseExpiresAt);
    expect(settlement.nextRetryAt).toEqual(activeNextRetryAt);

    await h.service.onDisputeResolved(
      { orderId, customerUserId, workerUserId, action: 'dismiss', resolvedAt: '2026-11-06T23:05:00.000Z' },
      h.tx,
    );
    expect(settlement.disputeFrozenAt).toBeNull();
    expect(settlement.leaseToken).toBe(activeLeaseToken);
    expect(settlement.nextRetryAt).toEqual(activeNextRetryAt);

    // Once active worker clears lease, subsequent wakeup resets nextRetryAt cleanly.
    settlement.leaseToken = null;
    settlement.leaseExpiresAt = null;
    await h.service.onWarrantyCompleted(
      { ...created, completedAt: '2026-11-07T08:00:00.000Z' },
      h.tx,
    );
    expect(settlement.leaseToken).toBeNull();
    expect(settlement.nextRetryAt.getTime()).not.toBe(activeNextRetryAt.getTime());
  });

  it('registers PaymentExtraCharge on order.extra_cost.approved without overwriting already paid charges, and cancels pending/failed charges on order.extra_cost.cancelled', async () => {
    const extraCostId = randomUUID();
    const payment = stored('succeeded', { method: 'point', paidAt: new Date('2026-11-05T01:05:00.000Z') });
    const h = setup(payment);

    await h.service.onExtraCostApproved(
      {
        orderId,
        extraCostId,
        customerUserId,
        workerUserId,
        amount: '150000.00',
        approvedAt: '2026-11-05T03:00:00.000Z',
      },
      h.tx,
    );

    expect(h.txMock.paymentExtraCharge.upsert).toHaveBeenCalledWith({
      where: { extraCostId },
      create: {
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 150000n,
        status: 'pending',
      },
      update: {},
    });

    // Delayed event arriving after synchronous HTTP payment already succeeded must be a safe no-op
    const alreadyPaid = setup(payment, {
      extraCharge: {
        id: randomUUID(),
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 150000n,
        status: 'succeeded',
      },
    });
    await alreadyPaid.service.onExtraCostApproved(
      { orderId, extraCostId, customerUserId, workerUserId, amount: '150000' },
      alreadyPaid.tx,
    );
    expect(alreadyPaid.txMock.paymentExtraCharge.upsert).not.toHaveBeenCalled();

    // Contradicting amount on existing extra charge throws PermanentInboundError
    await expect(
      alreadyPaid.service.onExtraCostApproved(
        { orderId, extraCostId, customerUserId, workerUserId, amount: '200000' },
        alreadyPaid.tx,
      ),
    ).rejects.toBeInstanceOf(PermanentInboundError);

    // Cancelling a pending or failed extra charge updates status to 'cancelled'
    const chargeId = randomUUID();
    const cancellable = setup(payment, {
      extraCharge: {
        id: chargeId,
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 150000n,
        status: 'failed',
      },
    });
    await cancellable.service.onExtraCostCancelled({ orderId, extraCostId }, cancellable.tx);
    expect(cancellable.txMock.paymentExtraCharge.update).toHaveBeenCalledWith({
      where: { id: chargeId },
      data: { status: 'cancelled' },
    });

    // Defer cancellation if extra charge attempt is currently processing
    const inFlight = setup(payment, {
      extraCharge: {
        id: chargeId,
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 150000n,
        status: 'processing',
      },
    });
    await expect(
      inFlight.service.onExtraCostCancelled({ orderId, extraCostId }, inFlight.tx),
    ).rejects.toBeInstanceOf(RetryableInboundError);

    const consumer = new OrderEventsConsumer(h.inbox as never, undefined, h.service);
    await consumer.extraCostApproved({ eventId: 'ec-1' }, {});
    await consumer.extraCostCancelled({ eventId: 'ec-2' }, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.extra_cost.approved', { eventId: 'ec-1' }, {});
    expect(h.inbox.consume).toHaveBeenCalledWith('order.extra_cost.cancelled', { eventId: 'ec-2' }, {});
  });

  it('persists a cancelled tombstone when order.extra_cost.cancelled arrives before approved and prevents resurrection on delayed approved / replays (PR #116 P2 #06)', async () => {
    const extraCostId = randomUUID();
    const payment = stored('succeeded', { method: 'point', paidAt: new Date('2026-12-01T01:00:00.000Z') });
    const h = setup(payment);

    // 1. Out-of-order cancelled arrives BEFORE approved (no extraCharge row exists yet)
    await h.service.onExtraCostCancelled(
      { orderId, extraCostId, amount: '120000.00' },
      h.tx,
    );
    expect(h.txMock.paymentExtraCharge.upsert).toHaveBeenCalledWith({
      where: { extraCostId },
      create: {
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 120000n,
        status: 'cancelled',
        failureReason: 'CANCELLED_BEFORE_APPROVAL',
      },
      update: {},
    });

    // 2. Delayed approved arrives AFTER tombstone -> MUST NOT resurrect to pending!
    const withTombstone = setup(payment, {
      extraCharge: {
        id: randomUUID(),
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 120000n,
        status: 'cancelled',
        failureReason: 'CANCELLED_BEFORE_APPROVAL',
      },
    });
    await withTombstone.service.onExtraCostApproved(
      { orderId, extraCostId, customerUserId, workerUserId, amount: '120000.00' },
      withTombstone.tx,
    );
    expect(withTombstone.txMock.paymentExtraCharge.upsert).not.toHaveBeenCalled();
    expect(withTombstone.txMock.paymentExtraCharge.update).not.toHaveBeenCalled();

    // 3. Duplicate cancelled replay on tombstone -> idempotent no-op
    await withTombstone.service.onExtraCostCancelled(
      { orderId, extraCostId, amount: '120000.00' },
      withTombstone.tx,
    );
    expect(withTombstone.txMock.paymentExtraCharge.update).not.toHaveBeenCalled();

    // 4. Out-of-order cancelled without amount -> records unknown-amount tombstone, then delayed approved backfills amount while staying cancelled
    const unknownAmtChargeId = randomUUID();
    const withUnknownAmt = setup(payment, {
      extraCharge: {
        id: unknownAmtChargeId,
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 1n,
        status: 'cancelled',
        failureReason: 'CANCELLED_BEFORE_APPROVAL_UNKNOWN_AMOUNT',
      },
    });
    await withUnknownAmt.service.onExtraCostApproved(
      { orderId, extraCostId, customerUserId, workerUserId, amount: '120000' },
      withUnknownAmt.tx,
    );
    expect(withUnknownAmt.txMock.paymentExtraCharge.update).toHaveBeenCalledWith({
      where: { id: unknownAmtChargeId },
      data: { amount: 120000n, failureReason: 'CANCELLED_BEFORE_APPROVAL' },
    });
  });

  it('triggers compensation refund and reverts unsettled totals if order.extra_cost.cancelled arrives for an already succeeded charge (PR #116 P1 #02)', async () => {
    const extraCostId = randomUUID();
    const chargeId = randomUUID();
    const payment = stored('succeeded', {
      method: 'point',
      baseAmount: 350000n,
      amount: 450000n,
      platformFee: 45000n,
      workerEarning: 405000n,
      paidAt: new Date('2026-12-01T01:00:00.000Z'),
    });
    const h = setup(payment, {
      settlement: { id: randomUUID(), paymentId: payment.id, status: 'pending', grossAmount: 450000n },
      extraCharge: {
        id: chargeId,
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: 100000n,
        status: 'succeeded',
      },
    });

    await h.service.onExtraCostCancelled({ orderId, extraCostId, amount: '100000' }, h.tx);

    expect(h.txMock.paymentExtraCharge.update).toHaveBeenCalledWith({
      where: { id: chargeId },
      data: expect.objectContaining({ status: 'cancelled' }),
    });
    expect(h.txMock.payment.update).toHaveBeenCalledWith({
      where: { id: payment.id },
      data: {
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
      },
    });
    expect(h.txMock.refund.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paymentId: payment.id,
        amountVnd: 100000n,
        idempotencyKey: `extra-cost-comp:${extraCostId}`,
        isExtraCostCompensation: true,
        status: 'needs_review',
      }),
    });
  });

  it('persists paymentFlow on order.created and uses 0ms hold window on order.completed for legacy_postpaid orders (PR #116 P1 #01)', async () => {
    const hCreate = setup(null);
    await hCreate.service.onCreated({ ...created, paymentFlow: 'legacy_postpaid' }, hCreate.tx);
    expect(hCreate.txMock.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId,
        paymentFlow: 'legacy_postpaid',
      }),
    });

    const completedAt = '2026-12-02T09:00:00.000Z';
    const legacyPayment = stored('succeeded', {
      method: 'point',
      paymentFlow: 'legacy_postpaid',
    });
    const hComp = setup(legacyPayment);
    await hComp.service.onCompleted({ ...created, completedAt }, hComp.tx);
    expect(hComp.txMock.paymentSettlement.updateMany).toHaveBeenCalledWith({
      where: { paymentId: legacyPayment.id, status: 'pending' },
      data: {
        releaseAt: new Date(completedAt),
        disputeFrozenAt: null,
      },
    });
  });
});
