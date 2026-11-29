import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { EVENT_PATTERNS } from '@app/common';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import { markOrderCompleted } from '../common/domain/order-completion.js';
import { resolveSettlementHoldMs } from '../common/domain/settlement-hold.js';
import { PaymentInboxService } from '../common/inbound/payment-inbox.service.js';
import {
  PermanentInboundError,
  RetryableInboundError,
  requireUuid,
  unwrapInboundEvent,
} from '../common/inbound/inbound-event.js';
import { parseOrderAmount } from '../common/money/payment-money.js';
import {
  paymentCancelledEvent,
  paymentPendingEvent,
  type PaymentTx,
} from '../common/outbox/payment-events.js';
import { PaymentOutboxService } from '../common/outbox/payment-outbox.service.js';
import { CommissionRuleService } from '../commission-rules/commission-rule.service.js';
import { RefundsService } from '../refunds/refunds.service.js';

export const ORDER_CREATED = EVENT_PATTERNS.ORDER_CREATED;
export const ORDER_COMPLETED = EVENT_PATTERNS.ORDER_COMPLETED;
export const ORDER_CANCELLED = EVENT_PATTERNS.ORDER_CANCELLED;
export const ORDER_WARRANTY_COMPLETED = EVENT_PATTERNS.ORDER_WARRANTY_COMPLETED;
export const ORDER_DISPUTED = EVENT_PATTERNS.ORDER_DISPUTED;
export const ORDER_DISPUTE_RESOLVED = EVENT_PATTERNS.ORDER_DISPUTE_RESOLVED;
export const ORDER_EXTRA_COST_APPROVED = EVENT_PATTERNS.ORDER_EXTRA_COST_APPROVED;
export const ORDER_EXTRA_COST_CANCELLED = EVENT_PATTERNS.ORDER_EXTRA_COST_CANCELLED;
export const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

export interface OrderEventData {
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  amount: bigint;
  occurredAt: Date | null;
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseOrderEvent(
  data: Record<string, unknown>,
  timestampKey: string,
  requireAmount = true,
  preferFinalTotal = false,
): OrderEventData {
  const customerUserId = requireUuid(data, 'customerUserId', 'customerId');
  const workerUserId = requireUuid(data, 'workerUserId', 'workerId');
  if (customerUserId === workerUserId) throw new PermanentInboundError('Customer and worker must be different users');
  let amount = 0n;
  if (requireAmount) {
    const rawAmount =
      preferFinalTotal && typeof data.finalTotalAmount === 'string'
        ? data.finalTotalAmount
        : data.agreedPrice;
    if (typeof rawAmount !== 'string') throw new PermanentInboundError('agreedPrice is required');
    try {
      amount = parseOrderAmount(rawAmount);
    } catch {
      throw new PermanentInboundError('agreedPrice must be an exact whole VND amount');
    }
    if (data.currency !== undefined && data.currency !== 'VND') throw new PermanentInboundError('Only VND is supported');
  }
  return {
    orderId: requireUuid(data, 'orderId'),
    customerUserId,
    workerUserId,
    amount,
    occurredAt: parseDate(data[timestampKey]),
  };
}

@Injectable()
export class OrderEventsService implements OnModuleInit {
  private readonly logger = new Logger(OrderEventsService.name);

  constructor(
    private readonly inbox: PaymentInboxService,
    private readonly commission: CommissionRuleService,
    private readonly outbox: PaymentOutboxService,
    @Optional() private readonly database?: PaymentPrismaService,
    @Optional() private readonly refunds?: RefundsService,
  ) {}

