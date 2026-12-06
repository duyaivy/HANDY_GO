import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OrdersService } from './orders.service.js';
import { ORDER_ERROR_CODES } from '../common/constants/order-errors.js';

function createFixture(orderOverrides: Record<string, any> = {}, extraCost?: Record<string, any>) {
  const order = {
    id: '55555555-5555-5555-5555-555555555555',
    orderCode: 'ORD-20261202-PR116',
    serviceRequestId: '33333333-3333-3333-3333-333333333333',
    bookingProposalId: '44444444-4444-4444-4444-444444444444',
    customerUserId: '11111111-1111-1111-1111-111111111111',
    workerUserId: '22222222-2222-2222-2222-222222222222',
    serviceId: '66666666-6666-6666-6666-666666666666',
    selectionSource: 'bid',
    agreedPrice: { toString: () => '300000' },
    extraCostsTotal: { toString: () => '0' },
    agreedScope: 'Sửa điều hòa',
    scheduledAt: null,
    addressText: '123 Đường ABC',
    latitude: { toString: () => '16.05' },
    longitude: { toString: () => '108.20' },
    status: 'confirmed',
    paymentState: 'unpaid',
    paymentFlow: 'upfront_escrow',
    settlementClaimState: 'none',
    settlementClaimId: null,
    completedAt: null,
    firstCompletedAt: null,
    version: 1,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...orderOverrides,
  };

  const tx: any = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    order: {
      findUnique: vi.fn(async () => order),
      findUniqueOrThrow: vi.fn(async () => order),
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(async ({ data }: any) => {
        Object.assign(order, {
          ...data,
          version: order.version + (data.version?.increment ?? 0),
        });
        return { count: 1 };
      }),
    },
    orderStatusHistory: {
      create: vi.fn(async ({ data }: any) => ({ id: 'hist-1', createdAt: new Date(), ...data })),
    },
    orderExtraCost: {
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => extraCost ?? null),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async () => extraCost),
    },
    orderEvidence: {
      count: vi.fn(async () => 1),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
  };

  const prisma = {
    $transaction: vi.fn(async (cb: (client: any) => Promise<any>) => cb(tx)),
  };
  const outbox = { createEvent: vi.fn().mockResolvedValue(undefined) };
  const service = new OrdersService(prisma as never, outbox as never);

  return { service, order, tx, outbox };
}

describe('OrdersService HG-99 PR #116 Guards', () => {
  it('allows legacy_postpaid orders to start and confirmCompletion while unpaid, while still blocking upfront_escrow orders (PR #116 P1 #01)', async () => {
    const legacyStart = createFixture({
      paymentFlow: 'legacy_postpaid',
      status: 'confirmed',
      paymentState: 'unpaid',
    });
    const started = await legacyStart.service.start(
      legacyStart.order.id,
      legacyStart.order.workerUserId,
    );
    expect(started.status).toBe('in_progress');

    const legacyComplete = createFixture({
      paymentFlow: 'legacy_postpaid',
      status: 'awaiting_customer_confirmation',
      paymentState: 'unpaid',
    });
    const completed = await legacyComplete.service.confirmCompletion(
      legacyComplete.order.id,
      legacyComplete.order.customerUserId,
    );
    expect(completed.status).toBe('completed');

    // Post-cutover upfront_escrow order still rejects unpaid start & confirmCompletion
    const upfrontStart = createFixture({
      paymentFlow: 'upfront_escrow',
      status: 'confirmed',
      paymentState: 'unpaid',
    });
    await expect(
      upfrontStart.service.start(upfrontStart.order.id, upfrontStart.order.workerUserId),
    ).rejects.toThrow(ConflictException);

    const upfrontComplete = createFixture({
      paymentFlow: 'upfront_escrow',
      status: 'awaiting_customer_confirmation',
      paymentState: 'unpaid',
    });
    await expect(
      upfrontComplete.service.confirmCompletion(
        upfrontComplete.order.id,
        upfrontComplete.order.customerUserId,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks cancelExtraCost when Payment holds an active reservation (paymentState=pending / activePaymentAttemptId != null) (PR #116 P1 #02)', async () => {
    const extraCost = {
      id: '77777777-7777-7777-7777-777777777777',
      orderId: '55555555-5555-5555-5555-555555555555',
      itemName: 'Thay tụ',
      amount: { toString: () => '100000' },
      reason: 'Hỏng tụ',
      createdByUserId: '22222222-2222-2222-2222-222222222222',
      status: 'approved',
      paymentState: 'pending',
      activePaymentAttemptId: 'attempt-in-flight',
      version: 2,
    };
    const f = createFixture({ status: 'in_progress', paymentState: 'paid' }, extraCost);

    await expect(
      f.service.cancelExtraCost(f.order.id, extraCost.id, f.order.customerUserId),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: ORDER_ERROR_CODES.EXTRA_COST_PAYMENT_IN_PROGRESS,
      }),
    });
    expect(f.tx.orderExtraCost.updateMany).not.toHaveBeenCalled();
  });

  it('blocks customer dispute() with 409 SETTLEMENT_IN_PROGRESS when settlementClaimState=claimed, and allows dispute once settled (PR #116 P1 #03)', async () => {
    const completedAt = new Date(Date.now() - 40 * 3600 * 1000);
    const claimedFixture = createFixture({
      status: 'completed',
      paymentState: 'paid',
      completedAt,
      settlementClaimState: 'claimed',
      settlementClaimId: 'settlement-claim:pay-1:1',
    });

    await expect(
      claimedFixture.service.dispute(claimedFixture.order.id, claimedFixture.order.customerUserId, {
        reason: 'Chất lượng sửa chữa chưa đạt yêu cầu',
      }),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: ORDER_ERROR_CODES.SETTLEMENT_IN_PROGRESS,
      }),
    });
    expect(claimedFixture.tx.order.updateMany).not.toHaveBeenCalled();

    // Once settlement is finalized ('settled'), customer can open post-settlement dispute within 7d window
    const settledFixture = createFixture({
      status: 'completed',
      paymentState: 'paid',
      completedAt,
      settlementClaimState: 'settled',
      settlementClaimId: 'settlement-claim:pay-1:1',
    });
    const disputed = await settledFixture.service.dispute(
      settledFixture.order.id,
      settledFixture.order.customerUserId,
      { reason: 'Máy lạnh chảy nước lại sau 2 ngày' },
    );
    expect(disputed.status).toBe('disputed');
  });
});
