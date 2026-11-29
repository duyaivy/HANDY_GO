import type { ChatRequestAuthority } from '@app/common';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { resolveSettlementHoldMs } from '../common/constants/order.constants.js';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../common/constants/order-errors.js';
import type { BiddingEligibilityResponseDto } from './dto/bidding-eligibility-response.dto.js';
import type { PaymentEligibilityResponseDto } from './dto/payment-eligibility-response.dto.js';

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
      customerUserId: request.customerUserId,
      reason,
    };
  }

  /**
   * Internal query for Payment Service & User-Trust Service:
   * - Separates upfront payment eligibility (created/confirmed + unpaid/pending/failed)
   *   from 36h escrow settlement payout eligibility (completed >= holdMs + paid/partially_refunded + no dispute).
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
      !hasActiveDisputeResolution;

    let reason: string | undefined;
    if (hasOpenDispute) {
      reason =
        order.status === 'disputed'
          ? 'Order is currently in disputed status'
           : 'Order has an active dispute refund resolution pending';
    } else if (order.status !== 'completed') {
      reason = `Order status is '${order.status}', not completed`;
    } else if (!completedAt) {
      reason = 'Order is missing completion timestamp';
    } else if (!isPaymentStateSettleable) {
      reason = `Order payment state '${order.paymentState}' is not eligible for settlement`;
    } else if (!isHoldElapsed) {
      reason = `Order completion hold window (${holdMs}ms) has not elapsed yet; eligible at ${settlementEligibleAt!.toISOString()}`;
    }

    const agreedPrice =
      typeof order.agreedPrice?.toString === 'function'
        ? order.agreedPrice.toString()
        : String(order.agreedPrice);

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      status: order.status,
      paymentState: order.paymentState,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      serviceId: order.serviceId,
      agreedPrice,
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
}