  onModuleInit(): void {
    this.inbox.register(ORDER_CREATED, (data, tx) => this.onCreated(data, tx));
    this.inbox.register(ORDER_COMPLETED, (data, tx) => this.onCompleted(data, tx));
    this.inbox.register(ORDER_CANCELLED, (data, tx) => this.onCancelled(data, tx));
    this.inbox.register(ORDER_WARRANTY_COMPLETED, (data, tx) => this.onWarrantyCompleted(data, tx));
    this.inbox.register(ORDER_DISPUTED, (data, tx) => this.onDisputed(data, tx));
    this.inbox.register(ORDER_DISPUTE_RESOLVED, (data, tx) => this.onDisputeResolved(data, tx));
    this.inbox.register(ORDER_EXTRA_COST_APPROVED, (data, tx) => this.onExtraCostApproved(data, tx));
    this.inbox.register(ORDER_EXTRA_COST_CANCELLED, (data, tx) => this.onExtraCostCancelled(data, tx));
  }

  // order.created pre-creates the payment with baseAmount + commission snapshot and emits payment.pending immediately.
  async onCreated(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'createdAt');
    const existing = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (existing) {
      const existingBase = existing.baseAmount ?? existing.amount;
      if (
        existing.customerUserId !== order.customerUserId ||
        existing.workerUserId !== order.workerUserId ||
        existingBase !== order.amount
      ) {
        throw new PermanentInboundError('order.created contradicts the existing payment snapshot');
      }
      return;
    }
    const snapshot = await this.commission.snapshotFor(tx, order.amount, order.occurredAt ?? new Date());
    const created = await tx.payment.create({
      data: {
        orderId: order.orderId,
        customerUserId: order.customerUserId,
        workerUserId: order.workerUserId,
        baseAmount: order.amount,
        amount: order.amount,
        commissionRuleId: snapshot.commissionRuleId,
        commissionRatePercent: snapshot.commissionRatePercent,
        platformFee: snapshot.platformFee,
        workerEarning: snapshot.workerEarning,
      },
    });
    await this.outbox.enqueue(
      tx,
      paymentPendingEvent({
        id: created.id ?? order.orderId,
        orderId: created.orderId ?? order.orderId,
        customerUserId: created.customerUserId ?? order.customerUserId,
        workerUserId: created.workerUserId ?? order.workerUserId,
        amount: created.amount ?? order.amount,
        platformFee: created.platformFee ?? snapshot.platformFee,
        workerEarning: created.workerEarning ?? snapshot.workerEarning,
        method: created.method ?? null,
        paidAt: created.paidAt ?? null,
      }),
    );
  }

