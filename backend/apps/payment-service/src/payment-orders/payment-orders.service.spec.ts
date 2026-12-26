import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PaymentOrdersService } from './payment-orders.service.js';

const customerId = randomUUID();
const workerId = randomUUID();
const orderId = randomUUID();

const eligible = (overrides: Record<string, unknown> = {}) => ({
  orderId,
  customerUserId: customerId,
  workerUserId: workerId,
  status: 'created',
  paymentState: 'unpaid',
  amount: 100000n,
  currency: 'VND' as const,
  isEligibleForPayment: true,
  isEligibleForSettlement: false,
  hasOpenDispute: false,
  settlementEligibleAt: null,
  completedAt: null,
  ...overrides,
});

function build(initial: Partial<Record<string, unknown>> = {}) {
  const state = {
    payment: {
      id: randomUUID(),
      orderId,
      customerUserId: customerId,
      workerUserId: workerId,
      baseAmount: 100000n,
      amount: 100000n,
      platformFee: 10000n,
      workerEarning: 90000n,
      status: 'pending',
      method: 'point',
      orderCompletedAt: null,
      ...initial,
    } as Record<string, any>,
    attempts: [] as Array<Record<string, any>>,
    settlement: null as Record<string, any> | null,
  };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    payment: {
      findUnique: vi.fn(async () => state.payment),
      update: vi.fn(async ({ data }) => Object.assign(state.payment, data)),
    },
    paymentAttempt: {
      aggregate: vi.fn(async () => ({ _max: { attemptNo: state.attempts.length || null } })),
      create: vi.fn(async ({ data }) => {
        const attempt = { id: randomUUID(), ...data };
        state.attempts.push(attempt);
        return attempt;
      }),
      findFirst: vi.fn(async () => state.attempts.find((a) => a.status === 'processing') ?? null),
      findUnique: vi.fn(async ({ where }) => state.attempts.find((a) => a.id === where.id) ?? null),
      update: vi.fn(async ({ where, data }) => Object.assign(state.attempts.find((a) => a.id === where.id)!, data)),
    },
    paymentSettlement: {
      create: vi.fn(async ({ data }) => {
        state.settlement = { id: randomUUID(), ...data };
        return state.settlement;
      }),
      upsert: vi.fn(async ({ create, update }) => {
        state.settlement = state.settlement
          ? Object.assign(state.settlement, update)
          : { id: randomUUID(), ...create };
        return state.settlement;
      }),
      updateMany: vi.fn(),
    },
    commissionReceivable: { create: vi.fn(), updateMany: vi.fn() },
  };
  const database = {
    client: {
      $transaction: (cb: (t: typeof tx) => unknown) => cb(tx),
      commissionReceivable: { findUnique: vi.fn(), findMany: vi.fn() },
      paymentAttempt: { findMany: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      payment: { findUnique: vi.fn(async () => state.payment) },
    },
  };
  const orders = { getEligibility: vi.fn().mockResolvedValue(eligible()) };
  const wallet = { debitPayment: vi.fn(), getOperation: vi.fn(), collectCommission: vi.fn() };
  const outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const query = { findById: vi.fn(async () => ({ id: state.payment.id, status: state.payment.status })) };
  const service = new PaymentOrdersService(
    database as never,
    orders as never,
    wallet as never,
    outbox as never,
    query as never,
  );
  return { service, state, tx, database, orders, wallet, outbox, query };
}

