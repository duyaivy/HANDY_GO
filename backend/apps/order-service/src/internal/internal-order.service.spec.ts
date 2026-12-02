import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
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
    serviceRequest: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    order: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    orderDisputeResolution: {
      count: ReturnType<typeof vi.fn>;
    };
    orderExtraCost: {
      count: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
    };
  };

  const mockRequestId = '11111111-1111-1111-1111-111111111111';
  const mockOrderId = '22222222-2222-2222-2222-222222222222';
  const mockCustomerId = 'cust-1111-1111';
  const mockWorkerId = 'work-2222-2222';

  beforeEach(() => {
    prismaMock = {
      serviceRequest: {
        findUnique: vi.fn(),
      },
      order: {
        findUnique: vi.fn(),
      },
      orderDisputeResolution: {
        count: vi.fn().mockResolvedValue(0),
      },
      orderExtraCost: {
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
      },
    };

    service = new InternalOrderService(prismaMock as unknown as PrismaService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  describe('getBiddingEligibility (BE-03)', () => {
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
        approvedAt: now,
      });

      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce(null);
      await expect(service.getExtraCost(mockOrderId, extraCostId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