  // order.completed marks the start of the 36h escrow hold window for upfront-paid orders
  // (while preserving legacy completion stamping for historical pending/failed orders).
  async onCompleted(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'completedAt', true, true);
    await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${order.orderId}::uuid FOR UPDATE`;
    const payment = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the completed order is not created yet');
    if (payment.status === 'processing') {
      throw new RetryableInboundError('Payment is being processed; completion deferred');
    }
    if (
      payment.customerUserId !== order.customerUserId ||
      payment.workerUserId !== order.workerUserId ||
      payment.amount !== order.amount
    ) {
      throw new PermanentInboundError('order.completed contradicts the payment snapshot');
    }
    if (!order.occurredAt) throw new PermanentInboundError('completedAt is required for order.completed');

    if (['succeeded', 'partially_refunded'].includes(payment.status)) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { orderCompletedAt: order.occurredAt },
      });
      if (typeof tx.paymentSettlement?.updateMany === 'function') {
        await tx.paymentSettlement.updateMany({
          where: { paymentId: payment.id, status: 'pending' },
          data: {
            releaseAt: new Date(order.occurredAt.getTime() + resolveSettlementHoldMs()),
            disputeFrozenAt: null,
          },
        });
      }
      return;
    }

    await markOrderCompleted(tx, payment, order.occurredAt, this.outbox);
  }

  async onWarrantyCompleted(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'completedAt', false);
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${order.orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the warranty-completed order is not created yet');
    if (payment.customerUserId !== order.customerUserId || payment.workerUserId !== order.workerUserId) {
      throw new PermanentInboundError('order.warranty.completed contradicts the payment snapshot');
    }
    if (!order.occurredAt) throw new PermanentInboundError('completedAt is required for order.warranty.completed');

    await tx.payment.update({
      where: { id: payment.id },
      data: { orderCompletedAt: order.occurredAt },
    });
    if (typeof tx.paymentSettlement?.updateMany === 'function') {
      await tx.paymentSettlement.updateMany({
        where: { paymentId: payment.id, status: 'pending' },
        data: {
          disputeFrozenAt: null,
          releaseAt: new Date(order.occurredAt.getTime() + resolveSettlementHoldMs()),
        },
      });
    }
  }

  async onDisputed(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'disputedAt', false);
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${order.orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the disputed order is not created yet');
    if (payment.customerUserId !== order.customerUserId || payment.workerUserId !== order.workerUserId) {
      throw new PermanentInboundError('order.disputed contradicts the payment snapshot');
    }

    if (typeof tx.paymentSettlement?.updateMany === 'function') {
      await tx.paymentSettlement.updateMany({
        where: { paymentId: payment.id, status: 'pending' },
        data: { disputeFrozenAt: order.occurredAt ?? new Date() },
      });
    }
  }

  async onDisputeResolved(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'resolvedAt', false);
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${order.orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the resolved dispute is not created yet');
    if (payment.customerUserId !== order.customerUserId || payment.workerUserId !== order.workerUserId) {
      throw new PermanentInboundError('order.dispute.resolved contradicts the payment snapshot');
    }

    if (typeof tx.paymentSettlement?.updateMany !== 'function') return;

    if (data.action === 'dismiss') {
      await tx.paymentSettlement.updateMany({
        where: { paymentId: payment.id, status: 'pending' },
        data: { disputeFrozenAt: null, nextRetryAt: new Date() },
      });
    } else if (data.action === 'rework') {
      await tx.paymentSettlement.updateMany({
        where: { paymentId: payment.id, status: 'pending' },
        data: { disputeFrozenAt: new Date(), releaseAt: null },
      });
    }
  }

  async onExtraCostApproved(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const orderId = requireUuid(data, 'orderId');
    const extraCostId = requireUuid(data, 'extraCostId');
    const customerUserId = requireUuid(data, 'customerUserId', 'customerId');
    const workerUserId = requireUuid(data, 'workerUserId', 'workerId');
    if (customerUserId === workerUserId) {
      throw new PermanentInboundError('Customer and worker must be different users');
    }
    if (typeof data.amount !== 'string' && typeof data.amount !== 'number') {
      throw new PermanentInboundError('amount is required for order.extra_cost.approved');
    }

    let extraAmount: bigint;
    try {
      extraAmount = parseOrderAmount(String(data.amount));
    } catch {
      throw new PermanentInboundError('extra cost amount must be an exact positive whole VND amount');
    }

    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the order is not created yet');
    if (payment.status === 'processing') {
      throw new RetryableInboundError('Payment is being processed; extra cost approval deferred');
    }
    if (payment.customerUserId !== customerUserId || payment.workerUserId !== workerUserId) {
      throw new PermanentInboundError('order.extra_cost.approved contradicts the payment snapshot');
    }

    const existingCharge = await tx.paymentExtraCharge.findUnique({
      where: { extraCostId },
    });
    if (existingCharge) {
      if (
        existingCharge.paymentId !== payment.id ||
        existingCharge.orderId !== orderId ||
        existingCharge.amount !== extraAmount
      ) {
        throw new PermanentInboundError('order.extra_cost.approved contradicts the existing extra charge');
      }
      return;
    }

    if (payment.status !== 'succeeded') {
      throw new PermanentInboundError(
        `order.extra_cost.approved requires base payment to be succeeded (current: ${payment.status})`,
      );
    }

    await tx.paymentExtraCharge.upsert({
      where: { extraCostId },
      create: {
        paymentId: payment.id,
        extraCostId,
        orderId,
        amount: extraAmount,
        status: 'pending',
      },
      update: {},
    });
  }

  async onExtraCostCancelled(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const orderId = requireUuid(data, 'orderId');
    const extraCostId = requireUuid(data, 'extraCostId');

    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the order is not created yet');

    const extraCharge = await tx.paymentExtraCharge.findUnique({
      where: { extraCostId },
    });
    if (!extraCharge) return;

    if (extraCharge.paymentId !== payment.id || extraCharge.orderId !== orderId) {
      throw new PermanentInboundError('order.extra_cost.cancelled contradicts the existing extra charge');
    }
    if (extraCharge.status === 'processing') {
      throw new RetryableInboundError('Extra charge is currently processing; cancellation deferred');
    }
    if (['pending', 'failed'].includes(extraCharge.status)) {
      await tx.paymentExtraCharge.update({
        where: { id: extraCharge.id },
        data: { status: 'cancelled' },
      });
      return;
    }

    if (extraCharge.status !== 'cancelled') {
      this.logger.warn(
        `order.extra_cost.cancelled ignored: extra charge ${extraCharge.id} is already ${extraCharge.status}`,
      );
    }
  }

  async onCancelled(data: Record<string, unknown>, tx: PaymentTx): Promise<void> {
    const order = parseOrderEvent(data, 'cancelledAt', false);
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${order.orderId}::uuid FOR UPDATE`;
    }
    const payment = await tx.payment.findUnique({ where: { orderId: order.orderId } });
    if (!payment) throw new RetryableInboundError('Payment for the cancelled order is not created yet');
    if (payment.status === 'cancelled' || payment.status === 'refunded') return;
    if (payment.status === 'processing') throw new RetryableInboundError('Payment is being processed; cancellation deferred');

    if (['pending', 'failed'].includes(payment.status)) {
      // Compare-and-set so a concurrent confirmation cannot be overwritten.
      const changed = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ['pending', 'failed'] } },
        data: { status: 'cancelled' },
      });
      if (changed.count === 0) throw new RetryableInboundError('Payment changed concurrently; retry cancellation');
      await this.outbox.enqueue(tx, paymentCancelledEvent({ ...payment, method: payment.method }));
      return;
    }

    if (payment.status === 'succeeded' && payment.method === 'point') {
      const settlement =
        typeof tx.paymentSettlement?.findUnique === 'function'
          ? await tx.paymentSettlement.findUnique({ where: { paymentId: payment.id } })
          : null;
      if (settlement?.status === 'pending') {
        const idempotencyKey = `cancel:${order.orderId}`;
        const existingRefund = await tx.refund.findUnique({ where: { idempotencyKey } });
        if (existingRefund) return;

        const reserved = await tx.refund.aggregate({
          where: { paymentId: payment.id, status: { in: ['pending', 'processing', 'needs_review', 'completed'] } },
          _sum: { amountVnd: true },
        });
        const refundable = payment.amount - (reserved._sum.amountVnd ?? 0n);
        if (refundable <= 0n) return;

        const now = new Date();
        await tx.refund.create({
          data: {
            paymentId: payment.id,
            requestedByUserId: null,
            amountVnd: refundable,
            reason: 'Order cancelled before work started',
            idempotencyKey,
            approvedByUserId: SYSTEM_ACTOR_ID,
            approvedAt: now,
            decisionNote: 'Automatic 100% escrow refund on order cancellation before execution',
            status: 'needs_review',
            failureReason: 'Awaiting funded Wallet refund confirmation',
          },
        });
        return;
      }
    }

    this.logger.warn(`order.cancelled ignored: payment ${payment.id} is already ${payment.status}`);
  }

  async executeCancelRefundAfterInbox(raw: unknown): Promise<void> {
    if (!this.database || !this.refunds) return;
    let event;
    try {
      event = unwrapInboundEvent(raw);
    } catch {
      return;
    }
    const orderId = event.data.orderId;
    if (typeof orderId !== 'string') return;
    try {
      const refund = await this.database.client.refund.findUnique({
        where: { idempotencyKey: `cancel:${orderId}` },
      });
      if (refund && ['needs_review', 'processing'].includes(refund.status)) {
        await this.refunds.execute(refund.id);
      }
    } catch (error) {
      this.logger.warn(
        `Cancel refund execution deferred to reconciliation: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }
}