describe('PaymentOrdersService.open', () => {
  it('rejects an enabled checkout without acknowledgement even if the Order payable flag is true', async () => {
    const h = build({ inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1' });
    h.orders.getEligibility.mockResolvedValue(eligible({
      inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: false,
    }));
    await expect(h.service.open(customerId, { orderId, method: 'point' })).rejects.toMatchObject({
      status: 409, response: { code: 'INSPECTION_ACK_REQUIRED' },
    });
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('rejects cash method with 409 Conflict for upfront payment policy', async () => {
    const { service, tx, wallet } = build({ method: null });
    await expect(service.open(customerId, { orderId, method: 'cash' })).rejects.toMatchObject({
      status: 409,
    });
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('replays idempotently after Order is paid with point without creating a charge or allowing cash', async () => {
    const h = build({ status: 'succeeded', method: 'point' });
    h.orders.getEligibility.mockResolvedValue(eligible({ paymentState: 'paid', isEligibleForPayment: false }));
    await expect(h.service.open(customerId, { orderId, method: 'point' })).resolves.toMatchObject({
      status: 'succeeded',
    });
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    expect(h.tx.payment.update).not.toHaveBeenCalled();
    await expect(h.service.open(customerId, { orderId, method: 'cash' })).rejects.toMatchObject({ status: 409 });
  });

  it('hides payments from users other than the order customer', async () => {
    const { service } = build();
    await expect(service.open(randomUUID(), { orderId, method: 'point' })).rejects.toMatchObject({ status: 404 });
  });

  it('rejects orders that are not eligible for upfront payment or whose amount differs from the snapshot', async () => {
    const cancelled = build();
    cancelled.orders.getEligibility.mockResolvedValue(
      eligible({ status: 'cancelled', isEligibleForPayment: false }),
    );
    await expect(cancelled.service.open(customerId, { orderId, method: 'point' })).rejects.toMatchObject({
      status: 409,
    });

    const mismatch = build();
    mismatch.orders.getEligibility.mockResolvedValue(eligible({ amount: 99999n }));
    await expect(mismatch.service.open(customerId, { orderId, method: 'point' })).rejects.toMatchObject({
      status: 409,
    });
  });

  it.each(['created', 'confirmed'])(
    'opens point payment immediately when order status is %s and orderCompletedAt is null without stamping completion',
    async (orderStatus) => {
      const { service, orders, tx, wallet, state, outbox } = build({
        method: null,
        orderCompletedAt: null,
      });
      orders.getEligibility.mockResolvedValue(eligible({ status: orderStatus }));
      await service.open(customerId, { orderId, method: 'point' });
      expect(state.payment.method).toBe('point');
      expect(state.payment.orderCompletedAt).toBeNull();
      expect(tx.paymentAttempt.create).not.toHaveBeenCalled();
      expect(wallet.debitPayment).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    },
  );

  it('does not change the method when the displayed amount is stale', async () => {
    const { service, tx, state, outbox } = build({ method: null, orderCompletedAt: null });
    await expect(
      service.open(customerId, { orderId, method: 'point', expectedAmount: '99999' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(state.payment.method).toBeNull();
    expect(state.payment.orderCompletedAt).toBeNull();
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(outbox.enqueue).not.toHaveBeenCalled();

    await service.open(customerId, { orderId, method: 'point', expectedAmount: '100000' });
    expect(state.payment.method).toBe('point');
  });

  it('cannot open a payment when its price differs from the official Order, even if the caller confirms that price', async () => {
    const { service, orders, tx, outbox } = build({ amount: 100000n });
    orders.getEligibility.mockResolvedValue({ ...eligible(), amount: 150000n });
    await expect(
      service.open(customerId, { orderId, method: 'point', expectedAmount: '100000' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('refuses to open while the payment is processing or cancelled', async () => {
    const processing = build({ status: 'processing', method: 'point' });
    await expect(processing.service.open(customerId, { orderId, method: 'point' })).rejects.toMatchObject({
      status: 409,
    });

    const cancelled = build({ status: 'cancelled', method: 'point' });
    await expect(cancelled.service.open(customerId, { orderId, method: 'point' })).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('PaymentOrdersService.confirmCash (legacy historical receivables)', () => {
  it('only the order worker can confirm and records receivable without crediting the worker', async () => {
    const { service, state, tx, outbox, wallet, database } = build({
      method: 'cash',
      orderCompletedAt: new Date('2026-11-01T00:00:00Z'),
    });
    await expect(service.confirmCash(customerId, state.payment.id)).rejects.toMatchObject({ status: 404 });

    database.client.commissionReceivable.findUnique.mockResolvedValue(null);
    await service.confirmCash(workerId, state.payment.id);
    expect(state.payment.status).toBe('succeeded');
    expect(state.payment.cashConfirmedByUserId).toBe(workerId);
    expect(tx.paymentSettlement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'receivable' }),
    });
    expect(tx.commissionReceivable.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ amountDue: 10000n }),
    });
    expect(outbox.enqueue).toHaveBeenCalledWith(tx, expect.objectContaining({ eventType: 'payment.succeeded' }));
    expect(wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('is idempotent once succeeded and rejects non-cash or unopened payments', async () => {
    const done = build({
      method: 'cash',
      status: 'succeeded',
      orderCompletedAt: new Date('2026-11-01T00:00:00Z'),
    });
    await done.service.confirmCash(workerId, done.state.payment.id);
    expect(done.tx.paymentAttempt.create).not.toHaveBeenCalled();

    const point = build({ method: 'point', orderCompletedAt: new Date('2026-11-01T00:00:00Z') });
    await expect(point.service.confirmCash(workerId, point.state.payment.id)).rejects.toMatchObject({ status: 409 });

    const unopened = build({ method: 'cash', orderCompletedAt: null });
    await expect(unopened.service.confirmCash(workerId, unopened.state.payment.id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('keeps the commission due when Wallet cannot collect it', async () => {
    const { service, wallet, database } = build();
    database.client.commissionReceivable.findUnique.mockResolvedValue({
      status: 'due',
      amountDue: 10000n,
      amountCollected: 0n,
      workerUserId: workerId,
    });
    wallet.collectCommission.mockResolvedValue({ outcome: 'rejected', status: 409, message: 'Insufficient' });
    await expect(service.collectCommission('p')).resolves.toBe('pending');
    wallet.collectCommission.mockResolvedValue({ outcome: 'ok', status: 200, data: {} });
    await expect(service.collectCommission('p')).resolves.toBe('collected');
    expect(wallet.collectCommission).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: '10000', idempotencyKey: 'p' }),
    );
  });
});

describe('PaymentOrdersService.payWithPoints', () => {
  it.each([
    ['unacknowledged', { inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: false }],
    ['different fee', { inspectionFeeSnapshot: 10000n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: true }],
    ['different policy', { inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v2', inspectionAcknowledged: true }],
    ['different base price', { inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: true, amount: 100001n }],
    ['different worker', { inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: true, workerUserId: randomUUID() }],
    ['missing terms', {}],
  ] as const)('never debits with %s', async (_label, terms) => {
    const h = build({ inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1' });
    h.orders.getEligibility.mockResolvedValue(eligible(terms));
    await expect(h.service.payWithPoints(customerId, h.state.payment.id)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.paymentAttempt.create).not.toHaveBeenCalled();
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('does not create an inspection payment attempt if cancellation wins the payment lock', async () => {
    const terms = { inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1' };
    const h = build(terms);
    h.orders.getEligibility.mockResolvedValue(eligible({ ...terms, inspectionAcknowledged: true }));
    h.tx.payment.findUnique.mockImplementationOnce(async () => ({ ...h.state.payment, status: 'cancelled' }));
    await expect(h.service.payWithPoints(customerId, h.state.payment.id)).rejects.toMatchObject({ status: 409 });
    expect(h.tx.paymentAttempt.create).not.toHaveBeenCalled();
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('debits the full agreed price after acknowledgement of a zero-fee inspection', async () => {
    const h = build({ inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1' });
    h.orders.getEligibility.mockResolvedValue(eligible({
      inspectionFeeSnapshot: 0n, inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: true,
    }));
    h.wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });
    await h.service.payWithPoints(customerId, h.state.payment.id);
    expect(h.wallet.debitPayment).toHaveBeenCalledWith(customerId, expect.objectContaining({ grossAmount: '100000' }));
  });

  it.each(['created', 'confirmed'])(
    'debits into escrow when order is %s (orderCompletedAt = null) and creates pending PaymentSettlement',
    async (orderStatus) => {
      const { service, state, orders, wallet, outbox, tx } = build({ orderCompletedAt: null });
      orders.getEligibility.mockResolvedValue(eligible({ status: orderStatus }));
      wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });

      await service.payWithPoints(customerId, state.payment.id);

      expect(orders.getEligibility).toHaveBeenCalledWith(orderId);
      expect(wallet.debitPayment).toHaveBeenCalledWith(
        customerId,
        expect.objectContaining({
          paymentId: state.payment.id,
          attemptId: state.attempts[0].id,
          grossAmount: '100000',
          workerEarning: '90000',
          platformFee: '10000',
        }),
      );
      expect(state.payment.status).toBe('succeeded');
      expect(state.attempts[0].status).toBe('succeeded');
      expect(tx.paymentSettlement.upsert).toHaveBeenCalledWith({
        where: { paymentId: state.payment.id },
        create: expect.objectContaining({
          paymentId: state.payment.id,
          status: 'pending',
          settledAt: null,
          releaseAt: null,
          grossAmount: 100000n,
          platformFee: 10000n,
          workerEarning: 90000n,
        }),
        update: expect.objectContaining({
          status: 'pending',
          settledAt: null,
          releaseAt: null,
        }),
      });
      expect(state.settlement).toMatchObject({
        status: 'pending',
        settledAt: null,
        releaseAt: null,
      });
      expect(outbox.enqueue).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ eventType: 'payment.succeeded' }),
      );
    },
  );

  it('rejects opening a new point payment attempt when Order reports isEligibleForPayment = false (e.g. just cancelled)', async () => {
    const { service, state, orders, wallet, tx } = build({ orderCompletedAt: null });
    orders.getEligibility.mockResolvedValue(
      eligible({ status: 'cancelled', isEligibleForPayment: false }),
    );

    await expect(service.payWithPoints(customerId, state.payment.id)).rejects.toMatchObject({ status: 409 });
    expect(tx.paymentAttempt.create).not.toHaveBeenCalled();
    expect(wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('marks the payment failed on a persisted Wallet failed operation and allows a later new attempt', async () => {
    const { service, state, wallet, outbox } = build({ orderCompletedAt: null });
    wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'failed' } });
    await service.payWithPoints(customerId, state.payment.id);
    expect(state.payment.status).toBe('failed');
    expect(outbox.enqueue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'payment.failed' }));

    wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });
    await service.payWithPoints(customerId, state.payment.id);
    expect(state.attempts).toHaveLength(2);
    expect(state.payment.status).toBe('succeeded');
  });

  it.each([400, 404, 409, 422])('keeps HTTP %s processing and reuses the attempt after lookup misses', async (status) => {
    const { service, state, wallet } = build({ orderCompletedAt: null });
    wallet.debitPayment.mockResolvedValue({ outcome: 'rejected', status, message: 'unproven refusal' });
    wallet.getOperation.mockResolvedValue({ outcome: 'missing' });
    await service.payWithPoints(customerId, state.payment.id);
    const attemptId = state.attempts[0].id;
    await service.payWithPoints(customerId, state.payment.id);
    expect(state.payment.status).toBe('processing');
    expect(state.attempts).toHaveLength(1);
    expect(wallet.debitPayment).toHaveBeenLastCalledWith(customerId, expect.objectContaining({ attemptId }));
  });

  it('never creates a new attempt or fails the payment when the outcome is unknown', async () => {
    const { service, state, wallet } = build({ orderCompletedAt: null });
    wallet.debitPayment.mockResolvedValue({ outcome: 'unknown', message: 'timeout' });
    wallet.getOperation.mockResolvedValue({ outcome: 'missing' });
    await service.payWithPoints(customerId, state.payment.id);
    expect(state.payment.status).toBe('processing');
    const firstAttemptId = state.attempts[0].id;

    wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });
    await service.payWithPoints(customerId, state.payment.id);
    expect(state.attempts).toHaveLength(1);
    expect(wallet.debitPayment).toHaveBeenLastCalledWith(customerId, expect.objectContaining({ attemptId: firstAttemptId }));
    expect(state.payment.status).toBe('succeeded');
  });

  it('resolves an unknown debit by looking the operation up before giving up', async () => {
    const { service, state, wallet } = build({ orderCompletedAt: null });
    wallet.debitPayment.mockResolvedValue({ outcome: 'unknown', message: 'timeout' });
    wallet.getOperation.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });
    await service.payWithPoints(customerId, state.payment.id);
    expect(wallet.getOperation).toHaveBeenCalledWith(`${state.payment.id}:${state.attempts[0].id}`);
    expect(state.payment.status).toBe('succeeded');
  });

  it('fails closed for other customers, non-point payments and zero worker earnings', async () => {
    const { service, state } = build({ orderCompletedAt: null });
    await expect(service.payWithPoints(randomUUID(), state.payment.id)).rejects.toMatchObject({ status: 404 });

    const cash = build({ method: 'cash', orderCompletedAt: null });
    await expect(cash.service.payWithPoints(customerId, cash.state.payment.id)).rejects.toMatchObject({ status: 409 });

    const zero = build({ workerEarning: 0n, platformFee: 100000n, orderCompletedAt: null });
    await expect(zero.service.payWithPoints(customerId, zero.state.payment.id)).rejects.toMatchObject({ status: 409 });
    expect(zero.wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('does not touch Wallet again for an already succeeded point payment', async () => {
    const { service, state, wallet, orders } = build({ status: 'succeeded', orderCompletedAt: null });
    await service.payWithPoints(customerId, state.payment.id);
    expect(orders.getEligibility).not.toHaveBeenCalled();
    expect(wallet.debitPayment).not.toHaveBeenCalled();
  });
});

describe('PaymentOrdersService reconciliation', () => {
  it('re-drives stale processing attempts with the same operation', async () => {
    const { service, state, wallet, database } = build({ status: 'processing', orderCompletedAt: null });
    const attempt = { id: randomUUID(), paymentId: state.payment.id, method: 'point', status: 'processing' };
    state.attempts.push(attempt);
    database.client.paymentAttempt.findMany.mockResolvedValue([attempt]);
    database.client.payment.findUnique.mockResolvedValue(state.payment);
    wallet.debitPayment.mockResolvedValue({ outcome: 'ok', status: 200, data: { status: 'completed' } });
    await expect(service.resumeStaleAttempts(1000)).resolves.toBe(1);
    expect(wallet.debitPayment).toHaveBeenCalledWith(customerId, expect.objectContaining({ attemptId: attempt.id }));
    expect(state.payment.status).toBe('succeeded');
    expect(state.settlement).toMatchObject({ status: 'pending', settledAt: null });
  });

  it('preserves cash payment and immediate (0ms hold) Point release for legacy_postpaid orders (PR #116 P1 #01)', async () => {
    const completedAt = new Date('2026-11-28T10:00:00.000Z');
    const legacyCash = build({
      paymentFlow: 'legacy_postpaid',
      method: null,
      orderCompletedAt: completedAt,
    });
    legacyCash.orders.getEligibility.mockResolvedValue({
      orderId: legacyCash.state.payment.orderId,
      customerUserId: customerId,
      workerUserId: workerId,
      status: 'completed',
      paymentState: 'unpaid',
      paymentFlow: 'legacy_postpaid',
      amount: 100000n,
      currency: 'VND',
      isEligibleForPayment: true,
      isEligibleForSettlement: false,
      hasOpenDispute: false,
      completedAt,
      settlementEligibleAt: completedAt,
    });
    await legacyCash.service.open(customerId, {
      orderId: legacyCash.state.payment.orderId,
      method: 'cash',
    });
    expect(legacyCash.state.payment.method).toBe('cash');

    const legacyPoint = build({
      paymentFlow: 'legacy_postpaid',
      method: 'point',
      orderCompletedAt: completedAt,
    });
    legacyPoint.orders.getEligibility.mockResolvedValue({
      orderId: legacyPoint.state.payment.orderId,
      customerUserId: customerId,
      workerUserId: workerId,
      status: 'completed',
      paymentState: 'unpaid',
      paymentFlow: 'legacy_postpaid',
      amount: 100000n,
      currency: 'VND',
      isEligibleForPayment: true,
      isEligibleForSettlement: false,
      hasOpenDispute: false,
      completedAt,
      settlementEligibleAt: completedAt,
    });
    legacyPoint.wallet.debitPayment.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed' },
    });
    await legacyPoint.service.payWithPoints(customerId, legacyPoint.state.payment.id);
    expect(legacyPoint.state.payment.status).toBe('succeeded');
    expect(legacyPoint.state.settlement).toMatchObject({
      status: 'pending',
      releaseAt: completedAt,
    });
  });
});
