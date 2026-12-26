import type { WalletTransaction } from '../../types/wallet.types';
import { workerPayment } from '../../worker/__tests__/fixtures';
import { workerFinancialSummary } from '../worker-financial-summary';

const now = new Date('2026-11-20T18:00:00Z');
const paid = { ...workerPayment, status: 'succeeded' as const, paidAt: '2026-11-20T10:00:00Z' };
const commission: WalletTransaction = { id: 'tx-1', type: 'commission_debit', amount: '30000', status: 'completed', referenceId: paid.id, description: null, createdAt: '2026-11-20T10:00:00Z' };
it('uses server allocations, reconciles collected cash commission by payment ID, and deduplicates records', () => {
  const point = { ...paid, id: 'point-1', orderId: 'order-2', method: 'point' as const };
  const summary = workerFinancialSummary([paid, point, paid], [commission, commission], { userId: 'worker-1', now });
  expect(summary).toEqual({ weeklyEarnings: '300000', completedJobs: 2, commissionPaid: '80000', cashCommissionDue: '20000', pendingSettlement: '0' });
});
it('excludes other workers, unpaid income and old weeks while preserving large amounts', () => {
  const summary = workerFinancialSummary([
    { ...paid, id: 'other', workerUserId: 'other-worker' },
    { ...paid, id: 'old', orderId: 'old-order', paidAt: '2025-01-01', orderCompletedAt: '2025-01-01' },
    workerPayment,
  ], [], { userId: 'worker-1', now });
  expect(summary.weeklyEarnings).toBe('0');
  expect(summary.completedJobs).toBe(1);
  const large = workerFinancialSummary([{ ...paid, workerEarning: '9007199254740993' }], [], { userId: 'worker-1', now });
  expect(large.weeklyEarnings).toBe('9007199254740993');
});

it.each([
  { status: 'refunded', refundedAmount: '200000', recoveryAmount: '150000', weeklyEarnings: '0', commissionPaid: '0' },
  { status: 'partially_refunded', refundedAmount: '100000', recoveryAmount: '75000', weeklyEarnings: '75000', commissionPaid: '25000' },
] as const)('subtracts a $status Point refund from earnings and commission', ({ status, refundedAmount, recoveryAmount, weeklyEarnings, commissionPaid }) => {
  const point = { ...paid, method: 'point' as const, status, refundedAmount };
  const recovery: WalletTransaction = { ...commission, id: 'refund-1', type: 'refund_recovery', referenceId: point.id, amount: recoveryAmount };
  const summary = workerFinancialSummary([point], [recovery, recovery], { userId: 'worker-1', now });
  expect(summary.weeklyEarnings).toBe(weeklyEarnings);
  expect(summary.commissionPaid).toBe(commissionPaid);
});

it('does not show stale earnings while a completed refund is missing from the worker ledger', () => {
  const point = { ...paid, method: 'point' as const, status: 'partially_refunded' as const, refundedAmount: '100000' };
  expect(() => workerFinancialSummary([point], [], { userId: 'worker-1', now })).toThrow('Dữ liệu hoàn tiền chưa đồng bộ');
});

it('excludes a fully refunded escrow cancelled before disbursement without requiring worker recovery', () => {
  const refunded = {
    ...paid,
    id: 'refunded-before-disbursement',
    orderId: 'cancelled-order',
    method: 'point' as const,
    status: 'refunded' as const,
    amount: '12355560',
    refundedAmount: '12355560',
    platformFee: '1235556',
    workerEarning: '11120004',
    orderCompletedAt: null,
    escrowStatus: 'refunded' as const,
    settlement: { status: 'cancelled', grossAmount: '12355560', platformFee: '1235556', workerEarning: '11120004', releaseAt: null, settledAt: null, disputeFrozenAt: null },
  };
  const active = { ...paid, method: 'point' as const, amount: '180000', platformFee: '18000', workerEarning: '162000', escrowStatus: 'held' as const };
  expect(workerFinancialSummary([refunded, active], [], { userId: 'worker-1', now })).toEqual({
    weeklyEarnings: '162000',
    completedJobs: 1,
    commissionPaid: '18000',
    cashCommissionDue: '0',
    pendingSettlement: '162000',
  });
  expect(() => workerFinancialSummary([{ ...refunded, settlement: { ...refunded.settlement, settledAt: '2026-11-19T10:00:00Z' } }], [], { userId: 'worker-1', now })).toThrow('Dữ liệu hoàn tiền chưa đồng bộ');
});

it('sums pending escrow settlement worker earnings and excludes released, refunded, and cash payments', () => {
  const heldOrder = {
    ...paid,
    id: 'escrow-held',
    orderId: 'order-held',
    method: 'point' as const,
    amount: '500000',
    platformFee: '50000',
    workerEarning: '450000',
    escrowStatus: 'held' as const,
    settlement: {
      status: 'pending',
      grossAmount: '500000',
      platformFee: '50000',
      workerEarning: '450000',
      releaseAt: '2026-11-22T00:00:00Z',
      settledAt: null,
      disputeFrozenAt: null,
    },
  };
  const frozenOrder = {
    ...paid,
    id: 'escrow-frozen',
    orderId: 'order-frozen',
    method: 'point' as const,
    amount: '200000',
    platformFee: '20000',
    workerEarning: '180000',
    escrowStatus: 'frozen_dispute' as const,
    settlement: {
      status: 'pending',
      grossAmount: '200000',
      platformFee: '20000',
      workerEarning: '180000',
      releaseAt: '2026-11-22T00:00:00Z',
      settledAt: null,
      disputeFrozenAt: '2026-11-20T12:00:00Z',
    },
  };
  const releasedOrder = {
    ...paid,
    id: 'escrow-released',
    orderId: 'order-released',
    method: 'point' as const,
    escrowStatus: 'released' as const,
    settlement: {
      status: 'settled',
      grossAmount: '200000',
      platformFee: '20000',
      workerEarning: '180000',
      releaseAt: '2026-11-19T00:00:00Z',
      settledAt: '2026-11-19T00:05:00Z',
      disputeFrozenAt: null,
    },
  };
  const summary = workerFinancialSummary([heldOrder, frozenOrder, releasedOrder, paid], [], { userId: 'worker-1', now });
  expect(summary.pendingSettlement).toBe('630000');
});
