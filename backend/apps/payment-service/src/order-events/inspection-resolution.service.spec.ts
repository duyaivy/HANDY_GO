import { describe, it, expect } from 'vitest';
import { allocateInspectionRefund } from './inspection-resolution.service.js';

describe('Inspection refund allocation T07', () => {
  it('retains the immutable fee and refunds all paid repair/extra amounts less prior refunds', () => {
    expect(allocateInspectionRefund(350000n, 50000n, 'valid_inspection_fee', 10000n))
      .toEqual({ target: 300000n, remaining: 290000n, entitlement: 50000n });
  });
  it('no fee or zero fee refunds all remaining', () => {
    expect(allocateInspectionRefund(300000n, 50000n, 'no_inspection_fee', 10000n).remaining).toBe(290000n);
    expect(allocateInspectionRefund(300000n, 0n, 'valid_inspection_fee', 0n).remaining).toBe(300000n);
  });
  it('handles zero refund and rejects conflicting money before reserving', () => {
    expect(allocateInspectionRefund(50000n, 50000n, 'valid_inspection_fee', 0n).remaining).toBe(0n);
    expect(() => allocateInspectionRefund(100n, 101n, 'valid_inspection_fee', 0n)).toThrow();
    expect(() => allocateInspectionRefund(100n, 50n, 'valid_inspection_fee', 51n)).toThrow();
  });
});

import { vi } from 'vitest';
import { InspectionResolutionService } from './inspection-resolution.service.js';

