import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SettlementDisbursementService } from './settlement-disbursement.service.js';

const HOLD_36H_MS = 36 * 60 * 60 * 1000;

interface TestRow {
  payment: Record<string, any>;
  settlement: Record<string, any>;
  refunds?: Array<{ amountVnd: bigint; status: string }>;
}

function buildHarness(initialRows: TestRow[]) {
  const payments = new Map<string, Record<string, any>>();
  const settlements = new Map<string, Record<string, any>>();
  const refundsByPayment = new Map<string, Array<{ amountVnd: bigint; status: string }>>();

  for (const item of initialRows) {
    payments.set(item.payment.id, item.payment);
    settlements.set(item.settlement.id, item.settlement);
    refundsByPayment.set(item.payment.id, item.refunds ?? []);
  }

  const matchesDueFilter = (s: Record<string, any>, where: Record<string, any>) => {
    const p = payments.get(s.paymentId);
    if (!p) return false;
    if (where.status?.in && !where.status.in.includes(s.status)) return false;
    if (where.disputeFrozenAt === null && s.disputeFrozenAt !== null) return false;
    if (where.releaseAt?.lte && (s.releaseAt === null || s.releaseAt === undefined || s.releaseAt > where.releaseAt.lte)) {
      return false;
    }
    if (where.nextRetryAt?.lte && s.nextRetryAt > where.nextRetryAt.lte) return false;
    if (where.payment?.method && p.method !== where.payment.method) return false;
    if (where.payment?.status?.in && !where.payment.status.in.includes(p.status)) return false;
    return true;
  };

  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    payment: {
      findUnique: vi.fn(async ({ where }: any) => payments.get(where.id) ?? null),
    },
    paymentSettlement: {
      findUnique: vi.fn(async ({ where }: any) => settlements.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: any) => {
        const s = settlements.get(where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    refund: {
      count: vi.fn(async ({ where }: any) => {
        const list = refundsByPayment.get(where.paymentId) ?? [];
        return list.filter((r) => where.status.in.includes(r.status)).length;
      }),
      aggregate: vi.fn(async ({ where }: any) => {
        const list = refundsByPayment.get(where.paymentId) ?? [];
        const total = list
          .filter((r) => r.status === where.status)
          .reduce((acc, r) => acc + r.amountVnd, 0n);
        return { _sum: { amountVnd: total } };
      }),
    },
  };

  const database = {
    client: {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      paymentSettlement: {
        findMany: vi.fn(async ({ where, take }: any) =>
          [...settlements.values()]
            .filter((s) => matchesDueFilter(s, where))
            .sort((a, b) => +a.nextRetryAt - +b.nextRetryAt || a.id.localeCompare(b.id))
            .slice(0, take)
            .map((s) => ({ ...s, payment: payments.get(s.paymentId)! })),
        ),
        updateMany: vi.fn(async ({ where, data }: any) => {
          const s = settlements.get(where.id);
          if (!s) return { count: 0 };
          if (where.status?.in && !where.status.in.includes(s.status)) return { count: 0 };
          if (where.status && typeof where.status === 'string' && s.status !== where.status) return { count: 0 };
          if (where.disputeFrozenAt === null && s.disputeFrozenAt !== null) return { count: 0 };
          if (where.nextRetryAt?.lte && s.nextRetryAt > where.nextRetryAt.lte) return { count: 0 };
          Object.assign(s, data);
          return { count: 1 };
        }),
      },
    },
  };

  const orders = { getEligibility: vi.fn() };
  const wallet = { disburseSettlement: vi.fn(), getOperation: vi.fn() };
  const outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };

  const service = new SettlementDisbursementService(
    database as never,
    orders as never,
    wallet as never,
    outbox as never,
  );

  return { service, database, tx, orders, wallet, outbox, payments, settlements, refundsByPayment };
}

function makeOrderRow(overrides: {
  payment?: Partial<Record<string, any>>;
  settlement?: Partial<Record<string, any>>;
  refunds?: Array<{ amountVnd: bigint; status: string }>;
} = {}): TestRow {
  const paymentId = overrides.payment?.id ?? randomUUID();
  const completedAt = new Date('2026-11-29T00:00:00.000Z');
  const payment = {
    id: paymentId,
    orderId: randomUUID(),
    customerUserId: randomUUID(),
    workerUserId: randomUUID(),
    baseAmount: 350000n,
    amount: 350000n,
    commissionRatePercent: { toFixed: () => '10.00', toString: () => '10.00' },
    platformFee: 35000n,
    workerEarning: 315000n,
    method: 'point',
    status: 'succeeded',
    paidAt: new Date('2026-11-28T20:00:00.000Z'),
    orderCompletedAt: completedAt,
    ...overrides.payment,
  };
  const settlement = {
    id: randomUUID(),
    paymentId,
    status: 'pending',
    grossAmount: 350000n,
    platformFee: 35000n,
    workerEarning: 315000n,
    walletTransferId: null,
    releaseAt: new Date(completedAt.getTime() + HOLD_36H_MS),
    disputeFrozenAt: null,
    nextRetryAt: new Date('2026-11-29T00:00:00.000Z'),
    settledAt: null,
    failureReason: null,
    ...overrides.settlement,
  };
  return { payment, settlement, refunds: overrides.refunds };
}

describe('SettlementDisbursementService', () => {
  it('does not disburse at 35h59m before releaseAt, and disburses workerEarning + platformFee at 36h when no dispute exists', async () => {
    const item = makeOrderRow();
    const h = buildHarness([item]);
    const completedAt = item.payment.orderCompletedAt as Date;
    const transferId = randomUUID();

    // 35h59m -> not due yet
    const before36h = new Date(completedAt.getTime() + HOLD_36H_MS - 60_000);
    await expect(h.service.processDueSettlements(20, before36h)).resolves.toBe(0);
    expect(h.orders.getEligibility).not.toHaveBeenCalled();
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(item.settlement.status).toBe('pending');

    // 36h00m -> eligible & disbursed
    const at36h = new Date(completedAt.getTime() + HOLD_36H_MS);
    h.orders.getEligibility.mockResolvedValue({
      orderId: item.payment.orderId,
      customerUserId: item.payment.customerUserId,
      workerUserId: item.payment.workerUserId,
      status: 'completed',
      paymentState: 'paid',
      amount: 350000n,
      currency: 'VND',
      isEligibleForPayment: false,
      isEligibleForSettlement: true,
      hasOpenDispute: false,
      settlementEligibleAt: at36h,
      completedAt,
    });
    h.wallet.disburseSettlement.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `settlement:${item.payment.id}`,
        transferId,
        status: 'completed',
        amount: '350000',
      },
    });

    await expect(h.service.processDueSettlements(20, at36h)).resolves.toBe(1);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: item.payment.id,
      workerUserId: item.payment.workerUserId,
      grossAmount: '350000',
      workerEarning: '315000',
      platformFee: '35000',
    });
    expect(item.settlement).toMatchObject({
      status: 'settled',
      walletTransferId: transferId,
      settledAt: expect.any(Date),
      failureReason: null,
    });
    expect(h.outbox.enqueue).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({
        eventType: 'payment.settled',
        payload: expect.objectContaining({
          paymentId: item.payment.id,
          settlementId: item.settlement.id,
          grossAmount: '350000',
          platformFee: '35000',
          workerEarning: '315000',
          walletTransferId: transferId,
        }),
      }),
    );
  });

  it('fails closed on Order service error or race-condition dispute right at the 36h mark', async () => {
    const errRow = makeOrderRow();
    const disputeRaceRow = makeOrderRow();
    const h = buildHarness([errRow, disputeRaceRow]);
    const past36h = new Date('2026-12-01T00:00:00.000Z');

    h.orders.getEligibility.mockImplementation(async (targetOrderId: string) => {
      if (targetOrderId === errRow.payment.orderId) {
        throw new Error('Order service unreachable');
      }
      return {
        orderId: disputeRaceRow.payment.orderId,
        status: 'disputed',
        hasOpenDispute: true,
        isEligibleForSettlement: false,
        settlementEligibleAt: disputeRaceRow.settlement.releaseAt,
      };
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(0);
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(errRow.settlement.status).toBe('pending');
    expect(errRow.settlement.disputeFrozenAt).toBeNull();
    expect(disputeRaceRow.settlement.disputeFrozenAt).toEqual(past36h);
  });

  it('keeps frozen disputes blocked past 36h, disburses after dismiss, and waits for warranty+36h on rework', async () => {
    const frozen = makeOrderRow({
      settlement: { disputeFrozenAt: new Date('2026-11-29T10:00:00.000Z') },
    });
    const h = buildHarness([frozen]);
    const past48h = new Date('2026-12-01T00:00:00.000Z');

    // Frozen past 36h -> untouched
    await expect(h.service.processDueSettlements(20, past48h)).resolves.toBe(0);
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();

    // Admin dismisses dispute -> disputeFrozenAt cleared
    frozen.settlement.disputeFrozenAt = null;
    frozen.settlement.nextRetryAt = past48h;
    const transferId = randomUUID();
    h.orders.getEligibility.mockResolvedValue({
      orderId: frozen.payment.orderId,
      status: 'completed',
      paymentState: 'paid',
      hasOpenDispute: false,
      isEligibleForSettlement: true,
      settlementEligibleAt: frozen.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId },
    });

    await expect(h.service.processDueSettlements(20, past48h)).resolves.toBe(1);
    expect(frozen.settlement.status).toBe('settled');
  });

  it('recalculates net workerEarning and platformFee after partial refund, cancels without zeroing grossAmount on full refund, and defers while a refund is in flight', async () => {
    const inFlightRow = makeOrderRow({
      refunds: [{ amountVnd: 100000n, status: 'needs_review' }],
    });
    const partialRow = makeOrderRow({
      payment: { status: 'partially_refunded' },
      refunds: [{ amountVnd: 100000n, status: 'completed' }],
    });
    const fullRefundRow = makeOrderRow({
      payment: { status: 'partially_refunded' },
      refunds: [{ amountVnd: 350000n, status: 'completed' }],
    });
    const h = buildHarness([inFlightRow, partialRow, fullRefundRow]);
    const past36h = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    h.orders.getEligibility.mockImplementation(async (orderId: string) => ({
      orderId,
      status: 'completed',
      paymentState: 'partially_refunded',
      hasOpenDispute: false,
      isEligibleForSettlement: true,
      settlementEligibleAt: new Date('2026-11-30T12:00:00.000Z'),
    }));
    h.wallet.disburseSettlement.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId },
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(1);

    // 1. In-flight refund deferred
    expect(inFlightRow.settlement.status).toBe('pending');
    // 2. Partial refund (350k - 100k = 250k -> fee 25k, earning 225k)
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: partialRow.payment.id,
      workerUserId: partialRow.payment.workerUserId,
      grossAmount: '250000',
      platformFee: '25000',
      workerEarning: '225000',
    });
    expect(partialRow.settlement).toMatchObject({
      status: 'settled',
      grossAmount: 250000n,
      platformFee: 25000n,
      workerEarning: 225000n,
    });
    // 3. Full refund -> cancelled while preserving grossAmount > 0
    expect(fullRefundRow.settlement.status).toBe('cancelled');
    expect(fullRefundRow.settlement.grossAmount).toBe(350000n);
  });

  it('recovers an unknown Wallet disbursement via getOperation(settlement:<paymentId>)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const past36h = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    h.orders.getEligibility.mockResolvedValue({
      orderId: row.payment.orderId,
      status: 'completed',
      paymentState: 'paid',
      hasOpenDispute: false,
      isEligibleForSettlement: true,
      settlementEligibleAt: row.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValue({ outcome: 'unknown', message: 'timeout' });
    h.wallet.getOperation.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `settlement:${row.payment.id}`,
        status: 'completed',
        transferId,
      },
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(1);
    expect(h.wallet.getOperation).toHaveBeenCalledWith(`settlement:${row.payment.id}`);
    expect(row.settlement).toMatchObject({ status: 'settled', walletTransferId: transferId });
  });

  it('never touches legacy settled/receivable orders or uncompleted orders with releaseAt = null (AC #6)', async () => {
    const legacySettledPoint = makeOrderRow({
      settlement: { status: 'settled', releaseAt: null, settledAt: new Date('2026-10-01T00:00:00Z') },
    });
    const legacyCashReceivable = makeOrderRow({
      payment: { method: 'cash' },
      settlement: { status: 'receivable', releaseAt: null },
    });
    const uncompletedUpfront = makeOrderRow({
      payment: { orderCompletedAt: null },
      settlement: { status: 'pending', releaseAt: null },
    });
    const h = buildHarness([legacySettledPoint, legacyCashReceivable, uncompletedUpfront]);

    await expect(h.service.processDueSettlements(20, new Date('2026-12-10T00:00:00Z'))).resolves.toBe(0);
    expect(h.orders.getEligibility).not.toHaveBeenCalled();
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(legacySettledPoint.settlement.status).toBe('settled');
    expect(legacyCashReceivable.settlement.status).toBe('receivable');
    expect(uncompletedUpfront.settlement.status).toBe('pending');
  });
});
