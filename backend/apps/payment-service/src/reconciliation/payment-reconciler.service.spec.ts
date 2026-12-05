import { describe, expect, it, vi } from 'vitest';
import { PaymentReconcilerService } from './payment-reconciler.service.js';

describe('PaymentReconcilerService', () => {
  it('executes settlements alongside existing reconciliation steps and isolates failures', async () => {
    const orders = {
      resumeStaleAttempts: vi.fn().mockResolvedValue(2),
      collectDueCommissions: vi.fn().mockResolvedValue(1),
    };
    const topups = { reconcile: vi.fn().mockResolvedValue({ checked: 0 }) };
    const payouts = { processBatch: vi.fn().mockResolvedValue(0) };
    const operations = {
      dailyReport: vi.fn().mockResolvedValue({ reportDate: new Date('2026-11-29T00:00:00.000Z') }),
    };
    const refunds = { resumeApproved: vi.fn().mockResolvedValue(0) };
    const settlements = { processDueSettlements: vi.fn().mockResolvedValue(3) };

    const reconciler = new PaymentReconcilerService(
      orders as never,
      topups as never,
      payouts as never,
      operations as never,
      refunds as never,
      settlements as never,
    );

    const summary = await reconciler.runOnce();
    expect(settlements.processDueSettlements).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({
      pointAttempts: 2,
      commissions: 1,
      settlements: 3,
      refunds: 0,
      payouts: 0,
      dailyReport: '2026-11-29',
    });

    settlements.processDueSettlements.mockRejectedValueOnce(new Error('db glitch'));
    const summaryAfterFailure = await reconciler.runOnce();
    expect(summaryAfterFailure.settlements).toBe('failed');
    expect(summaryAfterFailure.pointAttempts).toBe(2);
  });
});