describe('Inspection resolution durable intent', () => {
  const paymentId = '11111111-1111-4111-8111-111111111111';
  const orderId = '22222222-2222-4222-8222-222222222222';
  const customer = '33333333-3333-4333-8333-333333333333';
  const worker = '44444444-4444-4444-8444-444444444444';
  const decisionId = '55555555-5555-4555-8555-555555555555';
  const now = new Date();
  const source = {
    orderId, customerUserId: customer, workerUserId: worker, decisionId,
    disposition: 'valid_inspection_fee' as const, inspectionFeeSnapshot: 50000n,
    orderStatus: 'cancelled' as const, appealDeadlineAt: new Date(now.getTime()+86400000), appealResolvedAt: null,
  };
  function setup() {
    let intent: any = null;
    const payment: any = { id: paymentId, orderId, customerUserId: customer, workerUserId: worker, inspectionPolicyVersion: 'inspection-v1', inspectionFeeSnapshot: 50000n,
      paymentFlow: 'upfront_escrow', status: 'succeeded', method: 'point', paidAt: now, baseAmount: 300000n, amount: 350000n };
    const refunds: any[] = [];
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      payment: { findUnique: vi.fn(async () => payment), findUniqueOrThrow: vi.fn(async () => payment), update: vi.fn(async ({data}) => Object.assign(payment,data)) },
      paymentInspectionResolution: { findUnique: vi.fn(async () => intent), findUniqueOrThrow: vi.fn(async () => intent),
        create: vi.fn(async ({data}) => intent = { ...data, state: 'pending_verification' }), update: vi.fn(async ({data}) => Object.assign(intent,data)) },
      paymentSettlement: { findUnique: vi.fn().mockResolvedValue({ status: 'pending' }), updateMany: vi.fn().mockResolvedValue({count:1}) },
      paymentAttempt: { count: vi.fn().mockResolvedValue(0) },
      paymentExtraCharge: { aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 50000n } }) },
      refund: { findMany: vi.fn(async () => refunds), create: vi.fn(async ({data}) => { const row={...data,id:'refund-'+refunds.length};refunds.push(row);return row; }) },
    };
    const db = { client: { $transaction: vi.fn(async cb => cb(tx)) } };
    const outbox = { enqueue: vi.fn() };
    const service = new InspectionResolutionService(db as never, {} as never, outbox as never);
    const event = { orderId, customerUserId: customer, workerUserId: worker, decisionId, inspectionFeeSnapshot: '50000', inspectionDisposition: 'valid_inspection_fee' };
    return { service, payment, tx, event, refunds, outbox, intent: () => intent };
  }
  it('records once and reserves the right funded amount only after source verification; repeat is a no-op', async () => {
    const h=setup();
    await h.service.record(h.event, h.tx as never);
    await h.service.record(h.event, h.tx as never);
    expect(h.tx.paymentInspectionResolution.create).toHaveBeenCalledTimes(1);
    expect(h.refunds).toHaveLength(0);
    await h.service.reserveVerified(paymentId, source, now);
    expect(h.refunds).toHaveLength(1);
    expect(h.refunds[0].amountVnd).toBe(300000n);
    await h.service.reserveVerified(paymentId, source, now);
    expect(h.refunds).toHaveLength(1);
    h.refunds[0].status='completed'; h.refunds[0].walletTransferId='66666666-6666-4666-8666-666666666666';
    await h.service.reserveVerified(paymentId, source, now);
    expect(h.intent().state).toBe('refund_verified');
  });
  it('holds the fee; a later worker-fault appeal refunds only the retained fee once', async () => {
    const h=setup();
    await h.service.record(h.event, h.tx as never);
    await h.service.reserveVerified(paymentId, source, now);
    h.refunds[0].status='completed'; h.refunds[0].walletTransferId='66666666-6666-4666-8666-666666666666';
    await h.service.reserveVerified(paymentId, source, now);
    const final={...source,disposition:'no_inspection_fee' as const,appealResolvedAt:now};
    await h.service.record({...h.event,inspectionDisposition:'no_inspection_fee'},h.tx as never,true);
    await h.service.reserveVerified(paymentId, final, now);
    expect(h.refunds.map(r=>r.amountVnd)).toEqual([300000n,50000n]);
    await h.service.reserveVerified(paymentId, final, now);
    expect(h.refunds).toHaveLength(2);
  });
  it('waits until the appeal deadline and then schedules exactly the fee without commission', async () => {
    const h=setup();
    await h.service.record(h.event,h.tx as never);
    await h.service.reserveVerified(paymentId,source,now);
    h.refunds[0].status='completed'; h.refunds[0].walletTransferId='66666666-6666-4666-8666-666666666666';
    await h.service.reserveVerified(paymentId,source,now);
    expect(h.intent().state).toBe('refund_verified');
    const later=new Date(now.getTime()+86400001);
    await h.service.reserveVerified(paymentId,{...source,orderStatus:'disputed'} as never,later);
    expect(h.intent().state).toBe('refund_verified');
    await h.service.reserveVerified(paymentId,source,later);
    expect(h.intent().state).toBe('settlement_ready');
    expect(h.tx.paymentSettlement.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({grossAmount:50000n,workerEarning:50000n,platformFee:0n,releaseAt:source.appealDeadlineAt}),
    }));
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
  });
  it('waits for unresolved attempts and never refunds based on a conflicting Order source', async () => {
    const h=setup();
    await h.service.record(h.event,h.tx as never);
    h.tx.paymentAttempt.count.mockResolvedValueOnce(1);
    await h.service.reserveVerified(paymentId,source,now);
    expect(h.refunds).toHaveLength(0);
    expect(h.intent().state).toBe('pending_verification');
    await h.service.reserveVerified(paymentId,{...source,inspectionFeeSnapshot:1n},now);
    expect(h.intent().state).toBe('needs_review');
    expect(h.refunds).toHaveLength(0);
  });
  it('accounts for prior verified refunds and refuses missing transfer evidence', async () => {
    const h=setup();
    await h.service.record(h.event,h.tx as never);
    h.refunds.push({id:'prior',amountVnd:10000n,status:'completed'});
    await h.service.reserveVerified(paymentId,source,now);
    expect(h.intent().state).toBe('needs_review');
    expect(h.refunds).toHaveLength(1);
    const ok=setup();
    await ok.service.record(ok.event,ok.tx as never);
    ok.refunds.push({id:'prior',amountVnd:10000n,status:'completed',walletTransferId:'66666666-6666-4666-8666-666666666666'});
    await ok.service.reserveVerified(paymentId,source,now);
    expect(ok.refunds[1].amountVnd).toBe(290000n);
  });
  it('unpaid cancellation creates no refund and an already fully retained fee creates no zero transfer', async () => {
    const h=setup();
    h.payment.status='pending';
    await h.service.record({...h.event,inspectionDisposition:'no_inspection_fee'},h.tx as never);
    await h.service.reserveVerified(paymentId,{...source,disposition:'no_inspection_fee',appealDeadlineAt:null},now);
    expect(h.intent().state).toBe('no_payment');
    expect(h.payment.status).toBe('cancelled');
    expect(h.refunds).toHaveLength(0);
    const paid=setup();
    paid.payment.amount=50000n; paid.payment.baseAmount=50000n;
    paid.tx.paymentExtraCharge.aggregate.mockResolvedValue({_sum:{amount:0n}});
    await paid.service.record(paid.event,paid.tx as never);
    await paid.service.reserveVerified(paymentId,source,now);
    expect(paid.intent().state).toBe('refund_verified');
    expect(paid.refunds).toHaveLength(0);
  });

});
