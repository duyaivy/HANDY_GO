import { EVENT_PATTERNS } from '@app/common';
import type { Prisma } from '@prisma/payment-client';

export const PAYMENT_SOURCE = 'payment-service';

export type PaymentTx = Prisma.TransactionClient;

export interface OutboxEventInput {
  aggregateType: 'payment' | 'refund' | 'topup' | 'payout';
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

interface PaymentEventSubject {
  id: string;
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  amount: bigint;
  platformFee: bigint;
  workerEarning: bigint;
  method: string | null;
  paidAt: Date | null;
  status?: string;
}

// Contract shared with Order (orderId/payload.orderId) and Notification (paymentId/payerId).
function paymentBase(payment: PaymentEventSubject) {
  return {
    source: PAYMENT_SOURCE,
    paymentId: payment.id,
    orderId: payment.orderId,
    payerId: payment.customerUserId,
    customerUserId: payment.customerUserId,
    workerUserId: payment.workerUserId,
    amount: payment.amount.toString(),
    currency: 'VND',
  };
}

export function paymentPendingEvent(payment: PaymentEventSubject): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: 'payment.pending',
    payload: { ...paymentBase(payment), method: payment.method },
  };
}

export function paymentSucceededEvent(payment: PaymentEventSubject): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: 'payment.succeeded',
    payload: {
      ...paymentBase(payment),
      method: payment.method,
      platformFee: payment.platformFee.toString(),
      workerEarning: payment.workerEarning.toString(),
      paidAt: payment.paidAt?.toISOString() ?? null,
    },
  };
}

export function paymentFailedEvent(payment: PaymentEventSubject, failureReason: string): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: 'payment.failed',
    payload: { ...paymentBase(payment), method: payment.method, failureReason },
  };
}

export function paymentCancelledEvent(payment: PaymentEventSubject): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: 'payment.cancelled',
    payload: paymentBase(payment),
  };
}

export function paymentRefundedEvent(
  payment: PaymentEventSubject,
  refund: { id: string; amountVnd: bigint; disputeResolutionId?: string | null },
  inspectionDecisionId?: string,
): OutboxEventInput {
  return {
    aggregateType: 'refund',
    aggregateId: refund.id,
    eventType: EVENT_PATTERNS.PAYMENT_REFUNDED,
    payload: {
      ...paymentBase(payment),
      refundId: refund.id,
      recipientId: payment.customerUserId,
      refundAmount: refund.amountVnd.toString(),
      ...(payment.status ? { paymentStatus: payment.status } : {}),
      ...(refund.disputeResolutionId ? { resolutionId: refund.disputeResolutionId } : {}),
      ...(inspectionDecisionId ? { purpose: 'inspection', decisionId: inspectionDecisionId } : {}),
    },
  };
}

export function paymentSettledEvent(
  payment: PaymentEventSubject,
  settlement: {
    id: string;
    grossAmount: bigint;
    platformFee: bigint;
    workerEarning: bigint;
    walletTransferId?: string | null;
    settledAt: Date;
  },
): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: EVENT_PATTERNS.PAYMENT_SETTLED,
    payload: {
      ...paymentBase(payment),
      settlementId: settlement.id,
      grossAmount: settlement.grossAmount.toString(),
      platformFee: settlement.platformFee.toString(),
      workerEarning: settlement.workerEarning.toString(),
      walletTransferId: settlement.walletTransferId ?? null,
      settledAt: settlement.settledAt.toISOString(),
    },
  };
}

export function paymentExtraCostSucceededEvent(
  payment: PaymentEventSubject,
  extraCharge: {
    id: string;
    extraCostId: string;
    amount: bigint;
    paidAt?: Date | null;
    attemptId?: string;
  },
): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: EVENT_PATTERNS.PAYMENT_EXTRA_COST_SUCCEEDED,
    payload: {
      ...paymentBase(payment),
      extraChargeId: extraCharge.id,
      extraCostId: extraCharge.extraCostId,
      extraAmount: extraCharge.amount.toString(),
      ...(extraCharge.attemptId ? { attemptId: extraCharge.attemptId } : {}),
      totalAmount: payment.amount.toString(),
      platformFee: payment.platformFee.toString(),
      workerEarning: payment.workerEarning.toString(),
      paidAt: extraCharge.paidAt?.toISOString() ?? null,
    },
  };
}

export function paymentExtraCostFailedEvent(
  payment: PaymentEventSubject,
  extraCharge: {
    id: string;
    extraCostId: string;
    amount: bigint;
    attemptId?: string;
  },
  failureReason: string,
): OutboxEventInput {
  return {
    aggregateType: 'payment',
    aggregateId: payment.id,
    eventType: EVENT_PATTERNS.PAYMENT_EXTRA_COST_FAILED,
    payload: {
      ...paymentBase(payment),
      extraChargeId: extraCharge.id,
      extraCostId: extraCharge.extraCostId,
      extraAmount: extraCharge.amount.toString(),
      ...(extraCharge.attemptId ? { attemptId: extraCharge.attemptId } : {}),
      failureReason,
    },
  };
}

// Wallet's top-up consumer reads these fields from the message root while the shared
// outbox publisher also exposes `data`/`payload`; both shapes are kept intentionally.
export function topupSucceededEvent(topup: {
  id: string;
  userId: string;
  pointsToCredit: bigint;
  idempotencyKey: string;
  provider?: string;
}): OutboxEventInput {
  const business = {
    userId: topup.userId,
    paymentId: topup.id,
    topupId: topup.id,
    amount: topup.pointsToCredit.toString(),
    idempotencyKey: topup.idempotencyKey,
    provider: topup.provider ?? 'vnpay',
    isSimulated: topup.provider === 'mock',
  };
  return {
    aggregateType: 'topup',
    aggregateId: topup.id,
    eventType: 'payment.topup.succeeded',
    payload: { ...business, source: PAYMENT_SOURCE, producer: PAYMENT_SOURCE, data: business },
  };
}


export function paymentInspectionResolvedEvent(payment: PaymentEventSubject, resolution: {
  decisionId: string; paidAmount: bigint; priorRefundAmount: bigint; refundTarget: bigint; feeSnapshot: bigint; disposition: string;
}, occurredAt: Date): OutboxEventInput {
  const earning = resolution.paidAmount - resolution.refundTarget;
  if (earning < 0n || resolution.paidAmount < 0n || resolution.priorRefundAmount < 0n ||
      resolution.priorRefundAmount > resolution.refundTarget || !['valid_inspection_fee','no_inspection_fee'].includes(resolution.disposition) ||
      earning !== (resolution.disposition === 'valid_inspection_fee' ? resolution.feeSnapshot : 0n)) {
    throw new Error('Inspection financial outcome does not conserve funded escrow');
  }
  return {
    aggregateType: 'payment', aggregateId: payment.id, eventType: EVENT_PATTERNS.PAYMENT_INSPECTION_RESOLVED,
    payload: { ...paymentBase(payment), decisionId: resolution.decisionId, status: 'completed',
      breakdown: { paidAmount: resolution.paidAmount.toString(), priorRefundAmount: resolution.priorRefundAmount.toString(),
        refundAmount: (resolution.refundTarget - resolution.priorRefundAmount).toString(), inspectionGross: earning.toString(),
        platformFee: '0', workerEarning: earning.toString() }, occurredAt: occurredAt.toISOString() },
  };
}
