import { Controller, Logger, Optional } from '@nestjs/common';
import { EVENT_PATTERNS } from '@app/common';
import { isUUID } from 'class-validator';
import { EventPattern, Payload, Ctx } from '@nestjs/microservices';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConsumedEventRepository } from '../common/inbox/consumed-event.repository.js';
import { DisputeRefundReconciliationService } from '../common/inbox/dispute-refund-reconciliation.service.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';
import { OrderOutboxRepository } from '../common/outbox/order-outbox.repository.js';

export interface PaymentEventPayload {
  eventId?: string;
  orderId?: string;
  payload?: {
    orderId?: string;
    paymentId?: string;
    amount?: number | string;
    refundAmount?: number | string;
    paymentStatus?: string;
    resolutionId?: string;
    disputeResolutionId?: string;
    [key: string]: any;
  };
  data?: {
    orderId?: string;
    paymentId?: string;
    amount?: number | string;
    refundAmount?: number | string;
    paymentStatus?: string;
    resolutionId?: string;
    disputeResolutionId?: string;
    [key: string]: any;
  };
  [key: string]: any;
}

@Controller()
export class PaymentEventsConsumer {
  private readonly logger = new Logger(PaymentEventsConsumer.name);
  private readonly disputeReconciliation: DisputeRefundReconciliationService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly consumedEventRepo: ConsumedEventRepository,
    @Optional() private readonly outbox?: OrderOutboxRepository,
    @Optional() disputeReconciliation?: DisputeRefundReconciliationService,
  ) {
    this.disputeReconciliation =
      disputeReconciliation ??
      new DisputeRefundReconciliationService(prisma, consumedEventRepo, outbox);
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_DISPUTE_REFUND_COMPLETED)
  async handleDisputeRefundCompleted(
    @Payload() data: unknown,
    @Ctx() context?: any,
  ): Promise<void> {
    await this.processDisputeRefund('completed', data, context);
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_DISPUTE_REFUND_NEEDS_REVIEW)
  async handleDisputeRefundNeedsReview(
    @Payload() data: unknown,
    @Ctx() context?: any,
  ): Promise<void> {
    await this.processDisputeRefund('needs_review', data, context);
  }

  private async processDisputeRefund(
    kind: 'completed' | 'needs_review',
    raw: unknown,
    context?: any,
  ): Promise<void> {
    try {
      const result =
        await this.disputeReconciliation.processDisputeRefundEvent(kind, raw);
      if (result.outcome === 'malformed') {
        this.logger.warn(
          `Rejected malformed dispute refund event (${kind}); NACK without requeue`,
        );
        this.nackMessage(context, false);
        return;
      }
      if (result.outcome === 'mismatched') {
        this.logger.warn(
          `Parked mismatched dispute refund event (${kind}) [${result.classification}/${result.reasonCode}]: ${result.reasonDetail}`,
        );
      }
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process dispute refund ${kind}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_SUCCEEDED)
  async handlePaymentSucceeded(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    await this.processPaymentEvent(
      ORDER_CONSTANTS.EVENT_PAYMENT_SUCCEEDED,
      'paid',
      data,
      context,
    );
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_FAILED)
  async handlePaymentFailed(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    await this.processPaymentEvent(
      ORDER_CONSTANTS.EVENT_PAYMENT_FAILED,
      'failed',
      data,
      context,
    );
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_REFUNDED)
  async handlePaymentRefunded(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    const eventType = ORDER_CONSTANTS.EVENT_PAYMENT_REFUNDED;
    const eventId = data?.eventId ?? (data as any)?.id;
    const body = data?.payload ?? data?.data ?? data ?? {};
    const orderId = body?.orderId ?? data?.orderId;

    if (!eventId || !orderId) {
      this.logger.warn(
        `Received ${eventType} without valid eventId (${eventId}) or orderId (${orderId}), rejecting without requeue`,
      );
      this.nackMessage(context, false);
      return;
    }

    const resolutionId =
      typeof body?.resolutionId === 'string' && body.resolutionId.trim()
        ? body.resolutionId.trim()
        : typeof body?.disputeResolutionId === 'string' &&
            body.disputeResolutionId.trim()
          ? body.disputeResolutionId.trim()
          : undefined;

    const targetState = this.resolveRefundTargetState(body);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const isNew = await this.consumedEventRepo.recordEventIfNew(
          eventId,
          eventType,
          tx,
        );
        if (!isNew) {
          return { duplicate: true as const };
        }

        // HG-82 dispute refunds are reconciled exclusively via payment.dispute.refund.completed
        if (resolutionId) {
          return {
            duplicate: false as const,
            skippedReason: 'dispute_refund_owned_by_hg82',
          };
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM order_service.orders
            WHERE id = ${orderId}::uuid
            FOR UPDATE
          `;
        }

        const currentOrder =
          typeof tx.order.findUnique === 'function'
            ? await tx.order.findUnique({
                where: { id: orderId },
                select: { id: true, paymentState: true },
              })
            : undefined;

        if (currentOrder?.paymentState === 'refunded') {
          return {
            duplicate: false as const,
            skippedReason: 'already_fully_refunded',
          };
        }

        if (currentOrder && currentOrder.paymentState === targetState) {
          return {
            duplicate: false as const,
            skippedReason: 'already_in_target_state',
          };
        }

        await tx.order.update({
          where: { id: orderId },
          data: {
            paymentState: targetState,
          },
        });

        return { duplicate: false as const };
      });

      if (result.duplicate) {
        this.logger.debug(`Duplicate ${eventType} event ${eventId} skipped`);
        this.ackMessage(context);
        return;
      }

      if (!result.skippedReason) {
        this.logger.log(
          `Order ${orderId} projection updated to paymentState: ${targetState} from ${eventType}`,
        );
      }
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process ${eventType} for order ${orderId}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_EXTRA_COST_SUCCEEDED)
  async handlePaymentExtraCostSucceeded(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    const eventType = ORDER_CONSTANTS.EVENT_PAYMENT_EXTRA_COST_SUCCEEDED;
    const eventId = data?.eventId ?? (data as any)?.id;
    const body = data?.payload ?? data?.data ?? data ?? {};
    const orderId = body?.orderId ?? data?.orderId;
    const extraCostId = body?.extraCostId ?? (data as any)?.extraCostId;

    if (!eventId || !orderId || !extraCostId) {
      this.logger.warn(
        `Received ${eventType} without valid eventId (${eventId}), orderId (${orderId}) or extraCostId (${extraCostId}), rejecting without requeue`,
      );
      this.nackMessage(context, false);
      return;
    }

    const paidAt =
      typeof body?.paidAt === 'string' && !Number.isNaN(Date.parse(body.paidAt))
        ? new Date(body.paidAt)
        : new Date();

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const isNew = await this.consumedEventRepo.recordEventIfNew(
          eventId,
          eventType,
          tx,
        );
        if (!isNew) {
          return { duplicate: true as const };
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM order_service.orders
            WHERE id = ${orderId}::uuid
            FOR UPDATE
          `;
        }

        const extraCost = await tx.orderExtraCost.findFirst({
          where: { id: extraCostId, orderId },
        });
        if (!extraCost) {
          return { duplicate: false as const, missing: true as const };
        }

        if (extraCost.status !== 'approved') {
          return {
            duplicate: false as const,
            ignoredStatus: extraCost.status,
          };
        }

        // Legacy events remain additive; inspection charges require the exact active reservation.
        const order = await tx.order.findUnique({ where: { id: orderId } });
        const report = order?.inspectionPolicyVersion != null
          ? await tx.orderInspection.findUnique({ where: { orderId } }) : null;
        if (report && report.extraCostId === extraCostId && (
          report.decision !== 'accept_extra_cost' || !report.decisionId ||
          report.decidedByUserId !== order?.customerUserId ||
          extraCost.paymentState !== 'pending' || !extraCost.activePaymentAttemptId ||
          body.attemptId !== extraCost.activePaymentAttemptId ||
          body.extraAmount !== extraCost.amount.toString() ||
          body.customerUserId !== order?.customerUserId || body.workerUserId !== order?.workerUserId
        )) {
          return { duplicate: false as const, ignoredStatus: 'inspection_attempt_mismatch' };
        }

        await tx.orderExtraCost.update({
          where: { id: extraCost.id },
          data: {
            paymentState: 'paid',
            paidAt: extraCost.paidAt ?? paidAt,
            activePaymentAttemptId: null,
            paymentReservedAt: null,
            version: { increment: 1 },
          },
        });

        const agg = await tx.orderExtraCost.aggregate({
          where: { orderId, status: 'approved', paymentState: 'paid' },
          _sum: { amount: true },
        });

        await tx.order.update({
          where: { id: orderId },
          data: {
            extraCostsTotal: agg._sum.amount ?? 0,
          },
        });

        return { duplicate: false as const };
      });

      if (result.duplicate) {
        this.logger.debug(`Duplicate ${eventType} event ${eventId} skipped`);
      } else if (result.missing) {
        this.logger.warn(
          `Extra cost ${extraCostId} for order ${orderId} not found on ${eventType}`,
        );
      } else if (result.ignoredStatus) {
        this.logger.warn(
          `Ignored ${eventType} for extra cost ${extraCostId} on order ${orderId} because status is '${result.ignoredStatus}' (must remain excluded from extraCostsTotal)`,
        );
      } else {
        this.logger.log(
          `Extra cost ${extraCostId} on order ${orderId} marked paid and extraCostsTotal recalculated`,
        );
      }
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process ${eventType} for order ${orderId}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_EXTRA_COST_FAILED)
  async handlePaymentExtraCostFailed(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    const eventType = ORDER_CONSTANTS.EVENT_PAYMENT_EXTRA_COST_FAILED;
    const eventId = data?.eventId ?? (data as any)?.id;
    const body = data?.payload ?? data?.data ?? data ?? {};
    const orderId = body?.orderId ?? data?.orderId;
    const extraCostId = body?.extraCostId ?? (data as any)?.extraCostId;
    const attemptId =
      typeof body?.attemptId === 'string' && body.attemptId.trim()
        ? body.attemptId.trim()
        : undefined;

    if (!eventId || !orderId || !extraCostId) {
      this.logger.warn(
        `Received ${eventType} without valid eventId (${eventId}), orderId (${orderId}) or extraCostId (${extraCostId}), rejecting without requeue`,
      );
      this.nackMessage(context, false);
      return;
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const isNew = await this.consumedEventRepo.recordEventIfNew(
          eventId,
          eventType,
          tx,
        );
        if (!isNew) {
          return { duplicate: true as const };
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM order_service.orders
            WHERE id = ${orderId}::uuid
            FOR UPDATE
          `;
        }

        const extraCost = await tx.orderExtraCost.findFirst({
          where: { id: extraCostId, orderId },
        });
        if (
          !extraCost ||
          extraCost.status !== 'approved' ||
          extraCost.paymentState === 'paid'
        ) {
          return { duplicate: false as const, skipped: true as const };
        }

        const activeAttemptId =
          (extraCost as { activePaymentAttemptId?: string | null })
            .activePaymentAttemptId ?? null;
        const order = await tx.order.findUnique({ where: { id: orderId } });
        const report = order?.inspectionPolicyVersion != null
          ? await tx.orderInspection.findUnique({ where: { orderId } }) : null;
        if (report && report.extraCostId === extraCostId && (
          report.decision !== 'accept_extra_cost' || !report.decisionId ||
          report.decidedByUserId !== order?.customerUserId ||
          extraCost.paymentState !== 'pending' || !activeAttemptId || attemptId !== activeAttemptId ||
          body.extraAmount !== extraCost.amount.toString() ||
          body.customerUserId !== order?.customerUserId || body.workerUserId !== order?.workerUserId
        )) return { duplicate: false as const, skipped: true as const };
        if (attemptId && activeAttemptId && activeAttemptId !== attemptId) {
          return { duplicate: false as const, skipped: true as const };
        }

        await tx.orderExtraCost.update({
          where: { id: extraCost.id },
          data: {
            paymentState: 'failed',
            activePaymentAttemptId: null,
            paymentReservedAt: null,
            version: { increment: 1 },
          },
        });

        return { duplicate: false as const };
      });

      if (result.duplicate) {
        this.logger.debug(`Duplicate ${eventType} event ${eventId} skipped`);
      }
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process ${eventType} for order ${orderId}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  @EventPattern(EVENT_PATTERNS.PAYMENT_INSPECTION_RESOLVED)
  async handleInspectionResolved(@Payload() data: PaymentEventPayload, @Ctx() context?: any) {
    const body = data?.payload ?? data?.data ?? data ?? {};
    const eventId = data?.eventId ?? data?.id;
    const orderId = body.orderId;
    const fields = ['paidAmount','priorRefundAmount','refundAmount','inspectionGross','platformFee','workerEarning'] as const;
    if (!eventId || typeof orderId !== 'string' || !isUUID(orderId) || !isUUID(body.paymentId ?? '') ||
        !isUUID(body.decisionId ?? '') || body.status !== 'completed' || !body.breakdown ||
        fields.some(key => typeof body.breakdown[key] !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(body.breakdown[key]))) {
      this.nackMessage(context, false);
      return;
    }
    const breakdown = Object.fromEntries(fields.map(key => [key, body.breakdown[key] as string]));
    const paid = BigInt(breakdown.paidAmount), refund = BigInt(breakdown.priorRefundAmount) + BigInt(breakdown.refundAmount);
    const gross = BigInt(breakdown.inspectionGross), earning = BigInt(breakdown.workerEarning);
    if (paid !== refund + gross || gross !== earning || breakdown.platformFee !== '0') {
      this.nackMessage(context, false);
      return;
    }
    try {
      const result = await this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM order_service.orders WHERE id = ${orderId}::uuid FOR UPDATE`;
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order || order.status !== 'cancelled' || order.inspectionResolutionId !== body.decisionId ||
            order.customerUserId !== body.customerUserId || order.workerUserId !== body.workerUserId ||
            order.inspectionFeeSnapshot == null || !order.inspectionPolicyVersion ||
            !['valid_inspection_fee','no_inspection_fee'].includes(order.inspectionDisposition ?? '') ||
            gross !== (order.inspectionDisposition === 'valid_inspection_fee' ? BigInt(order.inspectionFeeSnapshot.toString()) : 0n)) return false;
        if (order.inspectionFinancialStatus === 'completed') {
          const stored = order.inspectionFinancialBreakdown as Record<string, unknown> | null;
          return stored != null && fields.every(key => stored[key] === breakdown[key]);
        }
        if (!(await this.consumedEventRepo.recordEventIfNew(eventId, EVENT_PATTERNS.PAYMENT_INSPECTION_RESOLVED, tx))) return true;
        await tx.order.update({ where: { id: orderId }, data: { inspectionFinancialStatus: 'completed', inspectionFinancialBreakdown: breakdown } });
        return true;
      });
      if (!result) this.nackMessage(context, false);
      else this.ackMessage(context);
    } catch (err) {
      this.nackMessage(context, true);
      throw err;
    }
  }

  @EventPattern(ORDER_CONSTANTS.EVENT_PAYMENT_SETTLED)
  async handlePaymentSettled(
    @Payload() data: PaymentEventPayload,
    @Ctx() context?: any,
  ): Promise<void> {
    const eventType = ORDER_CONSTANTS.EVENT_PAYMENT_SETTLED;
    const eventId = data?.eventId ?? (data as any)?.id;
    const body = data?.payload ?? data?.data ?? data ?? {};
    const orderId = body?.orderId ?? data?.orderId;

    if (!eventId || !orderId) {
      this.logger.warn(
        `Received ${eventType} without valid eventId (${eventId}) or orderId (${orderId}), rejecting without requeue`,
      );
      this.nackMessage(context, false);
      return;
    }

    const settledAt =
      typeof body?.settledAt === 'string' && !Number.isNaN(Date.parse(body.settledAt))
        ? new Date(body.settledAt)
        : new Date();

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const isNew = await this.consumedEventRepo.recordEventIfNew(
          eventId,
          eventType,
          tx,
        );
        if (!isNew) {
          return { duplicate: true as const };
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM order_service.orders
            WHERE id = ${orderId}::uuid
            FOR UPDATE
          `;
        }

        const currentOrder =
          typeof tx.order.findUnique === 'function'
            ? await tx.order.findUnique({
                where: { id: orderId },
                select: { id: true, settlementClaimState: true, settledAt: true },
              })
            : undefined;

        if (!currentOrder) {
          return { duplicate: false as const, missing: true as const };
        }

        if (currentOrder.settlementClaimState === 'settled') {
          return { duplicate: false as const, alreadySettled: true as const };
        }

        await tx.order.update({
          where: { id: orderId },
          data: {
            settlementClaimState: 'settled',
            settledAt: currentOrder.settledAt ?? settledAt,
          },
        });

        return { duplicate: false as const };
      });

      if (result.duplicate) {
        this.logger.debug(`Duplicate ${eventType} event ${eventId} skipped`);
      } else if (result.missing) {
        this.logger.warn(`Order ${orderId} not found on ${eventType}`);
      }
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process ${eventType} for order ${orderId}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  private resolveRefundTargetState(
    body: Record<string, any>,
  ): 'refunded' | 'partially_refunded' {
    if (body?.paymentStatus === 'partially_refunded') {
      return 'partially_refunded';
    }
    if (body?.paymentStatus === 'refunded') {
      return 'refunded';
    }
    const rawTotal = body?.amount;
    const rawRefund = body?.refundAmount ?? body?.refundAmountVnd;
    if (
      rawTotal !== undefined &&
      rawRefund !== undefined &&
      /^\d+$/.test(String(rawTotal)) &&
      /^\d+$/.test(String(rawRefund))
    ) {
      const total = BigInt(String(rawTotal));
      const refunded = BigInt(String(rawRefund));
      if (refunded > 0n && refunded < total) {
        return 'partially_refunded';
      }
    }
    return 'refunded';
  }

  private async processPaymentEvent(
    eventType: string,
    targetPaymentState: 'paid' | 'failed',
    data: PaymentEventPayload,
    context?: any,
  ): Promise<void> {
    const eventId = data?.eventId ?? (data as any)?.id;
    const orderId =
      data?.payload?.orderId ?? data?.data?.orderId ?? data?.orderId;

    if (!eventId || !orderId) {
      this.logger.warn(
        `Received ${eventType} without valid eventId (${eventId}) or orderId (${orderId}), rejecting without requeue`,
      );
      this.nackMessage(context, false);
      return;
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const isNew = await this.consumedEventRepo.recordEventIfNew(
          eventId,
          eventType,
          tx,
        );

        if (!isNew) {
          return { duplicate: true as const };
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM order_service.orders
            WHERE id = ${orderId}::uuid
            FOR UPDATE
          `;
        }

        const currentOrder =
          typeof tx.order.findUnique === 'function'
            ? await tx.order.findUnique({
                where: { id: orderId },
                select: { id: true, paymentState: true },
              })
            : undefined;

        if (currentOrder) {
          if (
            targetPaymentState === 'paid' &&
            (currentOrder.paymentState === 'refunded' ||
              currentOrder.paymentState === 'partially_refunded')
          ) {
            return {
              duplicate: false as const,
              skippedState: currentOrder.paymentState,
            };
          }

          if (
            targetPaymentState === 'failed' &&
            !['unpaid', 'pending', 'failed'].includes(currentOrder.paymentState)
          ) {
            return {
              duplicate: false as const,
              skippedState: currentOrder.paymentState,
            };
          }
        }

        await tx.order.update({
          where: { id: orderId },
          data: {
            paymentState: targetPaymentState,
          },
        });

        return { duplicate: false as const };
      });

      if (result.duplicate) {
        this.logger.debug(
          `Duplicate ${eventType} event ${eventId} skipped`,
        );
        this.ackMessage(context);
        return;
      }

      if (result.skippedState) {
        this.logger.warn(
          `Skipped applying ${eventType} (${targetPaymentState}) to order ${orderId} in terminal/paid state '${result.skippedState}'`,
        );
        this.ackMessage(context);
        return;
      }

      this.logger.log(
        `Order ${orderId} projection updated to paymentState: ${targetPaymentState}`,
      );
      this.ackMessage(context);
    } catch (error) {
      this.logger.error(
        `Failed to process ${eventType} for order ${orderId}: ${(error as Error).message}`,
      );
      this.nackMessage(context, true);
      throw error;
    }
  }

  private ackMessage(context: any): void {
    if (context && typeof context.getChannelRef === 'function') {
      const channel = context.getChannelRef();
      const originalMsg = context.getMessage?.();
      if (channel && originalMsg) {
        channel.ack(originalMsg);
      }
    }
  }

  private nackMessage(context: any, requeue = true): void {
    if (context && typeof context.getChannelRef === 'function') {
      const channel = context.getChannelRef();
      const originalMsg = context.getMessage?.();
      if (channel && originalMsg) {
        channel.nack(originalMsg, false, requeue);
      }
    }
  }
}
