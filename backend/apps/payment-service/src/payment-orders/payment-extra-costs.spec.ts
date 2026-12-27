import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  ReserveExtraCostPaymentResult,
  SettlementClaimResult,
  SettlementReleaseResult,
} from '../common/clients/order-eligibility.client.js';
import { OrderEventsService } from '../order-events/order-events.service.js';
import { PaymentOrdersController } from './payment-orders.controller.js';
import { PaymentOrdersService } from './payment-orders.service.js';
import { SettlementDisbursementService } from './settlement-disbursement.service.js';

const customerId = randomUUID();
const workerId = randomUUID();
const orderId = randomUUID();

function approvedExtraCost(extraCostId: string, overrides: Record<string, unknown> = {}) {
  return {
    orderId,
    orderStatus: 'in_progress',
    customerUserId: customerId,
    workerUserId: workerId,
    extraCostId,
    itemName: 'Thay tụ điều hòa',
    amount: 150000n,
    status: 'approved',
    paymentState: 'unpaid',
    approvedAt: new Date('2026-11-29T10:00:00.000Z'),
    ...overrides,
  };
}

function buildExtraCostHarness(initialPayment: Partial<Record<string, unknown>> = {}) {
  const paymentId = randomUUID();
  const state = {
    payment: {
      id: paymentId,
      orderId,
      customerUserId: customerId,
      workerUserId: workerId,
      baseAmount: 350000n,
      amount: 350000n,
      commissionRatePercent: '10.00',
      platformFee: 35000n,
      workerEarning: 315000n,
      status: 'succeeded',
      method: 'point',
      orderCompletedAt: null,
      paidAt: new Date('2026-11-29T09:00:00.000Z'),
      ...initialPayment,
    } as Record<string, any>,
    extraCharges: [] as Array<Record<string, any>>,
    attempts: [
      {
        id: randomUUID(),
        paymentId,
        extraChargeId: null,
        attemptNo: 1,
        method: 'point',
        provider: 'wallet_internal',
        status: 'succeeded',
      },
    ] as Array<Record<string, any>>,
    settlement: {
      id: randomUUID(),
      paymentId,
      status: 'pending',
      grossAmount: 350000n,
      platformFee: 35000n,
      workerEarning: 315000n,
      releaseAt: null,
      disputeFrozenAt: null,
      nextRetryAt: new Date('2026-11-29T09:00:00.000Z'),
      settledAt: null,
      walletTransferId: null,
      failureReason: null,
    } as Record<string, any>,
    outboxEvents: [] as Array<Record<string, any>>,
  };

  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: state.payment.id }]),
    payment: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.id && where.id === state.payment.id) return state.payment;
        if (where.orderId && where.orderId === state.payment.orderId) return state.payment;
        return null;
      }),
      update: vi.fn(async ({ data }) => Object.assign(state.payment, data)),
      updateMany: vi.fn(),
    },
    paymentExtraCharge: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.id) return state.extraCharges.find((c) => c.id === where.id) ?? null;
        if (where.extraCostId) {
          return state.extraCharges.find((c) => c.extraCostId === where.extraCostId) ?? null;
        }
        return null;
      }),
      upsert: vi.fn(async ({ where, create, update }) => {
        const existing = state.extraCharges.find((c) => c.extraCostId === where.extraCostId);
        if (existing) {
          return Object.assign(existing, update);
        }
        const created = {
          id: randomUUID(),
          paidAt: null,
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...create,
        };
        state.extraCharges.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }) => {
        const found = state.extraCharges.find((c) => c.id === where.id);
        if (!found) throw new Error('extraCharge missing');
        return Object.assign(found, data);
      }),
    },
    paymentAttempt: {
      aggregate: vi.fn(async () => ({
        _max: {
          attemptNo: state.attempts.reduce((max, a) => Math.max(max, a.attemptNo), 0) || null,
        },
      })),
      create: vi.fn(async ({ data }) => {
        const attempt = {
          id: randomUUID(),
          extraChargeId: null,
          attemptedAt: new Date(),
          nextRetryAt: new Date(),
          ...data,
        };
        state.attempts.push(attempt);
        return attempt;
      }),
      findFirst: vi.fn(async ({ where }) => {
        const matches = state.attempts.filter(
          (a) =>
            a.paymentId === where.paymentId &&
            (where.extraChargeId === undefined || a.extraChargeId === where.extraChargeId) &&
            (where.method === undefined || a.method === where.method) &&
            (where.status === undefined || a.status === where.status),
        );
        return matches.sort((a, b) => b.attemptNo - a.attemptNo)[0] ?? null;
      }),
      findUnique: vi.fn(async ({ where }) => state.attempts.find((a) => a.id === where.id) ?? null),
      update: vi.fn(async ({ where, data }) => {
        const found = state.attempts.find((a) => a.id === where.id);
        if (!found) throw new Error('attempt missing');
        return Object.assign(found, data);
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        for (const a of state.attempts) {
          if (
            (where.id === undefined || a.id === where.id) &&
            (where.status === undefined || a.status === where.status)
          ) {
            Object.assign(a, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    paymentSettlement: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.id === state.settlement.id || where.paymentId === state.settlement.paymentId) {
          return state.settlement;
        }
        return null;
      }),
      upsert: vi.fn(async ({ create, update }) => {
        Object.assign(state.settlement, state.settlement ? update : create);
        return state.settlement;
      }),
      update: vi.fn(async ({ data }) => Object.assign(state.settlement, data)),
      updateMany: vi.fn(async ({ data }) => {
        Object.assign(state.settlement, data);
        return { count: 1 };
      }),
    },
    refund: {
      count: vi.fn(async () => 0),
      aggregate: vi.fn(async () => ({ _sum: { amountVnd: 0n } })),
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }) => ({ id: randomUUID(), ...data })),
    },
  };

  const database = {
    client: {
      $transaction: (cb: (t: typeof tx) => unknown) => cb(tx),
      payment: {
        findUnique: tx.payment.findUnique,
      },
      paymentExtraCharge: {
        findUnique: tx.paymentExtraCharge.findUnique,
      },
      paymentAttempt: {
        findMany: vi.fn(async () => state.attempts.filter((a) => a.status === 'processing')),
        updateMany: tx.paymentAttempt.updateMany,
      },
      paymentSettlement: {
        findUnique: vi.fn(async ({ where }) =>
          where.id === state.settlement.id ? { ...state.settlement, payment: state.payment } : null,
        ),
        findMany: vi.fn(async () => [{ ...state.settlement, payment: state.payment }]),
        updateMany: tx.paymentSettlement.updateMany,
      },
    },
  };

  const orders = {
    getEligibility: vi.fn(),
    getExtraCost: vi.fn(),
    reserveExtraCostPayment: vi.fn(
      async (
        targetOrderId: string,
        targetExtraCostId: string,
        attemptId: string,
      ): Promise<ReserveExtraCostPaymentResult> => {
        const charge = state.extraCharges.find((c) => c.extraCostId === targetExtraCostId);
        return {
          outcome: 'reserved',
          extraCost: {
            orderId: targetOrderId,
            orderStatus: 'in_progress',
            customerUserId: customerId,
            workerUserId: workerId,
            extraCostId: targetExtraCostId,
            amount: charge?.amount ?? 150000n,
            status: 'approved',
            paymentState: 'pending',
            activePaymentAttemptId: attemptId,
            approvedAt: new Date('2026-11-29T10:00:00.000Z'),
          },
        };
      },
    ),
    releaseExtraCostPayment: vi.fn(async () => 'ok' as const),
    claimSettlement: vi.fn(
      async (_orderId: string, body: { claimId: string }): Promise<SettlementClaimResult> => ({
        outcome: 'claimed',
        claimId: body.claimId,
        paymentFlow: 'upfront_escrow',
        settlementEligibleAt: state.settlement.releaseAt ?? null,
      }),
    ),
    releaseSettlementClaim: vi.fn(
      async (_orderId: string, body: { settled: boolean }): Promise<SettlementReleaseResult> => ({
        outcome: body.settled ? 'settled' : 'released',
        settlementClaimState: body.settled ? 'settled' : 'none',
      }),
    ),
  };
  const wallet = {
    debitPayment: vi.fn(),
    getOperation: vi.fn(),
    disburseSettlement: vi.fn(),
    collectCommission: vi.fn(),
  };
  const outbox = {
    enqueue: vi.fn(async (_tx, event) => {
      state.outboxEvents.push(event);
    }),
  };
  const refunds = {
    execute: vi.fn().mockResolvedValue(undefined),
  };
  const query = {
    findById: vi.fn(async () => ({
      id: state.payment.id,
      baseAmount: state.payment.baseAmount.toString(),
      amount: state.payment.amount.toString(),
      platformFee: state.payment.platformFee.toString(),
      workerEarning: state.payment.workerEarning.toString(),
      extraCharges: state.extraCharges.map((c) => ({
        id: c.id,
        extraCostId: c.extraCostId,
        amount: c.amount.toString(),
        status: c.status,
      })),
    })),
  };

  const service = new PaymentOrdersService(
    database as never,
    orders as never,
    wallet as never,
    outbox as never,
    query as never,
    refunds as never,
  );

  return { service, state, tx, database, orders, wallet, outbox, query, refunds };
}

