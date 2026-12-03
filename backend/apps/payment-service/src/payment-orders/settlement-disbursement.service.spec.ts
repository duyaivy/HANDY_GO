import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SettlementDisbursementService } from './settlement-disbursement.service.js';

const HOLD_36H_MS = 36 * 60 * 60 * 1000;

interface TestRow {
  payment: Record<string, any>;
  settlement: Record<string, any>;
  refunds?: Array<{ amountVnd: bigint; status: string; isExtraCostCompensation?: boolean }>;
}

function matchesScalarCond(actual: unknown, cond: unknown): boolean {
  if (cond === undefined) return true;
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
    if (actual instanceof Date && cond instanceof Date) return actual.getTime() === cond.getTime();
    return actual === cond;
  }
  const c = cond as Record<string, unknown>;
  if ('in' in c && Array.isArray(c.in)) return c.in.includes(actual);
  if ('not' in c) return !matchesScalarCond(actual, c.not);
  if ('lte' in c && c.lte instanceof Date) {
    return actual instanceof Date && actual.getTime() <= c.lte.getTime();
  }
  return actual === cond;
}

function buildHarness(initialRows: TestRow[]) {
  const payments = new Map<string, Record<string, any>>();
  const settlements = new Map<string, Record<string, any>>();
  const refundsByPayment = new Map<
    string,
    Array<{ amountVnd: bigint; status: string; isExtraCostCompensation?: boolean }>
  >();

  for (const item of initialRows) {
    payments.set(item.payment.id, item.payment);
    settlements.set(item.settlement.id, item.settlement);
    refundsByPayment.set(item.payment.id, item.refunds ?? []);
  }

  const matchesClause = (s: Record<string, any>, clause: Record<string, any>): boolean => {
    if (clause.status !== undefined && !matchesScalarCond(s.status, clause.status)) return false;
    if (clause.disputeFrozenAt !== undefined && !matchesScalarCond(s.disputeFrozenAt, clause.disputeFrozenAt)) {
      return false;
    }
    if (clause.releaseAt !== undefined) {
      if (s.releaseAt === null || s.releaseAt === undefined || !matchesScalarCond(s.releaseAt, clause.releaseAt)) {
        return false;
      }
    }
    if (clause.orderClaimId !== undefined && !matchesScalarCond(s.orderClaimId ?? null, clause.orderClaimId)) {
      return false;
    }
    if (clause.nextRetryAt !== undefined && !matchesScalarCond(s.nextRetryAt, clause.nextRetryAt)) {
      return false;
    }
    return true;
  };

  const matchesDueFilter = (s: Record<string, any>, where: Record<string, any>) => {
    const p = payments.get(s.paymentId);
    if (!p) return false;
    if (!matchesClause(s, where)) return false;
    if (Array.isArray(where.OR)) {
      if (!where.OR.some((branch: Record<string, any>) => matchesClause(s, branch))) {
        return false;
      }
    }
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
          .filter(
            (r) =>
              r.status === where.status &&
              (where.isExtraCostCompensation === undefined ||
                Boolean(r.isExtraCostCompensation) === where.isExtraCostCompensation),
          )
          .reduce((acc, r) => acc + r.amountVnd, 0n);
        return { _sum: { amountVnd: total } };
      }),
    },
  };

  const database = {
    client: {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      paymentSettlement: {
        findUnique: vi.fn(async ({ where, include }: any) => {
          const s = settlements.get(where.id);
          if (!s) return null;
          return include?.payment ? { ...s, payment: payments.get(s.paymentId)! } : s;
        }),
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
          if (!matchesClause(s, where)) return { count: 0 };
          Object.assign(s, data);
          return { count: 1 };
        }),
      },
    },
  };

  const orders = {
    getEligibility: vi.fn(),
    claimSettlement: vi.fn(),
    releaseSettlementClaim: vi.fn(async (_orderId: string, body: { settled: boolean }) => ({
      outcome: body.settled ? ('settled' as const) : ('released' as const),
      settlementClaimState: body.settled ? ('settled' as const) : ('none' as const),
    })),
  };
  const wallet = {
    disburseSettlement: vi.fn(),
    getOperation: vi.fn(),
    cancelSettlementOperation: vi.fn(),
  };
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
  refunds?: Array<{ amountVnd: bigint; status: string; isExtraCostCompensation?: boolean }>;
} = {}): TestRow {
  const paymentId = overrides.payment?.id ?? randomUUID();
  const completedAt = new Date('2026-11-29T00:00:00.000Z');
  const payment = {
    id: paymentId,
    orderId: randomUUID(),
    customerUserId: randomUUID(),
    workerUserId: randomUUID(),
    paymentFlow: 'upfront_escrow',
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
    disbursementOperationId: null,
    disbursementAttemptNo: 0,
    disbursementDispatchedAt: null,
    orderClaimId: null,
    ...overrides.settlement,
  };
  return { payment, settlement, refunds: overrides.refunds };
}

