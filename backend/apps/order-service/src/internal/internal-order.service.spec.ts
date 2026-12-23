import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InternalOrderService } from './internal-order.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RequestEligibilityResult } from '../../../../bidding-service/src/bids/services/request-eligibility-verifier.service.js';
import {
  ORDER_CONSTANTS,
  resolveSettlementHoldMs,
} from '../common/constants/order.constants.js';

describe('InternalOrderService (BE-03)', () => {
  let service: InternalOrderService;
  let prismaMock: {
    $transaction: ReturnType<typeof vi.fn>;
    $queryRaw: ReturnType<typeof vi.fn>;
    serviceRequest: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    order: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    orderDisputeResolution: {
      count: ReturnType<typeof vi.fn>;
    };
    orderExtraCost: {
      count: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    orderSettlementClaimTombstone: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };

  const mockRequestId = '11111111-1111-1111-1111-111111111111';
  const mockOrderId = '22222222-2222-2222-2222-222222222222';
  const mockCustomerId = 'cust-1111-1111';
  const mockWorkerId = 'work-2222-2222';

  beforeEach(() => {
    prismaMock = {
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(prismaMock)),
      $queryRaw: vi.fn().mockResolvedValue([]),
      serviceRequest: {
        findUnique: vi.fn(),
      },
      order: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      orderDisputeResolution: {
        count: vi.fn().mockResolvedValue(0),
      },
      orderExtraCost: {
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      orderSettlementClaimTombstone: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({}),
      },
    };

    service = new InternalOrderService(prismaMock as unknown as PrismaService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  describe('getBiddingEligibility (BE-03)', () => {
    it.each([0, 250000])('returns the current inspection fee %s and effective floor', async (inspectionFee) => {
      const minimumAllowedPrice = Math.max(150000, inspectionFee);
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: 'req-1', serviceId: 'service-1', customerUserId: 'customer-1',
        status: 'open_for_bidding', minimumBidPriceSnapshot: 150000, inspectionPolicyVersion: 'inspection-v1',
      });
      const catalog = { getInspectionPricing: vi.fn().mockResolvedValue({ inspectionFee, minimumAllowedPrice }) };
      const withInspection = new InternalOrderService(prismaMock as never, catalog as never);
      await expect(withInspection.getBiddingEligibility('req-1', 'worker-1')).resolves.toMatchObject({
        eligible: true, inspectionFee, inspectionPolicyVersion: 'inspection-v1', minimumAllowedPrice,
      });
    });

    it('returns eligible=true and compatible contract when request is open for bidding', async () => {
      const futureDate = new Date(Date.now() + 24 * 3600 * 1000);
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        status: 'open_for_bidding',
        biddingClosesAt: futureDate,
        serviceId: 'srv-1',
        customerUserId: mockCustomerId,
        minimumBidPriceSnapshot: { toString: () => '150000' },
      });

      const response = await service.getBiddingEligibility(mockRequestId, mockWorkerId);

      // Verify BE-03 contract fields
      expect(response.eligible).toBe(true);
      expect(response.isEligible).toBe(true);
      expect(response.status).toBe('open_for_bidding');
      expect(response.requestStatus).toBe('open_for_bidding');
      expect(response.serviceRequestId).toBe(mockRequestId);
      expect(response.minimumBidPriceSnapshot).toBe(150000);
      expect(response.reason).toBeUndefined();

      // Verify that Bidding service consumer can read data.eligible directly without throwing
      const biddingConsumerCheck = (data: RequestEligibilityResult) => {
        if (!data.eligible) {
          throw new ForbiddenException(data.reason || 'Thợ không đủ điều kiện');
        }
        return data;
      };

      expect(() => biddingConsumerCheck(response)).not.toThrow();
      expect(biddingConsumerCheck(response).eligible).toBe(true);
    });

    it('returns eligible=false when request status is draft or not open_for_bidding', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        status: 'draft',
        biddingClosesAt: null,
        serviceId: 'srv-1',
        customerUserId: mockCustomerId,
      });

      const response = await service.getBiddingEligibility(mockRequestId, mockWorkerId);

      expect(response.eligible).toBe(false);
      expect(response.isEligible).toBe(false);
      expect(response.reason).toContain('draft');

      // Verify that Bidding consumer correctly rejects ineligible response
      const biddingConsumerCheck = (data: RequestEligibilityResult) => {
        if (!data.eligible) {
          throw new ForbiddenException(data.reason || 'Thợ không đủ điều kiện');
        }
        return data;
      };

      expect(() => biddingConsumerCheck(response)).toThrow(ForbiddenException);
    });

    it('returns eligible=false when bidding deadline has passed', async () => {
      const pastDate = new Date(Date.now() - 3600 * 1000);
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        status: 'open_for_bidding',
        biddingClosesAt: pastDate,
        serviceId: 'srv-1',
        customerUserId: mockCustomerId,
      });

      const response = await service.getBiddingEligibility(mockRequestId, mockWorkerId);

      expect(response.eligible).toBe(false);
      expect(response.reason).toContain('deadline has expired');
    });

    it('returns eligible=false when serviceId is missing or empty (FIX-01 contract enforcement)', async () => {
      const futureDate = new Date(Date.now() + 24 * 3600 * 1000);
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        status: 'open_for_bidding',
        biddingClosesAt: futureDate,
        serviceId: null,
        customerUserId: mockCustomerId,
      });

      const response = await service.getBiddingEligibility(mockRequestId, mockWorkerId);

      expect(response.eligible).toBe(false);
      expect(response.isEligible).toBe(false);
      expect(response.reason).toContain('missing a valid serviceId');
    });

    it('returns eligible=false when worker is the customer owner', async () => {
      const futureDate = new Date(Date.now() + 24 * 3600 * 1000);
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        status: 'open_for_bidding',
        biddingClosesAt: futureDate,
        serviceId: 'srv-1',
        customerUserId: mockCustomerId,
      });

      const response = await service.getBiddingEligibility(mockRequestId, mockCustomerId);

      expect(response.eligible).toBe(false);
      expect(response.reason).toContain('chính mình');
    });

    it('throws NotFoundException when service request does not exist', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(null);

      await expect(service.getBiddingEligibility('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getPaymentEligibility (HG-99)', () => {
    const baseOrder = {
      id: mockOrderId,
      orderCode: 'ORD-20261129-HG99',
      status: 'created',
      paymentState: 'unpaid',
      customerUserId: mockCustomerId,
      workerUserId: mockWorkerId,
      serviceId: 'srv-1',
      agreedPrice: { toString: () => '350000.00' },
      completedAt: null as Date | null,
    };

    it.each([null, 'inspection-v2', 'inspection-v1'])('requires valid acknowledgement for a zero fee order (%s)', async (version) => {
      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder, inspectionFeeSnapshot: 0, inspectionPolicyVersion: 'inspection-v1',
        inspectionAcknowledgedAt: version ? new Date() : null,
        inspectionAcknowledgedVersion: version, inspectionAcknowledgedBy: version ? mockCustomerId : null,
      });
      const acknowledged = version === 'inspection-v1';
      await expect(service.getPaymentEligibility(mockOrderId)).resolves.toMatchObject({
        inspectionFeeSnapshot: '0', inspectionPolicyVersion: 'inspection-v1',
        inspectionAcknowledged: acknowledged, isEligibleForPayment: acknowledged,
      });
    });

    it('resolveSettlementHoldMs defaults to 36h and accepts non-negative integer env override', () => {
      expect(resolveSettlementHoldMs({})).toBe(ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS);
      expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: '10000' })).toBe(10_000);
      expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: '0' })).toBe(0);
      expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: '-5' })).toBe(
        ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS,
      );
      expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: 'invalid' })).toBe(
        ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS,
      );
    });

    it.each([
      ['created', 'unpaid'],
      ['created', 'pending'],
      ['confirmed', 'failed'],
    ])(
      'returns isEligibleForPayment=true and isEligibleForSettlement=false when status=%s & paymentState=%s',
      async (status, paymentState) => {
        prismaMock.order.findUnique.mockResolvedValue({
          ...baseOrder,
          status,
          paymentState,
        });

        const res = await service.getPaymentEligibility(mockOrderId);

        expect(res).toMatchObject({
          orderId: mockOrderId,
          orderCode: 'ORD-20261129-HG99',
          status,
          paymentState,
          customerUserId: mockCustomerId,
          workerUserId: mockWorkerId,
          serviceId: 'srv-1',
          agreedPrice: '350000.00',
          currency: 'VND',
          completedAt: null,
          settlementEligibleAt: null,
          isEligibleForPayment: true,
          isEligibleForSettlement: false,
          hasOpenDispute: false,
        });
        expect(res.paymentReason).toBeUndefined();
      },
    );

    it('returns isEligibleForPayment=false when order is already paid or cancelled', async () => {
      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'confirmed',
        paymentState: 'paid',
      });

      const paidRes = await service.getPaymentEligibility(mockOrderId);
      expect(paidRes.isEligibleForPayment).toBe(false);
      expect(paidRes.paymentReason).toContain('paid');

      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'cancelled',
        paymentState: 'unpaid',
      });

      const cancelledRes = await service.getPaymentEligibility(mockOrderId);
      expect(cancelledRes.isEligibleForPayment).toBe(false);
      expect(cancelledRes.paymentReason).toContain('cancelled');
    });

    it('returns isEligibleForSettlement=false before 36h hold elapses and true once 36h elapses with paid/partially_refunded', async () => {
      const now = new Date('2026-11-29T12:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      const completedUnder36h = new Date(
        now.getTime() - ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS + 60_000,
      );
      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: completedUnder36h,
      });

      const earlyRes = await service.getPaymentEligibility(mockOrderId);
      expect(earlyRes.isEligibleForSettlement).toBe(false);
      expect(earlyRes.settlementEligibleAt).toEqual(
        new Date(completedUnder36h.getTime() + ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS),
      );
      expect(earlyRes.reason).toContain('hold window');

      const completedAt36h = new Date(
        now.getTime() - ORDER_CONSTANTS.DEFAULT_SETTLEMENT_HOLD_MS,
      );
      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'completed',
        paymentState: 'partially_refunded',
        completedAt: completedAt36h,
      });

      const dueRes = await service.getPaymentEligibility(mockOrderId);
      expect(dueRes.isEligibleForSettlement).toBe(true);
      expect(dueRes.hasOpenDispute).toBe(false);
      expect(dueRes.reason).toBeUndefined();
    });

    it('blocks settlement and sets hasOpenDispute=true when disputed or active dispute resolution exists even past 36h', async () => {
      const now = new Date('2026-11-29T12:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);
      const completed48hAgo = new Date(now.getTime() - 48 * 3600 * 1000);

      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'disputed',
        paymentState: 'paid',
        completedAt: completed48hAgo,
      });
      const disputedRes = await service.getPaymentEligibility(mockOrderId);
      expect(disputedRes.isEligibleForSettlement).toBe(false);
      expect(disputedRes.hasOpenDispute).toBe(true);

      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: completed48hAgo,
      });
      prismaMock.orderDisputeResolution.count.mockResolvedValue(1);

      const pendingResolutionRes = await service.getPaymentEligibility(mockOrderId);
      expect(pendingResolutionRes.isEligibleForSettlement).toBe(false);
      expect(pendingResolutionRes.hasOpenDispute).toBe(true);
      expect(prismaMock.orderDisputeResolution.count).toHaveBeenCalledWith({
        where: {
          orderId: mockOrderId,
          state: { in: ['refund_pending', 'needs_review'] },
        },
      });
    });

    it('respects SETTLEMENT_HOLD_MS override and throws NotFoundException for unknown order', async () => {
      vi.stubEnv('SETTLEMENT_HOLD_MS', '10000');
      const now = new Date('2026-11-29T12:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: new Date(now.getTime() - 10_000),
      });

      const eligible = await service.getPaymentEligibility(mockOrderId);
      expect(eligible.isEligibleForSettlement).toBe(true);

      prismaMock.order.findUnique.mockResolvedValue(null);
      await expect(service.getPaymentEligibility('missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns extraCostsTotal + finalTotalAmount, blocks settlement when unpaidApprovedExtraCostCount > 0, and exposes getExtraCost', async () => {
      const now = new Date('2026-11-29T12:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        agreedPrice: { toString: () => '350000' },
        extraCostsTotal: { toString: () => '100000' },
        status: 'completed',
        paymentState: 'paid',
        completedAt: new Date(now.getTime() - 40 * 3600 * 1000),
      });
      prismaMock.orderExtraCost.count.mockResolvedValueOnce(1);

      const blocked = await service.getPaymentEligibility(mockOrderId);
      expect(blocked).toMatchObject({
        agreedPrice: '350000',
        extraCostsTotal: '100000',
        finalTotalAmount: '450000',
        unpaidApprovedExtraCostCount: 1,
        isEligibleForSettlement: false,
      });

      prismaMock.orderExtraCost.count.mockResolvedValueOnce(0);
      const unblocked = await service.getPaymentEligibility(mockOrderId);
      expect(unblocked).toMatchObject({
        finalTotalAmount: '450000',
        unpaidApprovedExtraCostCount: 0,
        isEligibleForSettlement: true,
      });

      // getExtraCost live lookup
      const extraCostId = '88888888-8888-8888-8888-888888888888';
      prismaMock.order.findUnique.mockResolvedValue({
        ...baseOrder,
        status: 'in_progress',
      });
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Thay tụ quạt',
        amount: { toString: () => '120000' },
        status: 'approved',
        paymentState: 'unpaid',
        approvedAt: now,
      });

      await expect(service.getExtraCost(mockOrderId, extraCostId)).resolves.toEqual({
        orderId: mockOrderId,
        orderStatus: 'in_progress',
        customerUserId: mockCustomerId,
        workerUserId: mockWorkerId,
        extraCostId,
        itemName: 'Thay tụ quạt',
        amount: '120000',
        status: 'approved',
        paymentState: 'unpaid',
        activePaymentAttemptId: null,
        approvedAt: now,
      });

      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce(null);
      await expect(service.getExtraCost(mockOrderId, extraCostId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('preserves payment eligibility for legacy_postpaid orders in in_progress, awaiting_customer_confirmation, and completed states (PR #116 P1 #01)', async () => {
      const now = new Date('2026-12-02T10:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      for (const status of ['in_progress', 'awaiting_customer_confirmation', 'completed']) {
        for (const paymentState of ['unpaid', 'pending', 'failed']) {
          prismaMock.order.findUnique.mockResolvedValueOnce({
            ...baseOrder,
            paymentFlow: 'legacy_postpaid',
            status,
            paymentState,
            completedAt: status === 'completed' ? now : null,
          });
          const res = await service.getPaymentEligibility(mockOrderId);
          expect(res.paymentFlow).toBe('legacy_postpaid');
          expect(res.isEligibleForPayment).toBe(true);
        }
      }

      // Legacy completed + paid settles immediately (0ms hold window) without waiting 36h
      prismaMock.order.findUnique.mockResolvedValueOnce({
        ...baseOrder,
        paymentFlow: 'legacy_postpaid',
        status: 'completed',
        paymentState: 'paid',
        completedAt: now,
      });
      const paidLegacy = await service.getPaymentEligibility(mockOrderId);
      expect(paidLegacy.isEligibleForSettlement).toBe(true);
      expect(paidLegacy.settlementEligibleAt).toEqual(now);

      // Post-cutover upfront_escrow order in completed + unpaid MUST NOT be eligible for payment
      prismaMock.order.findUnique.mockResolvedValueOnce({
        ...baseOrder,
        paymentFlow: 'upfront_escrow',
        status: 'completed',
        paymentState: 'unpaid',
        completedAt: now,
      });
      const upfrontCompletedUnpaid = await service.getPaymentEligibility(mockOrderId);
      expect(upfrontCompletedUnpaid.paymentFlow).toBe('upfront_escrow');
      expect(upfrontCompletedUnpaid.isEligibleForPayment).toBe(false);
    });
  });

  describe('reserveExtraCostPayment & releaseExtraCostPayment (PR #116 P1 #02)', () => {
    const extraCostId = '88888888-8888-8888-8888-888888888888';
    const attemptA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const attemptB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    const baseExtraOrder = {
      id: mockOrderId,
      orderCode: 'ORD-20261202-EX01',
      status: 'in_progress',
      paymentState: 'paid',
      customerUserId: mockCustomerId,
      workerUserId: mockWorkerId,
    };

    it('atomically reserves approved unpaid extra cost, supports idempotent replay, rejects conflicts/cancelled, and releases only for owner attempt', async () => {
      const now = new Date('2026-12-02T10:00:00.000Z');
      prismaMock.order.findUnique.mockResolvedValue(baseExtraOrder);
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'unpaid',
        activePaymentAttemptId: null,
        approvedAt: now,
      });
      prismaMock.orderExtraCost.update.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: attemptA,
        approvedAt: now,
      });

      const reserved = await service.reserveExtraCostPayment(
        mockOrderId,
        extraCostId,
        { attemptId: attemptA },
        now,
      );
      expect(reserved.outcome).toBe('reserved');
      expect(reserved.paymentState).toBe('pending');
      expect(reserved.activePaymentAttemptId).toBe(attemptA);
      expect(prismaMock.$queryRaw).toHaveBeenCalled();

      // Idempotent replay for same attemptA
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: attemptA,
        approvedAt: now,
      });
      const replay = await service.reserveExtraCostPayment(
        mockOrderId,
        extraCostId,
        { attemptId: attemptA },
        now,
      );
      expect(replay.outcome).toBe('reserved');

      // Different attemptB while attemptA holds reservation -> 409 Conflict
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: attemptA,
        approvedAt: now,
      });
      await expect(
        service.reserveExtraCostPayment(mockOrderId, extraCostId, { attemptId: attemptB }, now),
      ).rejects.toThrow(ConflictException);

      // Cancelled extra cost -> 409 Conflict
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'cancelled',
        paymentState: 'unpaid',
        activePaymentAttemptId: null,
        approvedAt: now,
      });
      await expect(
        service.reserveExtraCostPayment(mockOrderId, extraCostId, { attemptId: attemptA }, now),
      ).rejects.toThrow(ConflictException);

      // Release by non-owner attemptB -> no-op
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: attemptA,
        approvedAt: now,
      });
      await service.releaseExtraCostPayment(mockOrderId, extraCostId, {
        attemptId: attemptB,
        outcome: 'failed',
      });
      expect(prismaMock.orderExtraCost.update).toHaveBeenCalledTimes(1);

      // Release by owner attemptA -> sets failed and clears activePaymentAttemptId
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: attemptA,
        approvedAt: now,
      });
      prismaMock.orderExtraCost.update.mockResolvedValueOnce({
        id: extraCostId,
        orderId: mockOrderId,
        itemName: 'Ống đồng',
        amount: { toString: () => '100000' },
        status: 'approved',
        paymentState: 'failed',
        activePaymentAttemptId: null,
        approvedAt: now,
      });
      const released = await service.releaseExtraCostPayment(mockOrderId, extraCostId, {
        attemptId: attemptA,
        outcome: 'failed',
      });
      expect(released.paymentState).toBe('failed');
      expect(released.activePaymentAttemptId).toBeNull();
    });
  });

  describe('claimSettlement & releaseSettlementClaim (PR #116 P1 #03)', () => {
    const paymentId = '99999999-9999-9999-9999-999999999999';
    const claimId = `settlement-claim:${paymentId}:1`;

    it('grants claim atomically under row lock, replays idempotently, denies on active dispute, and releases/settles cleanly', async () => {
      const now = new Date('2026-12-02T12:00:00.000Z');
      const completedAt = new Date(now.getTime() - 40 * 3600 * 1000);

      // Eligible order -> claimed
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        status: 'completed',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
        settlementClaimState: 'none',
        settlementClaimId: null,
        completedAt,
      });
      const claimed = await service.claimSettlement(
        mockOrderId,
        { paymentId, claimId },
        now,
      );
      expect(claimed.outcome).toBe('claimed');
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: expect.objectContaining({
          settlementClaimState: 'claimed',
          settlementClaimId: claimId,
          settlementClaimedAt: now,
        }),
      });

      // Idempotent retry with same claimId -> claimed without another update
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        status: 'completed',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
        settlementClaimState: 'claimed',
        settlementClaimId: claimId,
        completedAt,
      });
      const retryClaim = await service.claimSettlement(
        mockOrderId,
        { paymentId, claimId },
        now,
      );
      expect(retryClaim.outcome).toBe('claimed');

      // Disputed order -> denied with DISPUTE_ACTIVE
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        status: 'disputed',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
        settlementClaimState: 'none',
        settlementClaimId: null,
        completedAt,
      });
      const deniedDispute = await service.claimSettlement(
        mockOrderId,
        { paymentId, claimId },
        now,
      );
      expect(deniedDispute).toMatchObject({
        outcome: 'denied',
        denyCode: 'DISPUTE_ACTIVE',
        hasOpenDispute: true,
      });

      // Release with settled: false -> returns to 'none'
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        settlementClaimState: 'claimed',
        settlementClaimId: claimId,
      });
      const rel = await service.releaseSettlementClaim(
        mockOrderId,
        { claimId, settled: false },
        now,
      );
      expect(rel).toMatchObject({ outcome: 'released', settlementClaimState: 'none' });

      // Finalize with settled: true -> marks 'settled'
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        settlementClaimState: 'claimed',
        settlementClaimId: claimId,
        settledAt: null,
      });
      const settled = await service.releaseSettlementClaim(
        mockOrderId,
        { claimId, settled: true, settledAt: now.toISOString() },
        now,
      );
      expect(settled).toMatchObject({ outcome: 'settled', settlementClaimState: 'settled' });
    });

    it('prevents resurrected claims on delayed replay after release, handles release-before-claim, preserves active idempotent retry, and lets claim B advance (PR #116 P1 #10)', async () => {
      const now = new Date('2026-12-05T12:00:00.000Z');
      const completedAt = new Date(now.getTime() - 40 * 3600 * 1000);
      const tombstones = new Set<string>();
      const orderState: Record<string, any> = {
        id: mockOrderId,
        status: 'completed',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
        settlementClaimState: 'none',
        settlementClaimId: null,
        settlementClaimedAt: null,
        settlementClaimGeneration: 0,
        settledAt: null,
        completedAt,
        version: 1,
      };

      prismaMock.order.findUnique.mockImplementation(async () => ({ ...orderState }));
      prismaMock.order.update.mockImplementation(async ({ data }: any) => {
        const { version, ...rest } = data;
        Object.assign(orderState, rest);
        if (version?.increment) orderState.version += version.increment;
        return { ...orderState };
      });
      prismaMock.orderSettlementClaimTombstone.findUnique.mockImplementation(
        async ({ where }: any) => {
          const key = `${where.orderId_claimId.orderId}::${where.orderId_claimId.claimId}`;
          return tombstones.has(key)
            ? {
                orderId: where.orderId_claimId.orderId,
                claimId: where.orderId_claimId.claimId,
                releasedAt: now,
              }
            : null;
        },
      );
      prismaMock.orderSettlementClaimTombstone.upsert.mockImplementation(
        async ({ where }: any) => {
          const key = `${where.orderId_claimId.orderId}::${where.orderId_claimId.claimId}`;
          tombstones.add(key);
          return {
            orderId: where.orderId_claimId.orderId,
            claimId: where.orderId_claimId.claimId,
            releasedAt: now,
          };
        },
      );

      const claimA = `settlement-claim:${paymentId}:1`;
      const claimB = `settlement-claim:${paymentId}:2`;
      const claimC = `settlement-claim:${paymentId}:3`;

      // 1. Claim A succeeds and active retry of A remains idempotent
      await expect(
        service.claimSettlement(mockOrderId, { paymentId, claimId: claimA }, now),
      ).resolves.toMatchObject({ outcome: 'claimed', claimId: claimA });
      await expect(
        service.claimSettlement(mockOrderId, { paymentId, claimId: claimA }, now),
      ).resolves.toMatchObject({ outcome: 'claimed', claimId: claimA });

      // 2. Payment fences Wallet and releases A -> state returns to none and records tombstone
      await expect(
        service.releaseSettlementClaim(mockOrderId, { claimId: claimA, settled: false }, now),
      ).resolves.toMatchObject({ outcome: 'released', settlementClaimState: 'none' });

      // 3. Delayed original POST claim A arrives AFTER release -> MUST be rejected (not resurrected!)
      const lateReplayA = await service.claimSettlement(
        mockOrderId,
        { paymentId, claimId: claimA },
        now,
      );
      expect(lateReplayA).toMatchObject({
        outcome: 'denied',
        denyCode: 'CLAIM_RELEASED',
      });
      expect(orderState.settlementClaimState).toBe('none');
      expect(orderState.settlementClaimId).toBeNull();

      // 4. Release-before-claim: release(B) arrives BEFORE delayed claim(B) while state is 'none'
      await expect(
        service.releaseSettlementClaim(mockOrderId, { claimId: claimB, settled: false }, now),
      ).resolves.toMatchObject({ outcome: 'released', settlementClaimState: 'none' });

      const delayedClaimB = await service.claimSettlement(
        mockOrderId,
        { paymentId, claimId: claimB },
        now,
      );
      expect(delayedClaimB).toMatchObject({
        outcome: 'denied',
        denyCode: 'CLAIM_RELEASED',
      });
      expect(orderState.settlementClaimState).toBe('none');

      // 5. Fresh generation claim C advances cleanly!
      await expect(
        service.claimSettlement(mockOrderId, { paymentId, claimId: claimC }, now),
      ).resolves.toMatchObject({ outcome: 'claimed', claimId: claimC });
      expect(orderState.settlementClaimState).toBe('claimed');
      expect(orderState.settlementClaimId).toBe(claimC);
    });
  });
});
