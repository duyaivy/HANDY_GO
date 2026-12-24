import type { ChatRequestAuthority } from '@app/common';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/order-client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogPricingClient } from '../service-requests/services/catalog-pricing.client.js';
import { inspectionExtraDecisionId } from '../common/utils/inspection-decision.js';
import { hasInspectionAcknowledgement } from '../common/utils/inspection-acknowledgement.js';
import { resolveSettlementHoldMs } from '../common/constants/order.constants.js';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../common/constants/order-errors.js';
import type { InspectionResolutionResponseDto } from './dto/inspection-resolution-response.dto.js';
import type { BiddingEligibilityResponseDto } from './dto/bidding-eligibility-response.dto.js';
import type {
  InternalOrderExtraCostResponseDto,
  OrderPaymentFlow,
  PaymentEligibilityResponseDto,
  ReleaseExtraCostPaymentDto,
  ReserveExtraCostPaymentDto,
  ReserveExtraCostPaymentResponseDto,
  SettlementClaimDto,
  SettlementClaimResponseDto,
  SettlementReleaseDto,
  SettlementReleaseResponseDto,
} from './dto/payment-eligibility-response.dto.js';

const LEGACY_PAYABLE_STATUSES = [
  'created',
  'confirmed',
  'in_progress',
  'awaiting_customer_confirmation',
  'completed',
] as const;

function toDecimal(value: unknown): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  if (value === null || value === undefined) return new Prisma.Decimal(0);
  if (typeof (value as { toString?: () => string }).toString === 'function') {
    return new Prisma.Decimal((value as { toString: () => string }).toString());
  }
  return new Prisma.Decimal(String(value));
}

function resolveOrderPaymentFlow(order: { paymentFlow?: unknown }): OrderPaymentFlow {
  return order.paymentFlow === 'legacy_postpaid'
    ? 'legacy_postpaid'
    : 'upfront_escrow';
}

function resolveSettlementClaimState(order: {
  settlementClaimState?: unknown;
}): 'none' | 'claimed' | 'settled' {
  if (order.settlementClaimState === 'claimed') return 'claimed';
  if (order.settlementClaimState === 'settled') return 'settled';
  return 'none';
}

const SETTLEMENT_CLAIM_GEN_RE =
  /^settlement-claim:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:([1-9]\d*)$/i;