describe('SettlementDisbursementService', () => {
  it('does not disburse at 35h59m before releaseAt, and claims + disburses workerEarning + platformFee at 36h when no dispute exists', async () => {
    const item = makeOrderRow();
    const h = buildHarness([item]);
    const completedAt = item.payment.orderCompletedAt as Date;
    const transferId = randomUUID();

    // 35h59m -> not due yet
    const before36h = new Date(completedAt.getTime() + HOLD_36H_MS - 60_000);
    await expect(h.service.processDueSettlements(20, before36h)).resolves.toBe(0);
    expect(h.orders.claimSettlement).not.toHaveBeenCalled();
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(item.settlement.status).toBe('pending');

    // 36h00m -> claim granted & disbursed
    const at36h = new Date(completedAt.getTime() + HOLD_36H_MS);
    h.orders.claimSettlement.mockResolvedValue({
      outcome: 'claimed',
      claimId: `settlement-claim:${item.payment.id}:1`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: at36h,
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
    expect(h.orders.claimSettlement).toHaveBeenCalledWith(item.payment.orderId, {
      paymentId: item.payment.id,
      claimId: `settlement-claim:${item.payment.id}:1`,
    });
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: item.payment.id,
      attemptNo: 1,
      workerUserId: item.payment.workerUserId,
      grossAmount: '350000',
      workerEarning: '315000',
      platformFee: '35000',
    });
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledWith(
      item.payment.orderId,
      expect.objectContaining({
        claimId: `settlement-claim:${item.payment.id}:1`,
        settled: true,
      }),
    );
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

  it('fails closed on Order claim timeout (preserving deterministic claimId for idempotent retry) and freezes when dispute wins before claim (PR #116 P1 #03)', async () => {
    const timeoutRow = makeOrderRow();
    const disputeRaceRow = makeOrderRow();
    const h = buildHarness([timeoutRow, disputeRaceRow]);
    const past36h = new Date('2026-12-01T00:00:00.000Z');

    h.orders.claimSettlement.mockImplementation(async (targetOrderId: string) => {
      if (targetOrderId === timeoutRow.payment.orderId) {
        return { outcome: 'unknown', message: 'Order service is unreachable' };
      }
      return {
        outcome: 'denied',
        denyCode: 'DISPUTE_ACTIVE',
        hasOpenDispute: true,
        settlementEligibleAt: disputeRaceRow.settlement.releaseAt,
        reason: 'Order is currently in disputed status',
      };
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(0);
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(timeoutRow.settlement.status).toBe('pending');
    expect(timeoutRow.settlement.disputeFrozenAt).toBeNull();
    const persistedClaimId = timeoutRow.settlement.orderClaimId;
    expect(persistedClaimId).toBe(`settlement-claim:${timeoutRow.payment.id}:1`);
    expect(disputeRaceRow.settlement.disputeFrozenAt).toEqual(past36h);
    expect(disputeRaceRow.settlement.orderClaimId).toBeNull();

    // Retry after claim timeout MUST reuse exact same claimId so Order replays idempotently
    const transferId = randomUUID();
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: persistedClaimId,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: timeoutRow.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '350000' },
    });

    const afterLease = new Date(past36h.getTime() + 31_000);
    await expect(h.service.processDueSettlements(20, afterLease)).resolves.toBe(1);
    expect(h.orders.claimSettlement).toHaveBeenLastCalledWith(timeoutRow.payment.orderId, {
      paymentId: timeoutRow.payment.id,
      claimId: persistedClaimId,
    });
    expect(timeoutRow.settlement.status).toBe('settled');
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
    h.orders.claimSettlement.mockResolvedValue({
      outcome: 'claimed',
      claimId: `settlement-claim:${frozen.payment.id}:1`,
      paymentFlow: 'upfront_escrow',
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

    h.orders.claimSettlement.mockImplementation(async (_orderId: string, body: { claimId: string }) => ({
      outcome: 'claimed',
      claimId: body.claimId,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: new Date('2026-11-30T12:00:00.000Z'),
    }));
    h.wallet.disburseSettlement.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '250000' },
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(1);

    // 1. In-flight refund deferred
    expect(inFlightRow.settlement.status).toBe('pending');
    // 2. Partial refund (350k - 100k = 250k -> fee 25k, earning 225k)
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: partialRow.payment.id,
      attemptNo: 1,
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

  it('recovers an unknown Wallet disbursement via getOperation(settlement:<paymentId>:<attemptNo>)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const past36h = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    h.orders.claimSettlement.mockResolvedValue({
      outcome: 'claimed',
      claimId: `settlement-claim:${row.payment.id}:1`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValue({ outcome: 'unknown', message: 'timeout' });
    h.wallet.getOperation.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `settlement:${row.payment.id}:1`,
        kind: 'settlement',
        status: 'completed',
        transferId,
        amount: '350000',
      },
    });

    await expect(h.service.processDueSettlements(20, past36h)).resolves.toBe(1);
    expect(h.wallet.getOperation).toHaveBeenCalledWith(`settlement:${row.payment.id}:1`);
    expect(row.settlement).toMatchObject({ status: 'settled', walletTransferId: transferId });
  });

  it('reconciles committed Wallet operation BEFORE recalculating netGross after Wallet commit + lost response + partial refund + retry (PR #116 P2 #04)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const t1 = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    // Sweep 1: Wallet actually committed 350k, but both disburse and immediate getOperation timed out (lost response)
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: `settlement-claim:${row.payment.id}:1`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({ outcome: 'unknown', message: 'timeout' });
    h.wallet.getOperation.mockResolvedValueOnce({ outcome: 'unknown', message: 'timeout' });

    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(0);
    expect(row.settlement).toMatchObject({
      status: 'processing',
      grossAmount: 350000n,
      platformFee: 35000n,
      workerEarning: 315000n,
      disbursementOperationId: `settlement:${row.payment.id}:1`,
      disbursementDispatchedAt: t1,
    });

    // Meanwhile a 100k partial refund completes (making payment.amount - refundedTotal = 250k)
    row.payment.status = 'partially_refunded';
    h.refundsByPayment.get(row.payment.id)!.push({ amountVnd: 100000n, status: 'completed' });

    // Sweep 2 (retry): MUST lookup getOperation FIRST, finalize committed 350k snapshot, and NEVER replay disburseSettlement with 250k!
    h.wallet.getOperation.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `settlement:${row.payment.id}:1`,
        kind: 'settlement',
        status: 'completed',
        transferId,
        amount: '350000',
      },
    });

    const t2 = new Date(t1.getTime() + 60_000);
    await expect(h.service.processDueSettlements(20, t2)).resolves.toBe(1);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1); // NOT called again with 250k!
    expect(row.settlement).toMatchObject({
      status: 'settled',
      walletTransferId: transferId,
      grossAmount: 350000n,
      platformFee: 35000n,
      workerEarning: 315000n,
    });
  });

  it('allows recalculating netGross safely ONLY after Wallet fence confirms cancelled when lookup is missing (PR #116 P2 #04 & P1 #07)', async () => {
    const row = makeOrderRow({
      payment: { status: 'partially_refunded' },
      settlement: {
        status: 'processing',
        grossAmount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        disbursementOperationId: undefined,
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-1',
      },
      refunds: [{ amountVnd: 100000n, status: 'completed' }],
    });
    row.settlement.disbursementOperationId = `settlement:${row.payment.id}:1`;
    const h = buildHarness([row]);
    const t2 = new Date('2026-12-01T00:05:00.000Z');
    const transferId = randomUUID();

    // Wallet GET returns 404 missing -> Payment MUST fence atomically via cancelSettlementOperation before resetting/releasing
    h.wallet.getOperation.mockResolvedValueOnce({ outcome: 'missing' });
    h.wallet.cancelSettlementOperation.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: {
        outcome: 'cancelled',
        operationId: `settlement:${row.payment.id}:1`,
        transferId: randomUUID(),
        kind: 'settlement',
        status: 'failed',
        amount: '350000',
        failureCode: 'CANCELLED_FOR_RECOVERY',
        idempotentReplay: false,
      },
    });
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: `settlement-claim:${row.payment.id}:2`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '250000' },
    });

    await expect(h.service.processDueSettlements(20, t2)).resolves.toBe(1);
    expect(h.wallet.cancelSettlementOperation).toHaveBeenCalledWith({
      paymentId: row.payment.id,
      operationId: `settlement:${row.payment.id}:1`,
      grossAmount: '350000',
      reason: expect.stringMatching(/fence/i),
      failureCode: 'CANCELLED_FOR_RECOVERY',
    });
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledWith(row.payment.orderId, {
      claimId: 'claim-1',
      settled: false,
    });
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: row.payment.id,
      attemptNo: 2,
      workerUserId: row.payment.workerUserId,
      grossAmount: '250000',
      platformFee: '25000',
      workerEarning: '225000',
    });
    expect(row.settlement).toMatchObject({
      status: 'settled',
      grossAmount: 250000n,
      walletTransferId: transferId,
      disbursementAttemptNo: 2,
    });
  });

  it('never resets snapshot or releases Order claim on missing 404 when Wallet fence fails or reports already_completed (PR #116 P1 #07)', async () => {
    // 1. Fence returns unknown -> stays processing, preserves snapshot and Order claim
    const uncertainRow = makeOrderRow({
      settlement: {
        status: 'processing',
        grossAmount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-uncertain-1',
      },
      refunds: [{ amountVnd: 100000n, status: 'completed' }],
    });
    uncertainRow.settlement.disbursementOperationId = `settlement:${uncertainRow.payment.id}:1`;

    // 2. GET returns missing, then in-flight POST commits before fence acquires lock -> fence returns already_completed -> settled!
    const lateCommitRow = makeOrderRow({
      settlement: {
        status: 'processing',
        grossAmount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-late-1',
      },
    });
    lateCommitRow.settlement.disbursementOperationId = `settlement:${lateCommitRow.payment.id}:1`;

    const h = buildHarness([uncertainRow, lateCommitRow]);
    const t = new Date('2026-12-01T00:05:00.000Z');
    const committedTransferId = randomUUID();

    h.wallet.getOperation.mockResolvedValue({ outcome: 'missing' });
    h.wallet.cancelSettlementOperation.mockImplementation(
      async (body: { paymentId: string; operationId: string }) => {
        if (body.paymentId === uncertainRow.payment.id) {
          return { outcome: 'unknown', message: 'Wallet fence timeout' };
        }
        return {
          outcome: 'ok',
          status: 200,
          data: {
            outcome: 'already_completed',
            operationId: body.operationId,
            transferId: committedTransferId,
            kind: 'settlement',
            status: 'completed',
            amount: '350000',
            idempotentReplay: true,
          },
        };
      },
    );

    await expect(h.service.processDueSettlements(20, t)).resolves.toBe(1);
    expect(uncertainRow.settlement).toMatchObject({
      status: 'processing',
      grossAmount: 350000n,
      orderClaimId: 'claim-uncertain-1',
      disbursementOperationId: `settlement:${uncertainRow.payment.id}:1`,
    });
    expect(h.orders.releaseSettlementClaim).not.toHaveBeenCalledWith(
      uncertainRow.payment.orderId,
      expect.anything(),
    );

    expect(lateCommitRow.settlement).toMatchObject({
      status: 'settled',
      walletTransferId: committedTransferId,
      grossAmount: 350000n,
    });
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledWith(
      lateCommitRow.payment.orderId,
      expect.objectContaining({
        claimId: 'claim-late-1',
        settled: true,
      }),
    );
  });

  it('recovers processing -> freeze -> dismiss and processing -> freeze -> rework -> warranty.completed without permanent freeze (PR #116 P2 #05)', async () => {
    // Case A: processing (not committed on Wallet) -> frozen by dispute -> dismissed -> recovers and settles
    const dismissRow = makeOrderRow({
      settlement: {
        status: 'processing',
        disputeFrozenAt: new Date('2026-12-01T00:01:00.000Z'),
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-dismiss-1',
      },
    });
    dismissRow.settlement.disbursementOperationId = `settlement:${dismissRow.payment.id}:1`;

    // Case B: processing (not committed on Wallet) -> frozen + rework (releaseAt = null) -> returns to pending until warranty+36h
    const reworkRow = makeOrderRow({
      settlement: {
        status: 'processing',
        disputeFrozenAt: new Date('2026-12-01T00:01:00.000Z'),
        releaseAt: null,
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-rework-1',
      },
    });
    reworkRow.settlement.disbursementOperationId = `settlement:${reworkRow.payment.id}:1`;

    // Case C: processing (ALREADY committed on Wallet) -> frozen by dispute -> reconciler STILL resolves it to settled!
    const committedFrozenRow = makeOrderRow({
      settlement: {
        status: 'processing',
        disputeFrozenAt: new Date('2026-12-01T00:01:00.000Z'),
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-committed-1',
      },
    });
    committedFrozenRow.settlement.disbursementOperationId = `settlement:${committedFrozenRow.payment.id}:1`;

    const h = buildHarness([dismissRow, reworkRow, committedFrozenRow]);
    const t1 = new Date('2026-12-01T00:05:00.000Z');
    const committedTransferId = randomUUID();

    h.wallet.getOperation.mockImplementation(async (opId: string) => {
      if (opId === `settlement:${committedFrozenRow.payment.id}:1`) {
        return {
          outcome: 'ok',
          status: 200,
          data: {
            operationId: opId,
            kind: 'settlement',
            status: 'completed',
            transferId: committedTransferId,
            amount: '350000',
          },
        };
      }
      return { outcome: 'missing' };
    });
    h.wallet.cancelSettlementOperation.mockImplementation(
      async (body: { operationId: string; grossAmount: string }) => ({
        outcome: 'ok',
        status: 200,
        data: {
          outcome: 'cancelled',
          operationId: body.operationId,
          transferId: randomUUID(),
          kind: 'settlement',
          status: 'failed',
          amount: body.grossAmount,
          failureCode: 'CANCELLED_FOR_RECOVERY',
          idempotentReplay: false,
        },
      }),
    );

    // Sweep 1 while disputes are still open:
    // - committedFrozenRow -> immediately settles (truth from Wallet)
    // - dismissRow & reworkRow -> confirmed missing on Wallet -> safely return to pending + release Order claims
    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(1);
    expect(committedFrozenRow.settlement.status).toBe('settled');
    expect(dismissRow.settlement.status).toBe('pending');
    expect(dismissRow.settlement.disputeFrozenAt).toEqual(new Date('2026-12-01T00:01:00.000Z'));
    expect(dismissRow.settlement.orderClaimId).toBeNull();
    expect(reworkRow.settlement.status).toBe('pending');
    expect(reworkRow.settlement.releaseAt).toBeNull();
    expect(reworkRow.settlement.orderClaimId).toBeNull();

    // Now dismissRow's dispute is dismissed (unfrozen) -> Sweep 2 disburses dismissRow!
    const t2 = new Date('2026-12-01T01:00:00.000Z');
    dismissRow.settlement.disputeFrozenAt = null;
    dismissRow.settlement.nextRetryAt = t2;
    const dismissTransferId = randomUUID();
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: `settlement-claim:${dismissRow.payment.id}:2`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: dismissRow.settlement.releaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId: dismissTransferId, amount: '350000' },
    });

    await expect(h.service.processDueSettlements(20, t2)).resolves.toBe(1);
    expect(dismissRow.settlement.status).toBe('settled');
    expect(reworkRow.settlement.status).toBe('pending');

    // Now reworkRow finishes warranty -> new 36h deadline -> blocked before deadline, settles at deadline!
    const warrantyCompletedAt = new Date('2026-12-02T00:00:00.000Z');
    const warrantyReleaseAt = new Date(warrantyCompletedAt.getTime() + HOLD_36H_MS);
    reworkRow.settlement.disputeFrozenAt = null;
    reworkRow.settlement.releaseAt = warrantyReleaseAt;
    reworkRow.settlement.nextRetryAt = warrantyCompletedAt;

    await expect(
      h.service.processDueSettlements(20, new Date(warrantyReleaseAt.getTime() - 1000)),
    ).resolves.toBe(0);
    expect(reworkRow.settlement.status).toBe('pending');

    const reworkTransferId = randomUUID();
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: `settlement-claim:${reworkRow.payment.id}:2`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: warrantyReleaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId: reworkTransferId, amount: '350000' },
    });

    await expect(h.service.processDueSettlements(20, warrantyReleaseAt)).resolves.toBe(1);
    expect(reworkRow.settlement.status).toBe('settled');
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
    expect(h.orders.claimSettlement).not.toHaveBeenCalled();
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(legacySettledPoint.settlement.status).toBe('settled');
    expect(legacyCashReceivable.settlement.status).toBe('receivable');
    expect(uncompletedUpfront.settlement.status).toBe('pending');
  });
});