describe('PaymentOrdersController.payExtraCostWithPoints', () => {
  it('routes POST :id/extra-costs/:extraCostId/pay-with-points with authenticated user ID', async () => {
    const paymentId = randomUUID();
    const extraCostId = randomUUID();
    const service = {
      payExtraCostWithPoints: vi.fn().mockResolvedValue({ id: paymentId, amount: '500000' }),
    };
    const controller = new PaymentOrdersController(service as never);

    const res = await controller.payExtraCostWithPoints(
      { userId: customerId, roles: ['customer'] } as never,
      paymentId,
      extraCostId,
      { confirm: true },
    );

    expect(service.payExtraCostWithPoints).toHaveBeenCalledWith(customerId, paymentId, extraCostId);
    expect(res).toMatchObject({
      statusCode: 200,
      message: 'Extra cost point payment processed',
      data: { id: paymentId, amount: '500000' },
    });
  });
});

describe('PaymentOrdersService.payExtraCostWithPoints', () => {
  it('allows confirmed-order checkout only for an explicit inspection decision and matching reservation', async () => {
    const h = buildExtraCostHarness({inspectionPolicyVersion:'inspection-v1', inspectionFeeSnapshot:0n});
    const extraCostId = randomUUID();
    const inspectionDecisionId = randomUUID();
    const details = approvedExtraCost(extraCostId, {orderStatus:'confirmed',inspectionDecisionId});
    h.orders.getExtraCost.mockResolvedValue(details);
    h.orders.reserveExtraCostPayment.mockImplementation(async (_orderId, _extraCostId, attemptId) => ({
      outcome:'reserved', extraCost: {...details, paymentState:'pending',activePaymentAttemptId:attemptId} as any,
    }));
    h.wallet.debitPayment.mockResolvedValue({outcome:'ok',status:200,data:{status:'completed'}});
    await h.service.payExtraCostWithPoints(customerId,h.state.payment.id,extraCostId);
    expect(h.wallet.debitPayment).toHaveBeenCalledTimes(1);
    expect(h.state.outboxEvents).toContainEqual(expect.objectContaining({
      eventType:'payment.extra_cost.succeeded',
      payload:expect.objectContaining({extraCostId,attemptId:h.state.attempts[1].id}),
    }));
  });

  it('never debits a confirmed order when the inspection decision is missing from read or reservation', async () => {
    const h = buildExtraCostHarness({inspectionPolicyVersion:'inspection-v1', inspectionFeeSnapshot:0n});
    const extraCostId = randomUUID();
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId,{orderStatus:'confirmed'}));
    await expect(h.service.payExtraCostWithPoints(customerId,h.state.payment.id,extraCostId)).rejects.toMatchObject({status:409});
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId,{orderStatus:'confirmed',inspectionDecisionId:randomUUID()}));
    h.orders.reserveExtraCostPayment.mockImplementation(async (_orderId,_extraId,attemptId)=>({
      outcome:'reserved',extraCost:approvedExtraCost(extraCostId,{orderStatus:'confirmed',paymentState:'pending',activePaymentAttemptId:attemptId}) as any,
    }));
    await expect(h.service.payExtraCostWithPoints(customerId,h.state.payment.id,extraCostId)).rejects.toMatchObject({status:409});
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
  });

  it('debits extra cost into ORDER_ESCROW (including HTTP fallback before RabbitMQ event), accumulates Payment & Settlement, recalculates fee/earning, and emits payment.extra_cost.succeeded', async () => {
    const h = buildExtraCostHarness({ commissionRatePercent: '12.50', platformFee: 43750n, workerEarning: 306250n });
    h.state.settlement.platformFee = 43750n;
    h.state.settlement.workerEarning = 306250n;

    const extraCostId = randomUUID();
    // Simulate HTTP call arriving before order.extra_cost.approved RabbitMQ message
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId, { amount: 150000n }));
    h.wallet.debitPayment.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed' },
    });

    const result = await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);

    // 350_000 + 150_000 = 500_000; 12.50% of 500_000 = 62_500 fee, 437_500 workerEarning
    expect(h.wallet.debitPayment).toHaveBeenCalledWith(customerId, {
      paymentId: h.state.payment.id,
      attemptId: h.state.attempts[1].id,
      workerUserId: workerId,
      grossAmount: '150000',
      isExtraCost: true,
      extraCostId,
    });
    expect(h.state.payment).toMatchObject({
      baseAmount: 350000n,
      amount: 500000n,
      platformFee: 62500n,
      workerEarning: 437500n,
      status: 'succeeded',
    });
    expect(h.state.settlement).toMatchObject({
      status: 'pending',
      grossAmount: 500000n,
      platformFee: 62500n,
      workerEarning: 437500n,
    });
    expect(h.state.extraCharges[0]).toMatchObject({
      extraCostId,
      amount: 150000n,
      status: 'succeeded',
      paidAt: expect.any(Date),
    });
    expect(h.state.outboxEvents).toContainEqual(
      expect.objectContaining({
        eventType: 'payment.extra_cost.succeeded',
        payload: expect.objectContaining({
          paymentId: h.state.payment.id,
          orderId,
          extraCostId,
          extraAmount: '150000',
          totalAmount: '500000',
          platformFee: '62500',
          workerEarning: '437500',
        }),
      }),
    );
    expect(result).toMatchObject({ amount: '500000', baseAmount: '350000' });

    // Replaying payExtraCostWithPoints for an already succeeded extraCostId is 100% idempotent
    h.wallet.debitPayment.mockClear();
    h.orders.getExtraCost.mockClear();
    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);
    expect(h.orders.getExtraCost).not.toHaveBeenCalled();
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    expect(h.state.payment.amount).toBe(500000n);
  });

  it('marks extraCharge failed without changing Payment.amount on INSUFFICIENT_FUNDS, emits payment.extra_cost.failed, and succeeds after top-up retry', async () => {
    const h = buildExtraCostHarness();
    const extraCostId = randomUUID();
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId, { amount: 150000n }));

    h.wallet.debitPayment.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'failed', failureCode: 'INSUFFICIENT_FUNDS' },
    });

    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);

    expect(h.state.extraCharges[0]).toMatchObject({
      extraCostId,
      status: 'failed',
      failureReason: 'INSUFFICIENT_FUNDS',
    });
    expect(h.state.attempts[1]).toMatchObject({
      attemptNo: 2,
      extraChargeId: h.state.extraCharges[0].id,
      status: 'failed',
      failureReason: 'INSUFFICIENT_FUNDS',
    });
    // Base payment and escrow settlement remain untouched!
    expect(h.state.payment.status).toBe('succeeded');
    expect(h.state.payment.amount).toBe(350000n);
    expect(h.state.settlement.grossAmount).toBe(350000n);
    expect(h.state.outboxEvents).toContainEqual(
      expect.objectContaining({
        eventType: 'payment.extra_cost.failed',
        payload: expect.objectContaining({
          orderId,
          extraCostId,
          extraAmount: '150000',
          failureReason: 'INSUFFICIENT_FUNDS',
        }),
      }),
    );

    // Customer tops up wallet and retries -> creates attemptNo 3 and succeeds
    h.wallet.debitPayment.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed' },
    });
    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);

    expect(h.state.attempts).toHaveLength(3);
    expect(h.state.attempts[2]).toMatchObject({ attemptNo: 3, status: 'succeeded' });
    expect(h.state.extraCharges[0].status).toBe('succeeded');
    expect(h.state.payment.amount).toBe(500000n);
    expect(h.state.settlement).toMatchObject({
      grossAmount: 500000n,
      platformFee: 50000n,
      workerEarning: 450000n,
    });
  });

  it('enforces authorization, order in_progress guard, approved status guard, and base payment succeeded guard', async () => {
    const h = buildExtraCostHarness();
    const extraCostId = randomUUID();
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId));

    // Wrong caller -> 404
    await expect(
      h.service.payExtraCostWithPoints(randomUUID(), h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 404 });

    // Order not in_progress -> 409
    h.orders.getExtraCost.mockResolvedValueOnce(
      approvedExtraCost(extraCostId, { orderStatus: 'awaiting_customer_confirmation' }),
    );
    await expect(
      h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });

    // Extra cost not approved -> 409
    h.orders.getExtraCost.mockResolvedValueOnce(
      approvedExtraCost(extraCostId, { status: 'pending_approval' }),
    );
    await expect(
      h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });

    // Base payment still pending -> 409
    const unpaidBase = buildExtraCostHarness({ status: 'pending' });
    unpaidBase.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId));
    await expect(
      unpaidBase.service.payExtraCostWithPoints(customerId, unpaidBase.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });

    // Cancelled local extra charge -> 409
    h.state.extraCharges.push({
      id: randomUUID(),
      paymentId: h.state.payment.id,
      extraCostId,
      orderId,
      amount: 150000n,
      status: 'cancelled',
    });
    await expect(
      h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('reuses in-flight attempt on unknown Wallet outcome and reconciles stale extra-charge attempts via resumeStaleAttempts()', async () => {
    const h = buildExtraCostHarness();
    const extraCostId = randomUUID();
    h.orders.getExtraCost.mockResolvedValue(approvedExtraCost(extraCostId, { amount: 150000n }));

    // Initial attempt times out and lookup misses -> stays processing
    h.wallet.debitPayment.mockResolvedValueOnce({ outcome: 'unknown', message: 'timeout' });
    h.wallet.getOperation.mockResolvedValueOnce({ outcome: 'missing' });

    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);

    expect(h.state.attempts).toHaveLength(2);
    const extraAttempt = h.state.attempts[1];
    expect(extraAttempt.status).toBe('processing');
    expect(extraAttempt.extraChargeId).toBe(h.state.extraCharges[0].id);
    expect(h.state.extraCharges[0].status).toBe('processing');
    expect(h.state.payment.amount).toBe(350000n);

    // Reconciler runs resumeStaleAttempts -> wallet timeout again, but getOperation confirms completed!
    h.wallet.debitPayment.mockResolvedValueOnce({ outcome: 'unknown', message: 'timeout' });
    h.wallet.getOperation.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `${h.state.payment.id}:${extraAttempt.id}`,
        status: 'completed',
      },
    });

    await expect(h.service.resumeStaleAttempts(1000)).resolves.toBe(1);

    expect(h.wallet.getOperation).toHaveBeenLastCalledWith(
      `${h.state.payment.id}:${extraAttempt.id}`,
    );
    expect(h.state.attempts).toHaveLength(2);
    expect(extraAttempt.status).toBe('succeeded');
    expect(h.state.extraCharges[0].status).toBe('succeeded');
    expect(h.state.payment).toMatchObject({
      amount: 500000n,
      platformFee: 50000n,
      workerEarning: 450000n,
    });
    expect(h.state.settlement).toMatchObject({
      grossAmount: 500000n,
      platformFee: 50000n,
      workerEarning: 450000n,
    });
  });

  it('completes the full extra-cost lifecycle: payExtraCostWithPoints -> OrderEventsService.onCompleted(finalTotalAmount) -> SettlementDisbursementService after 36h', async () => {
    const h = buildExtraCostHarness();
    const extraCostId1 = randomUUID();
    const extraCostId2 = randomUUID();

    h.orders.getExtraCost
      .mockResolvedValueOnce(approvedExtraCost(extraCostId1, { amount: 100000n }))
      .mockResolvedValueOnce(approvedExtraCost(extraCostId2, { amount: 50000n }));
    h.wallet.debitPayment.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed' },
    });

    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId1);
    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId2);

    // Base 350k + 100k + 50k = 500k
    expect(h.state.payment.amount).toBe(500000n);

    // Order completes with finalTotalAmount = 500_000
    const inbox = { register: vi.fn(), consume: vi.fn() };
    const commission = { snapshotFor: vi.fn() };
    const orderEvents = new OrderEventsService(
      inbox as never,
      commission as never,
      h.outbox as never,
    );
    const completedAt = '2026-11-29T12:00:00.000Z';
    await orderEvents.onCompleted(
      {
        orderId,
        customerUserId: customerId,
        workerUserId: workerId,
        agreedPrice: '350000.00',
        extraCostsTotal: '150000.00',
        finalTotalAmount: '500000.00',
        currency: 'VND',
        completedAt,
      },
      h.tx as never,
    );

    const expectedReleaseAt = new Date(new Date(completedAt).getTime() + 36 * 60 * 60 * 1000);
    expect(h.state.settlement.releaseAt).toEqual(expectedReleaseAt);

    // 36h elapses -> SettlementDisbursementService disburses the full 500k (450k worker, 50k fee)
    const transferId = randomUUID();
    h.orders.getEligibility.mockResolvedValue({
      orderId,
      customerUserId: customerId,
      workerUserId: workerId,
      status: 'completed',
      paymentState: 'paid',
      amount: 350000n,
      extraCostsTotal: 150000n,
      finalTotalAmount: 500000n,
      unpaidApprovedExtraCostCount: 0,
      currency: 'VND',
      isEligibleForPayment: false,
      isEligibleForSettlement: true,
      hasOpenDispute: false,
      completedAt: new Date(completedAt),
      settlementEligibleAt: expectedReleaseAt,
    });
    h.wallet.disburseSettlement.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      data: {
        operationId: `settlement:${h.state.payment.id}`,
        transferId,
        status: 'completed',
      },
    });

    const disbursement = new SettlementDisbursementService(
      h.database as never,
      h.orders as never,
      h.wallet as never,
      h.outbox as never,
    );
    const after36h = new Date(expectedReleaseAt.getTime() + 1_000);
    await expect(disbursement.processDueSettlements(20, after36h)).resolves.toBe(1);

    expect(h.wallet.disburseSettlement).toHaveBeenCalledWith({
      paymentId: h.state.payment.id,
      attemptNo: 1,
      workerUserId: workerId,
      grossAmount: '500000',
      workerEarning: '450000',
      platformFee: '50000',
    });
    expect(h.state.settlement).toMatchObject({
      status: 'settled',
      walletTransferId: transferId,
      grossAmount: 500000n,
      platformFee: 50000n,
      workerEarning: 450000n,
    });
    expect(h.state.outboxEvents).toContainEqual(
      expect.objectContaining({
        eventType: 'payment.settled',
        payload: expect.objectContaining({
          paymentId: h.state.payment.id,
          grossAmount: '500000',
          platformFee: '50000',
          workerEarning: '450000',
          walletTransferId: transferId,
        }),
      }),
    );
  });

  it('aborts without debiting Wallet when Order rejects reservation due to concurrent cancelExtraCost (PR #116 P1 #02)', async () => {
    const extraCostId = randomUUID();
    const h = buildExtraCostHarness();
    h.orders.getExtraCost.mockResolvedValueOnce(approvedExtraCost(extraCostId, { amount: 120000n }));
    h.orders.reserveExtraCostPayment.mockResolvedValueOnce({
      outcome: 'rejected',
      status: 409,
      message: "Extra cost status is 'cancelled' and cannot be reserved for payment",
    });
    h.wallet.getOperation.mockResolvedValueOnce({ outcome: 'missing' });

    await expect(
      h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });

    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    expect(h.state.payment.amount).toBe(350000n);
    expect(h.state.extraCharges[0].status).toBe('cancelled');
  });

  it('creates and executes an automatic compensation refund if Wallet already debited when Order rejects reservation (PR #116 P1 #02)', async () => {
    const extraCostId = randomUUID();
    const h = buildExtraCostHarness();
    h.orders.getExtraCost.mockResolvedValueOnce(approvedExtraCost(extraCostId, { amount: 120000n }));
    h.orders.reserveExtraCostPayment.mockResolvedValueOnce({
      outcome: 'rejected',
      status: 409,
      message: "Extra cost status is 'cancelled' and cannot be reserved for payment",
    });
    h.wallet.getOperation.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed', transferId: randomUUID() },
    });

    await expect(
      h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId),
    ).rejects.toMatchObject({ status: 409 });

    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    expect(h.state.payment.amount).toBe(350000n);
    expect(h.state.extraCharges[0].status).toBe('cancelled');
    expect(h.tx.refund.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paymentId: h.state.payment.id,
        amountVnd: 120000n,
        idempotencyKey: `extra-cost-comp:${extraCostId}`,
        isExtraCostCompensation: true,
        status: 'needs_review',
      }),
    });
    expect(h.refunds.execute).toHaveBeenCalledTimes(1);
  });

  it('defers without calling Wallet on unknown Order reservation timeout and retries idempotently via resumeStaleAttempts (PR #116 P1 #02)', async () => {
    const extraCostId = randomUUID();
    const h = buildExtraCostHarness();
    h.orders.getExtraCost.mockResolvedValueOnce(approvedExtraCost(extraCostId, { amount: 100000n }));
    h.orders.reserveExtraCostPayment.mockResolvedValueOnce({
      outcome: 'unknown',
      message: 'Order service is unreachable',
    });

    await h.service.payExtraCostWithPoints(customerId, h.state.payment.id, extraCostId);
    expect(h.wallet.debitPayment).not.toHaveBeenCalled();
    const extraAttempts = h.state.attempts.filter((a) => a.extraChargeId !== null);
    expect(extraAttempts).toHaveLength(1);
    const firstAttemptId = extraAttempts[0].id;
    expect(extraAttempts[0].status).toBe('processing');
    expect(h.state.extraCharges[0].status).toBe('processing');

    // Reconciler resumes with the exact same attemptId -> reservation succeeds -> Wallet debits
    h.wallet.debitPayment.mockResolvedValueOnce({
      outcome: 'ok',
      status: 200,
      data: { status: 'completed' },
    });
    await expect(h.service.resumeStaleAttempts(1000)).resolves.toBe(1);

    expect(h.orders.reserveExtraCostPayment).toHaveBeenLastCalledWith(
      orderId,
      extraCostId,
      firstAttemptId,
    );
    expect(h.state.extraCharges[0].status).toBe('succeeded');
    expect(h.state.payment.amount).toBe(450000n);
  });
});
