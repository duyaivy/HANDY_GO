import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { SettlementReleaseResult } from '../common/clients/order-eligibility.client.js';
import { SettlementDisbursementService } from './settlement-disbursement.service.js';

const HOLD_36H_MS = 36 * 60 * 60 * 1000;

interface TestRow {
  payment: Record<string, any>;
  settlement: Record<string, any>;
  inspection?: Record<string, any>;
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
  if ('gt' in c && c.gt instanceof Date) {
    return actual instanceof Date && actual.getTime() > c.gt.getTime();
  }
  return actual === cond;
}

function applySettlementPatch(target: Record<string, any>, data: Record<string, any>): void {
  for (const [key, value] of Object.entries(data)) {
    if (
      value &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      'increment' in value &&
      typeof (value as { increment: unknown }).increment === 'number'
    ) {
      target[key] = (typeof target[key] === 'number' ? target[key] : 0) + (value as { increment: number }).increment;
    } else {
      target[key] = value;
    }
  }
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
    const p = payments.get(s.paymentId);
    if (clause.id !== undefined && !matchesScalarCond(s.id, clause.id)) return false;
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
    if (
      clause.pendingReleaseClaimId !== undefined &&
      !matchesScalarCond(s.pendingReleaseClaimId ?? null, clause.pendingReleaseClaimId)
    ) {
      return false;
    }
    if (clause.leaseToken !== undefined && !matchesScalarCond(s.leaseToken ?? null, clause.leaseToken)) {
      return false;
    }
    if (clause.leaseExpiresAt !== undefined && !matchesScalarCond(s.leaseExpiresAt ?? null, clause.leaseExpiresAt)) {
      return false;
    }
    if (clause.leaseVersion !== undefined && !matchesScalarCond(s.leaseVersion ?? 0, clause.leaseVersion)) {
      return false;
    }
    if (
      clause.disbursementOperationId !== undefined &&
      !matchesScalarCond(s.disbursementOperationId ?? null, clause.disbursementOperationId)
    ) {
      return false;
    }
    if (clause.nextRetryAt !== undefined && !matchesScalarCond(s.nextRetryAt, clause.nextRetryAt)) {
      return false;
    }
    if (clause.payment) {
      if (!p) return false;
      if (clause.payment.method !== undefined && !matchesScalarCond(p.method, clause.payment.method)) {
        return false;
      }
      if (clause.payment.status !== undefined && !matchesScalarCond(p.status, clause.payment.status)) {
        return false;
      }
    }
    if (Array.isArray(clause.AND)) {
      if (!clause.AND.every((sub: Record<string, any>) => matchesClause(s, sub))) {
        return false;
      }
    }
    if (Array.isArray(clause.OR)) {
      if (!clause.OR.some((branch: Record<string, any>) => matchesClause(s, branch))) {
        return false;
      }
    }
    return true;
  };

  const matchesDueFilter = (s: Record<string, any>, where: Record<string, any>) => {
    const p = payments.get(s.paymentId);
    if (!p) return false;
    return matchesClause(s, where);
  };

  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    payment: {
      findUnique: vi.fn(async ({ where }: any) => payments.get(where.id) ?? null),
    },
    paymentInspectionResolution: {
      findUnique: vi.fn(async ({where}: any) => initialRows.find(row => row.payment.id === where.paymentId)?.inspection ?? null),
      update: vi.fn(async ({where,data}: any) => Object.assign(initialRows.find(row => row.payment.id === where.paymentId)!.inspection!, data)),
    },
    paymentSettlement: {
      findUnique: vi.fn(async ({ where }: any) => {
        const s = settlements.get(where.id);
        return s ? { ...s } : null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s = settlements.get(where.id)!;
        applySettlementPatch(s, data);
        return { ...s };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const s = settlements.get(where.id);
        if (!s) return { count: 0 };
        if (!matchesClause(s, where)) return { count: 0 };
        applySettlementPatch(s, data);
        return { count: 1 };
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
          applySettlementPatch(s, data);
          return { count: 1 };
        }),
      },
    },
  };

  const orders = {
    getEligibility: vi.fn(),
    claimSettlement: vi.fn(),
    releaseSettlementClaim: vi.fn(
      async (_orderId: string, body: { settled: boolean }): Promise<SettlementReleaseResult> => ({
        outcome: body.settled ? 'settled' : 'released',
        settlementClaimState: body.settled ? 'settled' : 'none',
      }),
    ),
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
    pendingReleaseClaimId: null,
    pendingReleaseSettled: null,
    pendingReleaseSettledAt: null,
    leaseToken: null,
    leaseExpiresAt: null,
    leaseVersion: 0,
    claimGeneration: 0,
    ...overrides.settlement,
  };
  return { payment, settlement, refunds: overrides.refunds };
}

