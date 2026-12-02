import type { ChatRequestAuthority } from '@app/common';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/order-client';
import { PrismaService } from '../prisma/prisma.service.js';
import { resolveSettlementHoldMs } from '../common/constants/order.constants.js';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../common/constants/order-errors.js';
import type { BiddingEligibilityResponseDto } from './dto/bidding-eligibility-response.dto.js';
import type {
  InternalOrderExtraCostResponseDto,
  PaymentEligibilityResponseDto,
} from './dto/payment-eligibility-response.dto.js';

function toDecimal(value: unknown): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  if (value === null || value === undefined) return new Prisma.Decimal(0);
  if (typeof (value as { toString?: () => string }).toString === 'function') {
    return new Prisma.Decimal((value as { toString: () => string }).toString());
  }
  return new Prisma.Decimal(String(value));
}

@Injectable()
export class InternalOrderService {
  constructor(private readonly prisma: PrismaService) {}

  async getChatState(requestId: string): Promise<ChatRequestAuthority> {
    return this.prisma.$transaction(
      async (tx) => {
        const request = await tx.serviceRequest.findUnique({
          where: { id: requestId },
          include: { order: true },
        });
        if (!request) throw new NotFoundException('Service request not found');
        return {
          requestId: request.id,
          customerId: request.customerUserId,
          serviceId: request.serviceId ?? undefined,
          status: request.status,
          version: request.version,
          order: request.order
            ? {
                orderId: request.order.id,
                workerId: request.order.workerUserId,
                status: request.order.status,
                version: request.order.version,
                completedAt: request.order.completedAt?.toISOString() ?? null,
              }
            : null,
          verifiedAt: new Date().toISOString(),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  /**
   * Internal query for Bidding Service to verify if a Service Request is eligible for bids.
   */
  async getBiddingEligibility(
    serviceRequestId: string,
    workerId?: string,
  ): Promise<BiddingEligibilityResponseDto> {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id: serviceRequestId },
    });

    if (!request) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      });
    }

    const now = new Date();
    const isDeadlineActive =
      !request.biddingClosesAt || request.biddingClosesAt > now;
    const isStatusOpen = request.status === 'open_for_bidding';
    const hasValidServiceId =
      typeof request.serviceId === 'string' &&
      request.serviceId.trim().length > 0;

    let isEligible = isStatusOpen && isDeadlineActive && hasValidServiceId;
    let reason: string | undefined;

    if (!isStatusOpen) {
      reason = `Service request is in '${request.status}' status, not open for bidding`;
    } else if (!isDeadlineActive) {
      reason = 'Bidding deadline has expired';
    } else if (!hasValidServiceId) {
      reason = 'Service request is missing a valid serviceId';
    } else if (workerId && request.customerUserId === workerId) {
      isEligible = false;
      reason =
        'Khách hàng không thể tự gửi báo giá cho yêu cầu dịch vụ của chính mình';
    }

    return {
      serviceRequestId: request.id,
      eligible: isEligible,
      isEligible,
      status: request.status,
      requestStatus: request.status,
      biddingClosesAt: request.biddingClosesAt,
      serviceId: request.serviceId ?? undefined,
      minimumBidPriceSnapshot: request.minimumBidPriceSnapshot == null
        ? null
        : Number(request.minimumBidPriceSnapshot),
      customerUserId: request.customerUserId,
      reason,
    };
  }

  /**
   * Internal query for Payment Service & User-Trust Service:
   * - Separates upfront payment eligibility (created/confirmed + unpaid/pending/failed)
   *   from 36h escrow settlement payout eligibility (completed >= holdMs + paid/partially_refunded + no dispute + no unpaid approved extra costs).
   */
  async getPaymentEligibility(
    orderId: string,
  ): Promise<PaymentEligibilityResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
      });
    }

    const activeDisputeResolutionCount =
      typeof this.prisma.orderDisputeResolution?.count === 'function'
        ? await this.prisma.orderDisputeResolution.count({
            where: {
              orderId,
              state: { in: ['refund_pending', 'needs_review'] },
            },
          })
        : 0;
    const unpaidApprovedExtraCostCount =
      typeof this.prisma.orderExtraCost?.count === 'function'
        ? await this.prisma.orderExtraCost.count({
            where: {
              orderId,
              status: 'approved',
              paymentState: { not: 'paid' },
            },
          })
        : 0;

    const hasActiveDisputeResolution = activeDisputeResolutionCount > 0;
    const hasOpenDispute =
      order.status === 'disputed' || hasActiveDisputeResolution;

    const isStatusPayable =
      order.status === 'created' || order.status === 'confirmed';
    const isPaymentStatePayable =
      order.paymentState === 'unpaid' ||
      order.paymentState === 'pending' ||
      order.paymentState === 'failed';
    const isEligibleForPayment = isStatusPayable && isPaymentStatePayable;

    let paymentReason: string | undefined;
    if (!isStatusPayable) {
      paymentReason = `Order status is '${order.status}', upfront payment is only allowed in 'created' or 'confirmed'`;
    } else if (!isPaymentStatePayable) {
      paymentReason = `Order is already in '${order.paymentState}' payment state`;
    }

    const holdMs = resolveSettlementHoldMs();
    const completedAt = order.completedAt ?? null;
    const settlementEligibleAt = completedAt
      ? new Date(completedAt.getTime() + holdMs)
      : null;
    const isHoldElapsed =
      completedAt !== null && Date.now() - completedAt.getTime() >= holdMs;
    const isPaymentStateSettleable =
      order.paymentState === 'paid' ||
      order.paymentState === 'partially_refunded';

    const isEligibleForSettlement =
      order.status === 'completed' &&
      completedAt !== null &&
      isHoldElapsed &&
      isPaymentStateSettleable &&
      !hasActiveDisputeResolution &&
      unpaidApprovedExtraCostCount === 0;

    let reason: string | undefined;
    if (hasOpenDispute) {
      reason =
        order.status === 'disputed'
          ? 'Order is currently in disputed status'
          : 'Order has an active dispute refund resolution pending';
    } else if (unpaidApprovedExtraCostCount > 0) {
      reason = 'Order still has approved extra costs awaiting payment';
    } else if (order.status !== 'completed') {
      reason = `Order status is '${order.status}', not completed`;
    } else if (!completedAt) {
      reason = 'Order is missing completion timestamp';
    } else if (!isPaymentStateSettleable) {
      reason = `Order payment state '${order.paymentState}' is not eligible for settlement`;
    } else if (!isHoldElapsed) {
      reason = `Order completion hold window (${holdMs}ms) has not elapsed yet; eligible at ${settlementEligibleAt!.toISOString()}`;
    }

    const agreedDec = toDecimal(order.agreedPrice);
    const extraDec = toDecimal((order as { extraCostsTotal?: unknown }).extraCostsTotal);
    const agreedPrice =
      typeof order.agreedPrice?.toString === 'function'
        ? order.agreedPrice.toString()
        : String(order.agreedPrice);
    const extraCostsTotal = extraDec.toString();
    const finalTotalAmount = agreedDec.plus(extraDec).toString();

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      status: order.status,
      paymentState: order.paymentState,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      serviceId: order.serviceId,
      agreedPrice,
      extraCostsTotal,
      finalTotalAmount,
      unpaidApprovedExtraCostCount,
      currency: 'VND',
      completedAt,
      settlementEligibleAt,
      isEligibleForPayment,
      paymentReason,
      isEligibleForSettlement,
      hasOpenDispute,
      reason,
    };
  }

  /**
   * Internal query for Payment Service to verify an approved extra cost live before charging Points.
   */
  async getExtraCost(
    orderId: string,
    extraCostId: string,
  ): Promise<InternalOrderExtraCostResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
      });
    }

    const extraCost = await this.prisma.orderExtraCost.findFirst({
      where: { id: extraCostId, orderId },
    });

    if (!extraCost) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
      });
    }

    return {
      orderId: order.id,
      orderStatus: order.status,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      extraCostId: extraCost.id,
      itemName: extraCost.itemName,
      amount:
        typeof extraCost.amount?.toString === 'function'
          ? extraCost.amount.toString()
          : String(extraCost.amount),
      status: extraCost.status,
      paymentState: extraCost.paymentState,
      approvedAt: extraCost.approvedAt ?? null,
    };
  }
}