function parseSettlementClaimGeneration(claimId: string): number | null {
  const match = SETTLEMENT_CLAIM_GEN_RE.exec(claimId);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

@Injectable()
export class InternalOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogPricing?: CatalogPricingClient,
  ) {}

  async getInspectionResolution(orderId: string): Promise<InspectionResolutionResponseDto> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (!order.inspectionPolicyVersion || !order.inspectionResolutionId || order.inspectionFeeSnapshot == null ||
        !order.cancelledAt || !order.inspectionCancellationReason ||
        (order.status !== 'cancelled' && order.status !== 'disputed') ||
        (order.inspectionDisposition !== 'valid_inspection_fee' && order.inspectionDisposition !== 'no_inspection_fee')) {
      throw new ConflictException('No committed inspection resolution');
    }
    return {
      orderId, customerUserId: order.customerUserId, workerUserId: order.workerUserId,
      decisionId: order.inspectionResolutionId, disposition: order.inspectionDisposition,
      inspectionFeeSnapshot: order.inspectionFeeSnapshot.toString(), orderStatus: order.status,
      appealDeadlineAt: order.inspectionAppealDeadlineAt?.toISOString() ?? null,
      appealResolvedAt: order.inspectionAppealResolvedAt?.toISOString() ?? null,
      cancelledAt: order.cancelledAt.toISOString(), cancellationReason: order.inspectionCancellationReason,
    };
  }

  private async lockOrderRow(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`
        SELECT id FROM order_service.orders
        WHERE id = ${orderId}::uuid
        FOR UPDATE
      `;
    }
  }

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

    const snapshot = request.minimumBidPriceSnapshot == null ? null : Number(request.minimumBidPriceSnapshot);
    // Revisions can still be eligible via Bidding's local deadline.
    const mayRevise = (isStatusOpen || request.status === 'bidding_closed') &&
      hasValidServiceId && workerId !== request.customerUserId;
    const inspectionPricing = request.inspectionPolicyVersion != null && (isEligible || mayRevise)
      ? await this.catalogPricing!.getInspectionPricing(request)
      : null;

    return {
      serviceRequestId: request.id,
      eligible: isEligible,
      isEligible,
      status: request.status,
      requestStatus: request.status,
      biddingClosesAt: request.biddingClosesAt,
      serviceId: request.serviceId ?? undefined,
      minimumBidPriceSnapshot: snapshot,
      inspectionPolicyVersion: request.inspectionPolicyVersion ?? null,
      inspectionFee: inspectionPricing?.inspectionFee ?? null,
      minimumAllowedPrice: inspectionPricing?.minimumAllowedPrice ?? snapshot,
      customerUserId: request.customerUserId,
      reason,
    };
  }

  private async evaluateOrderSettlementState(
    db: PrismaService | Prisma.TransactionClient,
    order: {
      id: string;
      status: string;
      paymentState: string;
      paymentFlow?: unknown;
      completedAt?: Date | null;
    },
    now = new Date(),
  ) {
    const paymentFlow = resolveOrderPaymentFlow(order);
    const activeDisputeResolutionCount =
      typeof db.orderDisputeResolution?.count === 'function'
        ? await db.orderDisputeResolution.count({
            where: {
              orderId: order.id,
              state: { in: ['refund_pending', 'needs_review'] },
            },
          })
        : 0;
    const unpaidApprovedExtraCostCount =
      typeof db.orderExtraCost?.count === 'function'
        ? await db.orderExtraCost.count({
            where: {
              orderId: order.id,
              status: 'approved',
              paymentState: { not: 'paid' },
            },
          })
        : 0;

    const hasActiveDisputeResolution = activeDisputeResolutionCount > 0;
    const hasOpenDispute =
      order.status === 'disputed' || hasActiveDisputeResolution;

    const holdMs =
      paymentFlow === 'legacy_postpaid' ? 0 : resolveSettlementHoldMs();
    const completedAt = order.completedAt ?? null;
    const settlementEligibleAt = completedAt
      ? new Date(completedAt.getTime() + holdMs)
      : null;
    const isHoldElapsed =
      completedAt !== null && now.getTime() - completedAt.getTime() >= holdMs;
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

    return {
      paymentFlow,
      activeDisputeResolutionCount,
      unpaidApprovedExtraCostCount,
      hasOpenDispute,
      completedAt,
      settlementEligibleAt,
      isEligibleForSettlement,
      reason,
    };
  }

  /**
   * Internal query for Payment Service & User-Trust Service:
   * - Enforces paymentFlow cutover:
   *   - `upfront_escrow` (HG-99): upfront payment only in created/confirmed; 36h hold after completion.
   *   - `legacy_postpaid`: preserves payment path for historical in_progress/awaiting_customer_confirmation/completed orders.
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

    const evaluated = await this.evaluateOrderSettlementState(
      this.prisma,
      order,
    );
    const {
      paymentFlow,
      unpaidApprovedExtraCostCount,
      hasOpenDispute,
      completedAt,
      settlementEligibleAt,
      isEligibleForSettlement,
      reason,
    } = evaluated;

    const isStatusPayable =
      paymentFlow === 'legacy_postpaid'
        ? (LEGACY_PAYABLE_STATUSES as readonly string[]).includes(order.status)
        : order.status === 'created' || order.status === 'confirmed';
    const isPaymentStatePayable =
      order.paymentState === 'unpaid' ||
      order.paymentState === 'pending' ||
      order.paymentState === 'failed';
    const requiresInspectionAcknowledgement = order.inspectionFeeSnapshot != null || order.inspectionPolicyVersion != null;
    const inspectionAcknowledged = order.inspectionFeeSnapshot != null && hasInspectionAcknowledgement(order);
    const isEligibleForPayment = isStatusPayable && isPaymentStatePayable &&
      (!requiresInspectionAcknowledgement || inspectionAcknowledged);

    let paymentReason: string | undefined;
    if (!isStatusPayable) {
      paymentReason =
        paymentFlow === 'legacy_postpaid'
          ? `Legacy order status is '${order.status}', payment is not allowed`
          : `Order status is '${order.status}', upfront payment is only allowed in 'created' or 'confirmed'`;
    } else if (!isPaymentStatePayable) {
      paymentReason = `Order is already in '${order.paymentState}' payment state`;
    } else if (requiresInspectionAcknowledgement && !inspectionAcknowledged) {
      paymentReason = 'Inspection terms must be acknowledged before payment';
    }

    const agreedDec = toDecimal(order.agreedPrice);
    const extraDec = toDecimal(
      (order as { extraCostsTotal?: unknown }).extraCostsTotal,
    );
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
      paymentFlow,
      settlementClaimState: resolveSettlementClaimState(order),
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
      ...(requiresInspectionAcknowledgement && {
        inspectionFeeSnapshot: order.inspectionFeeSnapshot?.toString() ?? null,
        inspectionPolicyVersion: order.inspectionPolicyVersion,
        inspectionAcknowledged,
      }),
      paymentReason,
      isEligibleForSettlement,
      hasOpenDispute,
      reason,
    };
  }

  /**
   * Authoritative settlement claim / authorization serialization point in Order Service (HG-99 PR #116 P1).
   * Acquires SELECT FOR UPDATE on order_service.orders to linearize settlement payout against customer dispute().
   */
  async claimSettlement(
    orderId: string,
    dto: SettlementClaimDto,
    now = new Date(),
  ): Promise<SettlementClaimResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrderRow(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });

      if (!order) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
        });
      }

      let evaluated = await this.evaluateOrderSettlementState(tx, order, now);
      const claimState = resolveSettlementClaimState(order);
      if (dto.purpose === 'inspection' || dto.decisionId || order.inspectionResolutionId) {
        const eligibleAt = order.inspectionAppealResolvedAt ?? order.inspectionAppealDeadlineAt;
        const matches = dto.purpose === 'inspection' && order.inspectionResolutionId != null &&
          dto.decisionId === order.inspectionResolutionId && order.inspectionPolicyVersion != null &&
          order.inspectionDisposition === 'valid_inspection_fee' && order.inspectionFeeSnapshot != null &&
          Number(order.inspectionFeeSnapshot) > 0;
        const eligible = matches && order.status === 'cancelled' && eligibleAt != null && eligibleAt <= now &&
          ['paid','partially_refunded'].includes(order.paymentState) && !evaluated.hasOpenDispute;
        if (!matches || (!eligible && claimState !== 'none')) {
          return {
            outcome: 'denied' as const, orderId: order.id, status: order.status, paymentState: order.paymentState,
            paymentFlow: evaluated.paymentFlow, hasOpenDispute: evaluated.hasOpenDispute,
            denyCode: evaluated.hasOpenDispute ? 'DISPUTE_ACTIVE' as const : 'NOT_ELIGIBLE' as const,
            settlementEligibleAt: eligibleAt, reason: 'Inspection claim must match a verified cancellation and appeal hold',
          };
        }
        evaluated = { ...evaluated, isEligibleForSettlement: eligible, settlementEligibleAt: eligibleAt,
          reason: eligible ? undefined : 'Inspection appeal or payment condition not satisfied' };
      }

      if (claimState === 'settled') {
        return {
          outcome: 'already_settled' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: evaluated.hasOpenDispute,
          claimId: order.settlementClaimId ?? null,
          settlementEligibleAt: evaluated.settlementEligibleAt,
          settledAt: order.settledAt ?? null,
        };
      }

      if (claimState === 'claimed' && order.settlementClaimId === dto.claimId) {
        return {
          outcome: 'claimed' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: evaluated.hasOpenDispute,
          claimId: dto.claimId,
          settlementEligibleAt: evaluated.settlementEligibleAt,
        };
      }

      const tombstone = await tx.orderSettlementClaimTombstone.findUnique({
        where: {
          orderId_claimId: {
            orderId,
            claimId: dto.claimId,
          },
        },
      });
      const incomingGen = parseSettlementClaimGeneration(dto.claimId);
      const currentGen = order.settlementClaimGeneration ?? 0;

      if (
        tombstone ||
        (claimState === 'none' && incomingGen !== null && incomingGen <= currentGen)
      ) {
        return {
          outcome: 'denied' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: evaluated.hasOpenDispute,
          claimId: claimState === 'claimed' ? (order.settlementClaimId ?? null) : null,
          denyCode: 'CLAIM_RELEASED' as const,
          settlementEligibleAt: evaluated.settlementEligibleAt,
          reason: 'Settlement claim was already released and cannot be reused',
        };
      }

      if (claimState === 'claimed') {
        return {
          outcome: 'denied' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: evaluated.hasOpenDispute,
          claimId: order.settlementClaimId ?? null,
          denyCode: 'CLAIM_CONFLICT' as const,
          settlementEligibleAt: evaluated.settlementEligibleAt,
          reason: 'Order already has another active settlement claim',
        };
      }

      if (evaluated.hasOpenDispute) {
        return {
          outcome: 'denied' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: true,
          denyCode: 'DISPUTE_ACTIVE' as const,
          settlementEligibleAt: evaluated.settlementEligibleAt,
          reason: evaluated.reason ?? 'Order has an active dispute',
        };
      }

      if (!evaluated.isEligibleForSettlement) {
        return {
          outcome: 'denied' as const,
          orderId: order.id,
          status: order.status,
          paymentState: order.paymentState,
          paymentFlow: evaluated.paymentFlow,
          hasOpenDispute: false,
          denyCode: 'NOT_ELIGIBLE' as const,
          settlementEligibleAt: evaluated.settlementEligibleAt,
          reason: evaluated.reason ?? 'Order is not eligible for settlement',
        };
      }

      const nextGen =
        incomingGen !== null ? Math.max(currentGen, incomingGen) : currentGen;

      await tx.order.update({
        where: { id: orderId },
        data: {
          settlementClaimState: 'claimed',
          settlementClaimId: dto.claimId,
          settlementClaimedAt: now,
          settlementClaimGeneration: nextGen,
          version: { increment: 1 },
        },
      });

      return {
        outcome: 'claimed' as const,
        orderId: order.id,
        status: order.status,
        paymentState: order.paymentState,
        paymentFlow: evaluated.paymentFlow,
        hasOpenDispute: false,
        claimId: dto.claimId,
        settlementEligibleAt: evaluated.settlementEligibleAt,
      };
    });
  }

  /**
   * Releases a settlement claim (when Wallet confirmed NOT committed) or marks it settled (after Wallet commit).
   */
  async releaseSettlementClaim(
    orderId: string,
    dto: SettlementReleaseDto,
    now = new Date(),
  ): Promise<SettlementReleaseResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrderRow(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });

      if (!order) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
        });
      }

      const claimState = resolveSettlementClaimState(order);
      const incomingGen = parseSettlementClaimGeneration(dto.claimId);
      const currentGen = order.settlementClaimGeneration ?? 0;

      if (dto.settled) {
        if (order.inspectionResolutionId && (claimState === 'none' || order.settlementClaimId !== dto.claimId)) {
          return { outcome: 'claim_mismatch' as const, orderId: order.id, settlementClaimState: claimState };
        }
        if (claimState === 'settled') {
          return {
            outcome: 'already_settled' as const,
            orderId: order.id,
            settlementClaimState: 'settled' as const,
          };
        }
        const settledAt =
          dto.settledAt && !Number.isNaN(Date.parse(dto.settledAt))
            ? new Date(dto.settledAt)
            : now;
        const settledGen =
          incomingGen !== null ? Math.max(currentGen, incomingGen) : currentGen;
        await tx.order.update({
          where: { id: orderId },
          data: {
            settlementClaimState: 'settled',
            settlementClaimId: order.settlementClaimId ?? dto.claimId,
            settlementClaimGeneration: settledGen,
            settledAt: order.settledAt ?? settledAt,
            version: { increment: 1 },
          },
        });
        return {
          outcome: 'settled' as const,
          orderId: order.id,
          settlementClaimState: 'settled' as const,
        };
      }

      if (claimState === 'settled') {
        return {
          outcome: 'already_settled' as const,
          orderId: order.id,
          settlementClaimState: 'settled' as const,
        };
      }

      await tx.orderSettlementClaimTombstone.upsert({
        where: {
          orderId_claimId: {
            orderId,
            claimId: dto.claimId,
          },
        },
        create: {
          orderId,
          claimId: dto.claimId,
          releasedAt: now,
        },
        update: {},
      });

      if (claimState === 'none') {
        const bumpedGen =
          incomingGen !== null ? Math.max(currentGen, incomingGen) : currentGen;
        if (bumpedGen > currentGen) {
          await tx.order.update({
            where: { id: orderId },
            data: {
              settlementClaimGeneration: bumpedGen,
              version: { increment: 1 },
            },
          });
        }
        return {
          outcome: 'released' as const,
          orderId: order.id,
          settlementClaimState: 'none' as const,
        };
      }

      if (order.settlementClaimId !== dto.claimId) {
        return {
          outcome: 'claim_mismatch' as const,
          orderId: order.id,
          settlementClaimState: 'claimed' as const,
        };
      }

      const releasedGen =
        incomingGen !== null ? Math.max(currentGen, incomingGen) : currentGen;

      await tx.order.update({
        where: { id: orderId },
        data: {
          settlementClaimState: 'none',
          settlementClaimId: null,
          settlementClaimedAt: null,
          settlementClaimGeneration: releasedGen,
          version: { increment: 1 },
        },
      });

      return {
        outcome: 'released' as const,
        orderId: order.id,
        settlementClaimState: 'none' as const,
      };
    });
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

    const report = order.inspectionPolicyVersion != null
      ? await this.prisma.orderInspection.findUnique({ where: { orderId } }) : null;
    const decisionId = inspectionExtraDecisionId(order, report, extraCost);
    return this.formatInternalExtraCost(order, extraCost, decisionId);
  }

  /**
   * Order-authoritative payment reservation for an approved extra cost BEFORE Wallet debit (HG-99 PR #116 P1).
   * Atomically transitions paymentState -> 'pending' under the Order row lock, blocking concurrent
   * cancelExtraCost(), finish(), and confirmCompletion() until the Payment attempt resolves.
   */
  async reserveExtraCostPayment(
    orderId: string,
    extraCostId: string,
    dto: ReserveExtraCostPaymentDto,
    now = new Date(),
  ): Promise<ReserveExtraCostPaymentResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrderRow(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });

      if (!order) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
        });
      }

      const extraCost = await tx.orderExtraCost.findFirst({
        where: { id: extraCostId, orderId },
      });

      if (!extraCost) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
        });
      }

      const report = order.inspectionPolicyVersion != null
        ? await tx.orderInspection.findUnique({ where: { orderId } }) : null;
      const decisionId = inspectionExtraDecisionId(order, report, extraCost);
      if (extraCost.status !== 'approved') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra cost status is '${extraCost.status}' and cannot be reserved for payment`,
        });
      }

      if (extraCost.paymentState === 'paid') {
        return {
          ...this.formatInternalExtraCost(order, extraCost, decisionId),
          outcome: 'already_paid' as const,
        };
      }

      if ((order.status !== 'in_progress' && !decisionId) ||
          (report?.extraCostId === extraCostId && !decisionId)) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Order status is '${order.status}'; extra costs require in_progress or a matching approved inspection decision`,
        });
      }

      if (extraCost.paymentState === 'pending') {
        if (extraCost.activePaymentAttemptId === dto.attemptId) {
          return {
            ...this.formatInternalExtraCost(order, extraCost, decisionId),
            outcome: 'reserved' as const,
          };
        }
        throw new ConflictException({
          code: ORDER_ERROR_CODES.EXTRA_COST_PAYMENT_IN_PROGRESS,
          message:
            'Extra cost payment is already reserved by another in-flight attempt',
        });
      }

      if (
        extraCost.paymentState !== 'unpaid' &&
        extraCost.paymentState !== 'failed'
      ) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra cost paymentState '${extraCost.paymentState}' cannot be reserved`,
        });
      }

      const updated = await tx.orderExtraCost.update({
        where: { id: extraCost.id },
        data: {
          paymentState: 'pending',
          activePaymentAttemptId: dto.attemptId,
          paymentReservedAt: now,
          version: { increment: 1 },
        },
      });

      return {
        ...this.formatInternalExtraCost(order, updated, decisionId),
        outcome: 'reserved' as const,
      };
    });
  }

  /**
   * Releases an extra-cost payment reservation when Wallet confirmed the debit did not commit.
   */
  async releaseExtraCostPayment(
    orderId: string,
    extraCostId: string,
    dto: ReleaseExtraCostPaymentDto,
  ): Promise<InternalOrderExtraCostResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrderRow(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });

      if (!order) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
        });
      }

      const extraCost = await tx.orderExtraCost.findFirst({
        where: { id: extraCostId, orderId },
      });

      if (!extraCost) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
        });
      }

      if (
        extraCost.paymentState !== 'pending' ||
        extraCost.activePaymentAttemptId !== dto.attemptId
      ) {
        return this.formatInternalExtraCost(order, extraCost);
      }

      const updated = await tx.orderExtraCost.update({
        where: { id: extraCost.id },
        data: {
          paymentState: dto.outcome === 'failed' ? 'failed' : 'unpaid',
          activePaymentAttemptId: null,
          paymentReservedAt: null,
          version: { increment: 1 },
        },
      });

      return this.formatInternalExtraCost(order, updated);
    });
  }

  private formatInternalExtraCost(
    order: {
      id: string;
      status: string;
      customerUserId: string;
      workerUserId: string;
    },
    extraCost: {
      id: string;
      itemName: string;
      amount: unknown;
      status: string;
      paymentState: string;
      activePaymentAttemptId?: string | null;
      approvedAt?: Date | null;
    },
    inspectionDecisionId?: string | null,
  ): InternalOrderExtraCostResponseDto {
    return {
      orderId: order.id,
      orderStatus: order.status,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      extraCostId: extraCost.id,
      itemName: extraCost.itemName,
      amount:
        typeof (extraCost.amount as { toString?: () => string })?.toString ===
        'function'
          ? (extraCost.amount as { toString: () => string }).toString()
          : String(extraCost.amount),
      status: extraCost.status,
      paymentState: extraCost.paymentState,
      activePaymentAttemptId: extraCost.activePaymentAttemptId ?? null,
      approvedAt: extraCost.approvedAt ?? null,
      ...(inspectionDecisionId ? { inspectionDecisionId } : {}),
    };
  }
}