describe('SettlementDisbursementService', () => {
  it('disburses inspection cancellation fee exactly once without commission and emits the dedicated event', async () => {
    const item = makeOrderRow({payment:{inspectionPolicyVersion:'inspection-v1', inspectionFeeSnapshot:50000n,
      status:'partially_refunded', orderCompletedAt:null}, settlement:{grossAmount:50000n,workerEarning:50000n,platformFee:0n},
      refunds:[{amountVnd:300000n,status:'completed'}]});
    item.inspection={decisionId:randomUUID(),state:'settlement_ready',disposition:'valid_inspection_fee',
      feeSnapshot:50000n,paidAmount:350000n,refundTarget:300000n,priorRefundAmount:0n};
    const h=buildHarness([item]);
    const now=item.settlement.releaseAt;
    h.orders.claimSettlement.mockResolvedValue({outcome:'claimed',claimId:`settlement-claim:${item.payment.id}:1`,paymentFlow:'upfront_escrow',settlementEligibleAt:now});
    h.wallet.disburseSettlement.mockResolvedValue({outcome:'ok',status:200,data:{operationId:`settlement:${item.payment.id}:1`,transferId:randomUUID(),status:'completed',amount:'50000'}});
    await expect(h.service.processDueSettlements(20,now)).resolves.toBe(1);
    expect(h.orders.claimSettlement).toHaveBeenCalledWith(item.payment.orderId,expect.objectContaining({purpose:'inspection',decisionId:item.inspection.decisionId}));
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith(expect.objectContaining({grossAmount:'50000',workerEarning:'50000',platformFee:'0'}));
    expect(item.inspection.state).toBe('settled');
    expect(h.outbox.enqueue).toHaveBeenCalledTimes(1);
    expect(h.outbox.enqueue).toHaveBeenCalledWith(h.tx,expect.objectContaining({eventType:'payment.inspection.resolved'}));
    await h.service.processDueSettlements(20,now);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
  });
  it('recovers inspection settlement from an uncertain Wallet response using the exact operation and fee', async () => {
    const row = makeOrderRow({
      payment: { inspectionPolicyVersion: 'inspection-v1', inspectionFeeSnapshot: 50000n, status: 'partially_refunded', orderCompletedAt: null },
      settlement: { grossAmount: 50000n, workerEarning: 50000n, platformFee: 0n },
      refunds: [{ amountVnd: 300000n, status: 'completed' }],
    });
    row.inspection = { decisionId: randomUUID(), state: 'settlement_ready', disposition: 'valid_inspection_fee',
      feeSnapshot: 50000n, paidAmount: 350000n, refundTarget: 300000n, priorRefundAmount: 0n };
    const h = buildHarness([row]);
    const now = row.settlement.releaseAt;
    const operationId = `settlement:${row.payment.id}:1`;
    const transferId = randomUUID();
    h.orders.claimSettlement.mockResolvedValue({ outcome: 'claimed', claimId: `settlement-claim:${row.payment.id}:1`,
      paymentFlow: 'upfront_escrow', settlementEligibleAt: now });
    h.wallet.disburseSettlement.mockResolvedValue({ outcome: 'unknown', message: 'Wallet timeout' });
    h.wallet.getOperation.mockResolvedValue({ outcome: 'unknown', message: 'Wallet unavailable' });
    await h.service.processDueSettlements(20, now);
    expect(row.settlement.status).toBe('processing');
    expect(row.inspection.state).toBe('settlement_ready');
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    const retry = new Date(now.getTime() + 60_000);
    h.wallet.getOperation.mockResolvedValue({ outcome: 'ok', status: 200,
      data: { operationId, kind: 'settlement', status: 'completed', transferId, amount: '49999' } });
    await h.service.processDueSettlements(20, retry);
    expect(row.settlement.status).toBe('processing');
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    h.wallet.getOperation.mockResolvedValue({ outcome: 'ok', status: 200,
      data: { operationId, kind: 'settlement', status: 'completed', transferId, amount: '50000' } });
    await h.service.processDueSettlements(20, new Date(retry.getTime() + 60_000));
    expect(row.settlement).toMatchObject({ status: 'settled', walletTransferId: transferId, platformFee: 0n, workerEarning: 50000n });
    expect(row.inspection.state).toBe('settled');
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
    expect(h.outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('keeps standard repair commission for an inspection-enabled order without a cancellation resolution', async () => {
    const row = makeOrderRow({ payment: { inspectionPolicyVersion: 'inspection-v1', inspectionFeeSnapshot: 50000n } });
    const h = buildHarness([row]);
    const now = row.settlement.releaseAt;
    h.orders.claimSettlement.mockResolvedValue({ outcome: 'claimed', claimId: `settlement-claim:${row.payment.id}:1`,
      paymentFlow: 'upfront_escrow', settlementEligibleAt: now });
    h.wallet.disburseSettlement.mockResolvedValue({ outcome: 'ok', status: 200,
      data: { operationId: `settlement:${row.payment.id}:1`, transferId: randomUUID(), status: 'completed', amount: '350000' } });
    await expect(h.service.processDueSettlements(20, now)).resolves.toBe(1);
    expect(h.orders.claimSettlement).toHaveBeenCalledWith(row.payment.orderId, {
      paymentId: row.payment.id, claimId: `settlement-claim:${row.payment.id}:1`,
    });
    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith(expect.objectContaining({
      grossAmount: '350000', workerEarning: '315000', platformFee: '35000',
    }));
    expect(h.outbox.enqueue).toHaveBeenCalledWith(h.tx, expect.objectContaining({ eventType: 'payment.settled' }));
  });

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

  it('persists pendingReleaseClaimId across recovery crash/timeout and retries exact claimId after restart without CLAIM_CONFLICT (PR #116 P1 #08)', async () => {
    const row = makeOrderRow({
      settlement: {
        status: 'processing',
        grossAmount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        disbursementDispatchedAt: new Date('2026-12-01T00:00:00.000Z'),
        disbursementAttemptNo: 1,
        orderClaimId: 'settlement-claim:attempt-1',
      },
    });
    row.settlement.disbursementOperationId = `settlement:${row.payment.id}:1`;
    const h = buildHarness([row]);
    const t1 = new Date('2026-12-01T00:05:00.000Z');
    const transferId = randomUUID();

    // Wallet missing -> fence succeeds -> recovery DB commit succeeds, THEN release throws / returns unknown!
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
    h.orders.releaseSettlementClaim
      .mockResolvedValueOnce({ outcome: 'unknown', message: 'timeout before Order received' })
      .mockRejectedValueOnce(new Error('network reset after Order commit'));

    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(0);
    // MUST persist pendingReleaseClaimId and NEVER advance to new claimSettlement!
    expect(row.settlement.status).toBe('pending');
    expect(row.settlement.orderClaimId).toBeNull();
    expect(row.settlement.pendingReleaseClaimId).toBe('settlement-claim:attempt-1');
    expect(row.settlement.pendingReleaseSettled).toBe(false);
    expect(h.orders.claimSettlement).not.toHaveBeenCalled();

    // Sweep 2 (after restart with a fresh service instance) still throws -> keeps pendingReleaseClaimId!
    const restartedService = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const t2 = new Date(t1.getTime() + 31_000);
    await expect(restartedService.processDueSettlements(20, t2)).resolves.toBe(0);
    expect(row.settlement.pendingReleaseClaimId).toBe('settlement-claim:attempt-1');
    expect(h.orders.claimSettlement).not.toHaveBeenCalled();

    // Sweep 3: Order already committed none on sweep 2 and returns idempotent 'released' -> clears durable intent & proceeds!
    h.orders.releaseSettlementClaim.mockResolvedValueOnce({
      outcome: 'released',
      settlementClaimState: 'none',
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
      data: { status: 'completed', transferId, amount: '350000' },
    });

    const t3 = new Date(t2.getTime() + 31_000);
    await expect(restartedService.processDueSettlements(20, t3)).resolves.toBe(1);
    expect(h.orders.releaseSettlementClaim).toHaveBeenNthCalledWith(1, row.payment.orderId, {
      claimId: 'settlement-claim:attempt-1',
      settled: false,
    });
    expect(h.orders.releaseSettlementClaim).toHaveBeenNthCalledWith(3, row.payment.orderId, {
      claimId: 'settlement-claim:attempt-1',
      settled: false,
    });
    expect(row.settlement.pendingReleaseClaimId).toBeNull();
    expect(row.settlement.status).toBe('settled');
  });

  it('durably reconciles pendingReleaseClaimId even for cancelled/refunded, frozen, and settled rows (PR #116 P1 #08)', async () => {
    const cancelledRefundedRow = makeOrderRow({
      payment: { status: 'refunded' },
      settlement: {
        status: 'cancelled',
        orderClaimId: null,
        pendingReleaseClaimId: 'claim-cancelled-1',
        pendingReleaseSettled: false,
      },
    });
    const frozenOrphanRow = makeOrderRow({
      settlement: {
        status: 'pending',
        disputeFrozenAt: new Date('2026-12-01T00:01:00.000Z'),
        orderClaimId: 'claim-frozen-1',
      },
    });
    const settledAckPendingRow = makeOrderRow({
      settlement: {
        status: 'settled',
        settledAt: new Date('2026-12-01T00:00:00.000Z'),
        orderClaimId: null,
        pendingReleaseClaimId: 'claim-settled-1',
        pendingReleaseSettled: true,
        pendingReleaseSettledAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    });

    const h = buildHarness([cancelledRefundedRow, frozenOrphanRow, settledAckPendingRow]);
    const t1 = new Date('2026-12-01T00:05:00.000Z');

    // First sweep fails with unknown on all three -> ALL THREE preserve pendingReleaseClaimId!
    h.orders.releaseSettlementClaim.mockResolvedValue({
      outcome: 'unknown',
      message: 'Order service timeout',
    });
    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(0);
    expect(cancelledRefundedRow.settlement.pendingReleaseClaimId).toBe('claim-cancelled-1');
    expect(frozenOrphanRow.settlement.orderClaimId).toBeNull();
    expect(frozenOrphanRow.settlement.pendingReleaseClaimId).toBe('claim-frozen-1');
    expect(settledAckPendingRow.settlement.pendingReleaseClaimId).toBe('claim-settled-1');

    // Second sweep succeeds -> all three flush and clear pendingReleaseClaimId!
    h.orders.releaseSettlementClaim.mockImplementation(
      async (_orderId: string, body: { settled: boolean }) => ({
        outcome: body.settled ? ('settled' as const) : ('released' as const),
        settlementClaimState: body.settled ? ('settled' as const) : ('none' as const),
      }),
    );
    const t2 = new Date(t1.getTime() + 31_000);
    await expect(h.service.processDueSettlements(20, t2)).resolves.toBe(0);
    expect(cancelledRefundedRow.settlement.pendingReleaseClaimId).toBeNull();
    expect(frozenOrphanRow.settlement.pendingReleaseClaimId).toBeNull();
    expect(settledAckPendingRow.settlement.pendingReleaseClaimId).toBeNull();
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledWith(
      settledAckPendingRow.payment.orderId,
      {
        claimId: 'claim-settled-1',
        settled: true,
        settledAt: '2026-12-01T00:00:00.000Z',
      },
    );
  });

  it('persists durable pendingReleaseClaimId when Step 3 aborts release due to active refund or dispute freeze (PR #116 P1 #08)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const t1 = new Date('2026-12-01T00:05:00.000Z');

    h.orders.claimSettlement.mockImplementationOnce(async () => {
      // Refund enters while claimSettlement HTTP is in flight; releaseSettlementClaim also times out!
      h.refundsByPayment.get(row.payment.id)!.push({
        amountVnd: 100000n,
        status: 'needs_review',
      });
      return {
        outcome: 'claimed',
        claimId: `settlement-claim:${row.payment.id}:1`,
        paymentFlow: 'upfront_escrow',
        settlementEligibleAt: row.settlement.releaseAt,
      };
    });
    h.orders.releaseSettlementClaim.mockResolvedValueOnce({
      outcome: 'unknown',
      message: 'release timeout after abort',
    });

    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(0);
    expect(h.wallet.disburseSettlement).not.toHaveBeenCalled();
    expect(row.settlement.orderClaimId).toBeNull();
    expect(row.settlement.pendingReleaseClaimId).toBe(`settlement-claim:${row.payment.id}:1`);
    expect(row.settlement.pendingReleaseSettled).toBe(false);

    // Once active refund clears and release succeeds, row settles smoothly!
    h.refundsByPayment.get(row.payment.id)!.length = 0;
    h.orders.releaseSettlementClaim.mockResolvedValueOnce({
      outcome: 'released',
      settlementClaimState: 'none',
    });
    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'claimed',
      claimId: `settlement-claim:${row.payment.id}:2`,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    });
    const transferId = randomUUID();
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '350000' },
    });

    const t2 = new Date(t1.getTime() + 31_000);
    await expect(h.service.processDueSettlements(20, t2)).resolves.toBe(1);
    expect(h.orders.claimSettlement).toHaveBeenNthCalledWith(2, row.payment.orderId, {
      paymentId: row.payment.id,
      claimId: `settlement-claim:${row.payment.id}:2`,
    });
    expect(row.settlement.claimGeneration).toBe(2);
    expect(row.settlement.pendingReleaseClaimId).toBeNull();
    expect(row.settlement.status).toBe('settled');
  });

  it('prevents stale/concurrent scanner from releasing claim or mutating state after lease expiry during Step 2->3 and slow Wallet dispatch (PR #116 P1 #09)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const scanner2 = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    // Scanner 1 acquires lease and reaches Order claimSettlement, then waits at barrier BEFORE Step 3.
    let s1ClaimEntered!: () => void;
    const s1ClaimEnteredPromise = new Promise<void>((r) => {
      s1ClaimEntered = r;
    });
    let releaseS1Claim!: () => void;
    const s1ClaimGate = new Promise<void>((r) => {
      releaseS1Claim = r;
    });

    let claimCalls = 0;
    h.orders.claimSettlement.mockImplementation(async (_orderId: string, body: { claimId: string }) => {
      claimCalls += 1;
      if (claimCalls === 1) {
        s1ClaimEntered();
        await s1ClaimGate;
      }
      return {
        outcome: 'claimed',
        claimId: body.claimId,
        paymentFlow: 'upfront_escrow',
        settlementEligibleAt: row.settlement.releaseAt,
      };
    });

    // Scanner 2 transitions to processing and holds inside Wallet disbursement via delayed commit barrier.
    let s2WalletEntered!: () => void;
    const s2WalletEnteredPromise = new Promise<void>((r) => {
      s2WalletEntered = r;
    });
    let releaseS2Wallet!: () => void;
    const s2WalletGate = new Promise<void>((r) => {
      releaseS2Wallet = r;
    });

    h.wallet.disburseSettlement.mockImplementationOnce(async () => {
      s2WalletEntered();
      await s2WalletGate;
      return {
        outcome: 'ok',
        status: 200,
        data: { status: 'completed', transferId, amount: '350000' },
      };
    });

    const scanner1Promise = h.service.processDueSettlements(20, t0);
    await s1ClaimEnteredPromise;

    // Advance past 30s lease expiry: Scanner 2 acquires new lease, moves to processing, and enters slow Wallet commit.
    const t1 = new Date(t0.getTime() + 31_000);
    const scanner2Promise = scanner2.processDueSettlements(20, t1);
    await s2WalletEnteredPromise;
    expect(row.settlement.status).toBe('processing');
    expect(row.settlement.orderClaimId).toBe(`settlement-claim:${row.payment.id}:1`);
    const scanner2LeaseToken = row.settlement.leaseToken;
    expect(scanner2LeaseToken).toEqual(expect.any(String));

    // Stale Scanner 1 wakes up -> MUST skip completely, NEVER call releaseSettlementClaim, and NEVER clear Scanner 2's lease!
    releaseS1Claim();
    await expect(scanner1Promise).resolves.toBe(0);
    expect(h.orders.releaseSettlementClaim).not.toHaveBeenCalled();
    expect(row.settlement.status).toBe('processing');
    expect(row.settlement.orderClaimId).toBe(`settlement-claim:${row.payment.id}:1`);
    expect(row.settlement.leaseToken).toBe(scanner2LeaseToken);

    // Scanner 2 finishes Wallet commit -> settles cleanly and notifies Order settled: true!
    releaseS2Wallet();
    await expect(scanner2Promise).resolves.toBe(1);
    expect(row.settlement.status).toBe('settled');
    expect(row.settlement.leaseToken).toBeNull();
    expect(row.settlement.pendingReleaseClaimId).toBeNull();
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledTimes(1);
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledWith(row.payment.orderId, {
      claimId: `settlement-claim:${row.payment.id}:1`,
      settled: true,
      settledAt: expect.any(String),
    });
  });

  it('prevents stale Step 3 worker paused inside $transaction and stale processing worker after Wallet fence from overwriting or releasing active lease (PR #116 P1 #09)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const scanner2 = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const t0 = new Date('2026-12-01T00:00:00.000Z');

    // Scenario A: Worker 1 pauses right as Step 3 $transaction enters (after claimSettlement + renewLease)
    const origTx = h.database.client.$transaction;
    let txCalls = 0;
    let s1Step3Entered!: () => void;
    const s1Step3EnteredPromise = new Promise<void>((r) => {
      s1Step3Entered = r;
    });
    let releaseS1Step3!: () => void;
    const s1Step3Gate = new Promise<void>((r) => {
      releaseS1Step3 = r;
    });

    h.database.client.$transaction = vi.fn(async (cb: any) => {
      txCalls += 1;
      // Call #1 is Step 1 of Worker 1; Call #2 is Step 3 of Worker 1
      if (txCalls === 2) {
        s1Step3Entered();
        await s1Step3Gate;
      }
      return origTx(cb);
    });

    h.orders.claimSettlement.mockImplementation(async (_orderId: string, body: { claimId: string }) => ({
      outcome: 'claimed',
      claimId: body.claimId,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    }));

    let s2WalletEntered!: () => void;
    const s2WalletEnteredPromise = new Promise<void>((r) => {
      s2WalletEntered = r;
    });
    let releaseS2Wallet!: () => void;
    const s2WalletGate = new Promise<void>((r) => {
      releaseS2Wallet = r;
    });
    h.wallet.disburseSettlement.mockImplementationOnce(async () => {
      s2WalletEntered();
      await s2WalletGate;
      return {
        outcome: 'rejected',
        status: 409,
        message: 'Settlement operation was cancelled',
      };
    });

    const w1Promise = h.service.processDueSettlements(20, t0);
    await s1Step3EnteredPromise;

    // Worker 2 steals expired lease at t1 = t0 + 31s -> transitions Step 3 to processing -> enters slow Wallet disburse
    const t1 = new Date(t0.getTime() + 31_000);
    const w2Promise = scanner2.processDueSettlements(20, t1);
    await s2WalletEnteredPromise;

    // Inject disputeFreeze BEFORE waking stale Worker 1 inside Step 3 FOR UPDATE ->
    // Even with disputeFrozenAt != null, stale Worker 1 sees leaseToken !== workerToken and MUST return skip (NO releaseSettlementClaim)!
    row.settlement.disputeFrozenAt = new Date(t1.getTime() + 1_000);
    releaseS1Step3();
    await expect(w1Promise).resolves.toBe(0);
    expect(h.orders.releaseSettlementClaim).not.toHaveBeenCalled();

    // Now Worker 2 itself gets delayed in Wallet (`releaseS2Wallet` stays blocked) until Worker 3 runs reconcile at t2 = t1 + 31s!
    const scanner3 = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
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
    const t2 = new Date(t1.getTime() + 31_000);
    await expect(scanner3.processDueSettlements(20, t2)).resolves.toBe(0);
    expect(row.settlement.status).toBe('pending');
    expect(row.settlement.orderClaimId).toBeNull();
    expect(row.settlement.pendingReleaseClaimId).toBeNull();
    expect(h.orders.releaseSettlementClaim).toHaveBeenCalledTimes(1);

    // Stale Worker 2 wakes up with late rejected 409 from fenced Wallet -> MUST NOT touch failureReason or nextRetryAt!
    const expectedNextRetry = row.settlement.nextRetryAt;
    releaseS2Wallet();
    await expect(w2Promise).resolves.toBe(0);
    expect(row.settlement.nextRetryAt).toEqual(expectedNextRetry);
    expect(row.settlement.failureReason).toBeNull();
  });

  it('prevents two concurrent scanners at the exact same timestamp from claiming the same due settlement', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const scanner2 = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    let enterClaim!: () => void;
    const enterPromise = new Promise<void>((r) => {
      enterClaim = r;
    });
    let releaseClaim!: () => void;
    const gatePromise = new Promise<void>((r) => {
      releaseClaim = r;
    });

    h.orders.claimSettlement.mockImplementationOnce(async (_orderId: string, body: { claimId: string }) => {
      enterClaim();
      await gatePromise;
      return {
        outcome: 'claimed',
        claimId: body.claimId,
        paymentFlow: 'upfront_escrow',
        settlementEligibleAt: row.settlement.releaseAt,
      };
    });
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '350000' },
    });

    const p1 = h.service.processDueSettlements(20, t0);
    await enterPromise;

    // Concurrent Scanner 2 at the same time sees active leaseExpiresAt > t0 and skips!
    await expect(scanner2.processDueSettlements(20, t0)).resolves.toBe(0);
    expect(h.orders.claimSettlement).toHaveBeenCalledTimes(1);

    releaseClaim();
    await expect(p1).resolves.toBe(1);
    expect(row.settlement.status).toBe('settled');
  });

  it('aborts atomically via CAS + FOR UPDATE when lease is stolen AFTER reading leaseToken and BEFORE settlement update across Step 3, recovery, finalizeSettled, claimPrep, and orphan release (PR #116 P2 #11)', async () => {
    const row = makeOrderRow();
    const h = buildHarness([row]);
    const scannerB = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const transferB = randomUUID();

    h.orders.claimSettlement.mockImplementation(async (_orderId: string, body: { claimId: string }) => ({
      outcome: 'claimed',
      claimId: body.claimId,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    }));

    const origFindUnique = h.tx.paymentSettlement.findUnique;
    let txFindCount = 0;
    let step3ReadSnapshotDone!: () => void;
    const step3ReadSnapshotPromise = new Promise<void>((r) => {
      step3ReadSnapshotDone = r;
    });
    let resumeStep3AfterSteal!: () => void;
    const resumeStep3Gate = new Promise<void>((r) => {
      resumeStep3AfterSteal = r;
    });

    h.tx.paymentSettlement.findUnique = vi.fn(async (args: any) => {
      txFindCount += 1;
      const snap = await origFindUnique(args);
      if (txFindCount === 2) {
        step3ReadSnapshotDone();
        await resumeStep3Gate;
      }
      return snap;
    });

    let bWalletEntered!: () => void;
    const bWalletEnteredPromise = new Promise<void>((r) => {
      bWalletEntered = r;
    });
    let releaseBWallet!: () => void;
    const bWalletGate = new Promise<void>((r) => {
      releaseBWallet = r;
    });
    h.wallet.disburseSettlement.mockImplementation(async () => {
      bWalletEntered();
      await bWalletGate;
      return {
        outcome: 'ok',
        status: 200,
        data: { status: 'completed', transferId: transferB, amount: '350000' },
      };
    });

    const workerAPromise = h.service.processDueSettlements(20, t0);
    await step3ReadSnapshotPromise;

    const rawSqlCalls = h.tx.$queryRaw.mock.calls.map((c: any[]) =>
      Array.isArray(c[0]) ? c[0].join('?') : String(c[0]),
    );
    expect(
      rawSqlCalls.some(
        (q: string) => q.includes('"payment_service"."payment_settlements"') && q.includes('FOR UPDATE'),
      ),
    ).toBe(true);

    const t1 = new Date(t0.getTime() + 31_000);
    const workerBPromise = scannerB.processDueSettlements(20, t1);
    await bWalletEnteredPromise;
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
    const tokenB = row.settlement.leaseToken;
    const versionB = row.settlement.leaseVersion;
    expect(versionB).toBe(2);

    row.settlement.disputeFrozenAt = new Date(t1.getTime() + 500);

    resumeStep3AfterSteal();
    await expect(workerAPromise).resolves.toBe(0);
    expect(h.wallet.disburseSettlement).toHaveBeenCalledTimes(1);
    expect(h.orders.releaseSettlementClaim).not.toHaveBeenCalled();
    expect(row.settlement.leaseToken).toBe(tokenB);
    expect(row.settlement.leaseVersion).toBe(versionB);
    expect(row.settlement.disbursementAttemptNo).toBe(1);

    let finalizeReadDone!: () => void;
    const finalizeReadPromise = new Promise<void>((r) => {
      finalizeReadDone = r;
    });
    let resumeFinalize!: () => void;
    const resumeFinalizeGate = new Promise<void>((r) => {
      resumeFinalize = r;
    });
    let watchingFinalize = true;
    h.tx.paymentSettlement.findUnique = vi.fn(async (args: any) => {
      const snap = await origFindUnique(args);
      if (watchingFinalize) {
        watchingFinalize = false;
        finalizeReadDone();
        await resumeFinalizeGate;
      }
      return snap;
    });

    releaseBWallet();
    await finalizeReadPromise;
    row.settlement.leaseToken = randomUUID();
    row.settlement.leaseVersion = 3;
    resumeFinalize();

    await expect(workerBPromise).resolves.toBe(0);
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    expect(row.settlement.status).toBe('processing');

    // Also verify reconcileProcessingRow recovery, Step 1 claimPrep, and stageAndFlushOrphanClaimRelease CAS abort when lease is stolen between findUnique and updateMany:
    const recRow = makeOrderRow({
      settlement: {
        status: 'processing',
        disbursementAttemptNo: 1,
        orderClaimId: 'claim-rec-1',
      },
    });
    recRow.settlement.disbursementOperationId = `settlement:${recRow.payment.id}:1`;
    const hRec = buildHarness([recRow]);
    hRec.wallet.getOperation.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'failed' },
    });
    const origRecFind = hRec.tx.paymentSettlement.findUnique;
    hRec.tx.paymentSettlement.findUnique = vi.fn(async (args: any) => {
      const snap = await origRecFind(args);
      // Concurrent worker steals lease right after findUnique snapshot is read!
      recRow.settlement.leaseToken = randomUUID();
      recRow.settlement.leaseVersion = 99;
      return snap;
    });
    await expect(hRec.service.processDueSettlements(20, t0)).resolves.toBe(0);
    expect(recRow.settlement.status).toBe('processing');
    expect(recRow.settlement.leaseVersion).toBe(99);
    expect(hRec.orders.releaseSettlementClaim).not.toHaveBeenCalled();

    // Step 1 claimPrep + stageAndFlushOrphanClaimRelease CAS abort when lease changes between read and write:
    const prepRow = makeOrderRow();
    const orphanRow = makeOrderRow({
      settlement: {
        status: 'cancelled',
        orderClaimId: 'claim-orphan-1',
      },
    });
    const hPrep = buildHarness([prepRow, orphanRow]);
    const origPrepFind = hPrep.tx.paymentSettlement.findUnique;
    hPrep.tx.paymentSettlement.findUnique = vi.fn(async (args: any) => {
      const snap = await origPrepFind(args);
      const target = hPrep.settlements.get(args.where.id)!;
      target.leaseToken = randomUUID();
      target.leaseVersion = 77;
      return snap;
    });
    await expect(hPrep.service.processDueSettlements(20, t0)).resolves.toBe(0);
    expect(prepRow.settlement.orderClaimId).toBeNull();
    expect(hPrep.orders.claimSettlement).not.toHaveBeenCalled();
    expect(orphanRow.settlement.orderClaimId).toBe('claim-orphan-1');
    expect(orphanRow.settlement.pendingReleaseClaimId).toBeNull();
    expect(hPrep.orders.releaseSettlementClaim).not.toHaveBeenCalled();
  });

  it('clears tombstoned orderClaimId on CLAIM_RELEASED denial and advances to next claimGeneration on subsequent sweep (PR #116 P1 #10)', async () => {
    const row = makeOrderRow({
      settlement: {
        claimGeneration: 1,
      },
    });
    row.settlement.orderClaimId = `settlement-claim:${row.payment.id}:1`;
    const h = buildHarness([row]);
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const transferId = randomUUID();

    h.orders.claimSettlement.mockResolvedValueOnce({
      outcome: 'denied',
      denyCode: 'CLAIM_RELEASED',
      hasOpenDispute: false,
      settlementEligibleAt: row.settlement.releaseAt,
      reason: 'Settlement claim was already released',
    });

    await expect(h.service.processDueSettlements(20, t0)).resolves.toBe(0);
    expect(row.settlement.orderClaimId).toBeNull();
    expect(row.settlement.nextRetryAt).toEqual(t0);

    h.orders.claimSettlement.mockImplementationOnce(async (_orderId: string, body: { claimId: string }) => ({
      outcome: 'claimed',
      claimId: body.claimId,
      paymentFlow: 'upfront_escrow',
      settlementEligibleAt: row.settlement.releaseAt,
    }));
    h.wallet.disburseSettlement.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId, amount: '350000' },
    });

    const t1 = new Date(t0.getTime() + 1_000);
    await expect(h.service.processDueSettlements(20, t1)).resolves.toBe(1);
    expect(h.orders.claimSettlement).toHaveBeenNthCalledWith(2, row.payment.orderId, {
      paymentId: row.payment.id,
      claimId: `settlement-claim:${row.payment.id}:2`,
    });
    expect(row.settlement.claimGeneration).toBe(2);
    expect(row.settlement.status).toBe('settled');
  });
});
