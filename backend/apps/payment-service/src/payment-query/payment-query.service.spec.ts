import { describe, expect, it, vi } from 'vitest';
import { PaymentQueryService } from './payment-query.service.js';

describe('PaymentQueryService', () => {
  it('returns the total of completed refunds with a payment without exposing refund rows', async () => {
    const payment = {
      id: 'payment-1',
      baseAmount: null,
      amount: 200000n,
      platformFee: 50000n,
      workerEarning: 150000n,
      method: 'point',
      status: 'partially_refunded',
      settlement: null,
      refunds: [{ amountVnd: 30000n }, { amountVnd: 70000n }],
    };
    const client = {
      payment: { findMany: vi.fn().mockResolvedValue([payment]), count: vi.fn().mockResolvedValue(1) },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    };
    const service = new PaymentQueryService({ client } as never);

    const result = await service.list('worker-1', { page: 1, limit: 100 } as never);

    expect(client.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          baseAmount: true,
          settlement: expect.any(Object),
          refunds: { where: { status: 'completed' }, select: { amountVnd: true } },
        }),
      }),
    );
    expect(result.items[0]).toMatchObject({
      baseAmount: '200000',
      amount: '200000',
      platformFee: '50000',
      workerEarning: '150000',
      refundedAmount: '100000',
      settlement: null,
      escrowStatus: 'not_held',
    });
    expect(result.items[0]).not.toHaveProperty('refunds');
  });

  it.each([
    {
      label: 'not_held before upfront payment',
      row: {
        id: 'p-pending',
        baseAmount: 350000n,
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        method: 'point',
        status: 'pending',
        settlement: null,
        refunds: [],
      },
      expectedEscrow: 'not_held',
      expectedSettlement: null,
    },
    {
      label: 'held while point payment is in ORDER_ESCROW',
      row: {
        id: 'p-held',
        baseAmount: 350000n,
        amount: 400000n,
        platformFee: 40000n,
        workerEarning: 360000n,
        method: 'point',
        status: 'succeeded',
        settlement: {
          status: 'pending',
          grossAmount: 400000n,
          platformFee: 40000n,
          workerEarning: 360000n,
          releaseAt: new Date('2026-11-30T12:00:00.000Z'),
          settledAt: null,
          disputeFrozenAt: null,
        },
        refunds: [],
      },
      expectedEscrow: 'held',
      expectedSettlement: {
        status: 'pending',
        grossAmount: '400000',
        platformFee: '40000',
        workerEarning: '360000',
        releaseAt: new Date('2026-11-30T12:00:00.000Z'),
        settledAt: null,
        disputeFrozenAt: null,
      },
    },
    {
      label: 'frozen_dispute while settlement has disputeFrozenAt',
      row: {
        id: 'p-frozen',
        baseAmount: 350000n,
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        method: 'point',
        status: 'succeeded',
        settlement: {
          status: 'pending',
          grossAmount: 350000n,
          platformFee: 35000n,
          workerEarning: 315000n,
          releaseAt: new Date('2026-11-30T12:00:00.000Z'),
          settledAt: null,
          disputeFrozenAt: new Date('2026-11-29T15:00:00.000Z'),
        },
        refunds: [],
      },
      expectedEscrow: 'frozen_dispute',
      expectedSettlement: {
        status: 'pending',
        grossAmount: '350000',
        platformFee: '35000',
        workerEarning: '315000',
        releaseAt: new Date('2026-11-30T12:00:00.000Z'),
        settledAt: null,
        disputeFrozenAt: new Date('2026-11-29T15:00:00.000Z'),
      },
    },
    {
      label: 'released once point settlement is settled',
      row: {
        id: 'p-released',
        baseAmount: 350000n,
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        method: 'point',
        status: 'succeeded',
        settlement: {
          status: 'settled',
          grossAmount: 350000n,
          platformFee: 35000n,
          workerEarning: 315000n,
          releaseAt: new Date('2026-11-30T12:00:00.000Z'),
          settledAt: new Date('2026-11-30T12:00:05.000Z'),
          disputeFrozenAt: null,
        },
        refunds: [],
      },
      expectedEscrow: 'released',
      expectedSettlement: {
        status: 'settled',
        grossAmount: '350000',
        platformFee: '35000',
        workerEarning: '315000',
        releaseAt: new Date('2026-11-30T12:00:00.000Z'),
        settledAt: new Date('2026-11-30T12:00:05.000Z'),
        disputeFrozenAt: null,
      },
    },
    {
      label: 'refunded once full refund completes or settlement is cancelled',
      row: {
        id: 'p-refunded',
        baseAmount: 350000n,
        amount: 350000n,
        platformFee: 35000n,
        workerEarning: 315000n,
        method: 'point',
        status: 'refunded',
        settlement: {
          status: 'cancelled',
          grossAmount: 350000n,
          platformFee: 35000n,
          workerEarning: 315000n,
          releaseAt: null,
          settledAt: null,
          disputeFrozenAt: null,
        },
        refunds: [{ amountVnd: 350000n }],
      },
      expectedEscrow: 'refunded',
      expectedSettlement: {
        status: 'cancelled',
        grossAmount: '350000',
        platformFee: '35000',
        workerEarning: '315000',
        releaseAt: null,
        settledAt: null,
        disputeFrozenAt: null,
      },
    },
  ])('serializes baseAmount, settlement, and derives escrowStatus ($label)', async ({ row, expectedEscrow, expectedSettlement }) => {
    const client = {
      payment: { findFirst: vi.fn().mockResolvedValue(row) },
    };
    const service = new PaymentQueryService({ client } as never);

    const actual = await service.findByOrder('ord-1', 'cust-1');
    expect(actual).toMatchObject({
      id: row.id,
      baseAmount: '350000',
      amount: row.amount.toString(),
      escrowStatus: expectedEscrow,
      settlement: expectedSettlement,
    });
  });
});
