import { isISO8601, isUUID } from 'class-validator';
import type { MessageCreatedEvent } from '../../../../libs/common/src/message-contracts/types.js';

export const NOTIFICATION_EVENTS = [
  'message.created',
  'matching.eligible_workers.ready',
  'matching.completed',
  'bid.submitted',
  'bid.revised',
  'booking_proposal.created',
  'booking_proposal.changes_requested',
  'booking_proposal.rejected',
  'order.created',
  'order.inspection.reported',
  'order.inspection.reminder',
  'order.inspection.decided',
  'order.inspection.resolution_updated',
  'order.extra_cost.approved',
  'payment.inspection.resolved',
  'order.status.changed',
  'order.cancelled',
  'order.completed',
  'order.warranty.completed',
  'order.dispute.decision.recorded',
  'order.dispute.resolved',
  'payment.succeeded',
  'payment.failed',
  'payment.refunded',
  'wallet.credited',
  'wallet.debited',
  'wallet.balance.adjusted',
  'worker.service_registration.approved',
  'worker.service_registration.rejected',
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENTS)[number];
type BidData = { bidId: string; requestId: string; customerId: string };
type ProposalData = {
  proposalId: string;
  requestId: string;
  customerId: string;
  workerId: string;
};
type OrderData = { orderId: string; customerId: string; workerId: string };
type WalletData = {
  walletOwnerId: string;
  transactionId: string;
  reason?: string;
  paymentId?: string;
  orderId?: string;
  referenceType?: string;
};

export interface EventDataMap {
  'message.created': MessageCreatedEvent['data'];
  'matching.eligible_workers.ready': {
    requestId: string;
    matchingRunId: string;
    chunkId: string;
    eligibleWorkerIds: string[];
  };
  'matching.completed': {
    requestId: string;
    customerId?: string;
  };
  'bid.submitted': BidData;
  'bid.revised': BidData;
  'booking_proposal.created': ProposalData;
  'booking_proposal.changes_requested': ProposalData;
  'booking_proposal.rejected': ProposalData;
  'order.created': OrderData;
  'order.status.changed': OrderData & {
    previousStatus: string;
    nextStatus: string;
    notificationKind: 'status_update' | 'completed' | 'cancelled';
  };
  'order.inspection.reported': OrderData & { reportId: string; recommendation: 'retain_price' | 'additional_cost'; decisionDeadlineAt: string };
  'order.inspection.reminder': OrderData & { reportId: string; recommendation: 'retain_price' | 'additional_cost'; decisionDeadlineAt: string };
  'order.inspection.decided': OrderData & { reportId: string; decisionId: string; decision: 'accept_original' | 'accept_extra_cost' | 'reject_repair' };
  'order.inspection.resolution_updated': OrderData & { decisionId: string; inspectionDisposition: 'valid_inspection_fee' | 'no_inspection_fee' };
  'order.extra_cost.approved': OrderData & { extraCostId: string; reportId?: string; decisionId?: string };
  'payment.inspection.resolved': OrderData & { paymentId: string; decisionId: string; status: 'completed'; breakdown: Record<string, string> };
  'order.cancelled': OrderData & { decisionId?: string; inspectionDisposition?: 'valid_inspection_fee' | 'no_inspection_fee'; inspectionCancellationReason?: string };
  'order.completed': OrderData;
  'order.warranty.completed': OrderData;
  'order.dispute.decision.recorded': OrderData & { resolutionId: string; action: 'dismiss' | 'rework' | 'refund' };
  'order.dispute.resolved': OrderData & { resolutionId: string; action: 'dismiss' | 'rework' | 'refund' };
  'payment.succeeded': { paymentId: string; payerId: string };
  'payment.failed': { paymentId: string; payerId: string };
  'payment.refunded': {
    paymentId: string;
    refundId: string;
    recipientId: string;
    resolutionId?: string;
    purpose?: 'inspection';
    decisionId?: string;
  };
  'wallet.credited': WalletData;
  'wallet.debited': WalletData;
  'wallet.balance.adjusted': WalletData;
  'worker.service_registration.approved': {
    registrationId: string;
    userId: string;
    workerProfileId?: string;
    decision?: string;
  };
  'worker.service_registration.rejected': {
    registrationId: string;
    userId: string;
    workerProfileId?: string;
    decision?: string;
    reason?: string;
  };
}

export type NotificationEvent = {
  [K in NotificationEventType]: {
    eventId: string;
    eventType: K;
    eventVersion: 1;
    source: string;
    occurredAt: string;
    correlationId?: string;
    data: EventDataMap[K];
  };
}[NotificationEventType];

export class PermanentEventError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

const bid = ['bidId', 'requestId', 'customerId'];
const proposal = ['proposalId', 'requestId', 'customerId', 'workerId'];
const order = ['orderId', 'customerId', 'workerId'];
const wallet = ['walletOwnerId', 'transactionId'];
export const EVENT_CONTRACTS = {
  'message.created': {
    source: 'message-service',
    ids: [
      'messageId',
      'conversationId',
      'requestId',
      'senderId',
      'recipientId',
    ],
  },
  'matching.eligible_workers.ready': {
    source: 'matching-service',
    ids: ['requestId', 'matchingRunId', 'chunkId'],
  },
  'matching.completed': {
    source: 'matching-service',
    ids: ['requestId'],
  },
  'bid.submitted': { source: 'bidding-service', ids: bid },
  'bid.revised': { source: 'bidding-service', ids: bid },
  'booking_proposal.created': { source: 'order-service', ids: proposal },
  'booking_proposal.changes_requested': {
    source: 'order-service',
    ids: proposal,
  },
  'booking_proposal.rejected': { source: 'order-service', ids: proposal },
  'order.created': { source: 'order-service', ids: order },
  'order.inspection.reported': { source: 'order-service', ids: [...order, 'reportId'] },
  'order.inspection.reminder': { source: 'order-service', ids: [...order, 'reportId'] },
  'order.inspection.decided': { source: 'order-service', ids: [...order, 'reportId', 'decisionId'] },
  'order.inspection.resolution_updated': { source: 'order-service', ids: [...order, 'decisionId'] },
  'order.extra_cost.approved': { source: 'order-service', ids: [...order, 'extraCostId'] },
  'payment.inspection.resolved': { source: 'payment-service', ids: [...order, 'paymentId', 'decisionId'] },
  'order.status.changed': { source: 'order-service', ids: order },
  'order.cancelled': { source: 'order-service', ids: order },
  'order.completed': { source: 'order-service', ids: order },
  'order.warranty.completed': { source: 'order-service', ids: order },
  'order.dispute.decision.recorded': { source: 'order-service', ids: [...order, 'resolutionId'] },
  'order.dispute.resolved': { source: 'order-service', ids: [...order, 'resolutionId'] },
  'payment.succeeded': {
    source: 'payment-service',
    ids: ['paymentId', 'payerId'],
  },
  'payment.failed': {
    source: 'payment-service',
    ids: ['paymentId', 'payerId'],
  },
  'payment.refunded': {
    source: 'payment-service',
    ids: ['paymentId', 'refundId', 'recipientId'],
  },
  'wallet.credited': { source: 'wallet-service', ids: wallet },
  'wallet.debited': { source: 'wallet-service', ids: wallet },
  'wallet.balance.adjusted': { source: 'wallet-service', ids: wallet },
  'worker.service_registration.approved': {
    source: 'user-trust-service',
    ids: ['registrationId', 'userId'],
  },
  'worker.service_registration.rejected': {
    source: 'user-trust-service',
    ids: ['registrationId', 'userId'],
  },
} satisfies Record<NotificationEventType, { source: string; ids: string[] }>;

export const MAX_EVENT_BYTES = 128 * 1024;
export const MAX_MATCHING_RECIPIENTS = 500;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Accept the existing Nest packet, or a raw envelope. Never infer identity. */
export function validateNotificationEvent(
  input: unknown,
  routingKey?: string,
): NotificationEvent {
  if (!isRecord(input)) throw new PermanentEventError('INVALID_ENVELOPE');
  let envelope = input;
  if ('pattern' in input) {
    if (typeof input.pattern !== 'string' || !isRecord(input.data))
      throw new PermanentEventError('INVALID_PACKET');
    if (routingKey && routingKey !== input.pattern)
      throw new PermanentEventError('ROUTING_MISMATCH');
    routingKey = input.pattern;
    envelope = input.data;
  }
  const type =
    envelope.eventType === undefined ? routingKey : envelope.eventType;
  if (
    typeof type !== 'string' ||
    !NOTIFICATION_EVENTS.includes(type as NotificationEventType)
  )
    throw new PermanentEventError('UNSUPPORTED_EVENT');
  if (routingKey && routingKey !== type)
    throw new PermanentEventError('ROUTING_MISMATCH');
  const contract = EVENT_CONTRACTS[type as NotificationEventType];
  const source =
    envelope.source === undefined
      ? envelope.sourceService === undefined
        ? envelope.producer
        : envelope.sourceService
      : envelope.source;
  const version =
    envelope.eventVersion === undefined
      ? envelope.version === undefined
        ? 1
        : envelope.version
      : envelope.eventVersion;
  const rawData =
    envelope.data !== undefined ? envelope.data : envelope.payload;

  if (
    version !== 1 ||
    (envelope.version !== undefined && envelope.version !== version) ||
    (envelope.eventVersion !== undefined && envelope.eventVersion !== version)
  )
    throw new PermanentEventError('UNSUPPORTED_VERSION');
  if (
    typeof envelope.eventId !== 'string' ||
    !isUUID(envelope.eventId) ||
    source !== contract.source ||
    (envelope.producer !== undefined && envelope.producer !== source) ||
    (envelope.sourceService !== undefined &&
      envelope.sourceService !== source) ||
    typeof envelope.occurredAt !== 'string' ||
    !isISO8601(envelope.occurredAt, { strict: true, strictSeparator: true }) ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(envelope.occurredAt) ||
    (envelope.correlationId !== undefined &&
      (typeof envelope.correlationId !== 'string' ||
        !/^[\w.:-]{1,128}$/.test(envelope.correlationId))) ||
    !isRecord(rawData)
  )
    throw new PermanentEventError('INVALID_ENVELOPE');

  const resolveField = (
    record: Record<string, unknown>,
    field: string,
  ): unknown => {
    if (record[field] !== undefined) return record[field];
    if (field === 'requestId') return record.serviceRequestId;
    if (field === 'customerId') return record.customerUserId;
    if (field === 'workerId') return record.workerUserId;
    if (field === 'matchingRunId') return record.matchRunId;
    if (field === 'walletOwnerId') return record.userId ?? record.ownerId;
    return undefined;
  };

  const data: Record<string, unknown> = {};
  for (const field of contract.ids) {
    const value = resolveField(rawData, field);
    if (typeof value !== 'string' || !isUUID(value))
      throw new PermanentEventError('INVALID_REQUIRED_ID');
    data[field] = value.toLowerCase();
  }
  const requireId = (field: string) => {
    const value = rawData[field];
    if (typeof value !== 'string' || !isUUID(value)) throw new PermanentEventError('INVALID_INSPECTION_ID');
    data[field] = value.toLowerCase();
  };
  if (type === 'order.inspection.reported' || type === 'order.inspection.reminder') {
    if (!['retain_price', 'additional_cost'].includes(String(rawData.recommendation)) ||
        typeof rawData.decisionDeadlineAt !== 'string' ||
        !isISO8601(rawData.decisionDeadlineAt, { strict: true, strictSeparator: true }) ||
        !/(Z|[+-]\d{2}:\d{2})$/.test(rawData.decisionDeadlineAt)) throw new PermanentEventError('INVALID_INSPECTION_REPORT');
    data.recommendation = rawData.recommendation;
    data.decisionDeadlineAt = rawData.decisionDeadlineAt;
  }
  if (type === 'order.inspection.decided') {
    if (!['accept_original', 'accept_extra_cost', 'reject_repair'].includes(String(rawData.decision))) throw new PermanentEventError('INVALID_INSPECTION_DECISION');
    data.decision = rawData.decision;
  }
  if (type === 'order.inspection.resolution_updated' || (type === 'order.cancelled' && rawData.inspectionDisposition != null)) {
    if (!['valid_inspection_fee', 'no_inspection_fee'].includes(String(rawData.inspectionDisposition))) throw new PermanentEventError('INVALID_INSPECTION_DISPOSITION');
    requireId('decisionId');
    data.inspectionDisposition = rawData.inspectionDisposition;
    if (type === 'order.cancelled' && typeof rawData.inspectionCancellationReason === 'string') data.inspectionCancellationReason = rawData.inspectionCancellationReason;
  }
  if (type === 'order.extra_cost.approved' && (rawData.reportId != null || rawData.decisionId != null)) {
    requireId('reportId');
    requireId('decisionId');
  }
  if (type === 'payment.refunded' && rawData.purpose === 'inspection') {
    requireId('decisionId');
    data.purpose = 'inspection';
  }
  if (type === 'payment.inspection.resolved') {
    if (rawData.status !== 'completed' || !isRecord(rawData.breakdown)) throw new PermanentEventError('INVALID_INSPECTION_FINANCE');
    const breakdown: Record<string, string> = {};
    for (const field of ['paidAmount', 'priorRefundAmount', 'refundAmount', 'inspectionGross', 'platformFee', 'workerEarning']) {
      const amount = rawData.breakdown[field];
      if (typeof amount !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(amount) || BigInt(amount) > 9223372036854775807n) throw new PermanentEventError('INVALID_INSPECTION_FINANCE');
      breakdown[field] = amount;
    }
    if (BigInt(breakdown.paidAmount) !== BigInt(breakdown.priorRefundAmount) + BigInt(breakdown.refundAmount) + BigInt(breakdown.inspectionGross) ||
        breakdown.platformFee !== '0' || breakdown.workerEarning !== breakdown.inspectionGross) throw new PermanentEventError('INVALID_INSPECTION_FINANCE');
    data.status = 'completed';
    data.breakdown = breakdown;
  }
  if (type === 'matching.eligible_workers.ready') {
    let ids = rawData.eligibleWorkerIds;
    if (!ids && Array.isArray(rawData.eligibleWorkers)) {
      ids = rawData.eligibleWorkers.map((w: unknown) =>
        typeof w === 'string'
          ? w
          : isRecord(w)
            ? (w.workerId ?? w.userId ?? w.id)
            : undefined,
      );
    }
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_MATCHING_RECIPIENTS ||
      ids.some((id) => typeof id !== 'string' || !isUUID(id))
    )
      throw new PermanentEventError('INVALID_RECIPIENT_BATCH');
    data.eligibleWorkerIds = [
      ...new Set(ids.map((id: string) => id.toLowerCase())),
    ];
  }
  if (type === 'message.created') {
    if (
      data.senderId === data.recipientId ||
      typeof rawData.sequence !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(rawData.sequence) ||
      BigInt(rawData.sequence) > 9223372036854775807n ||
      typeof rawData.messageType !== 'string' ||
      !['TEXT', 'IMAGE', 'VIDEO'].includes(rawData.messageType) ||
      (rawData.orderId !== null &&
        (typeof rawData.orderId !== 'string' || !isUUID(rawData.orderId)))
    )
      throw new PermanentEventError('INVALID_MESSAGE_METADATA');
    data.orderId =
      rawData.orderId === null
        ? null
        : (rawData.orderId as string).toLowerCase();
    data.sequence = rawData.sequence;
    data.messageType = rawData.messageType;
  }
  if (type === 'order.status.changed') {
    for (const field of ['previousStatus', 'nextStatus']) {
      const status = rawData[field];
      if (
        typeof status !== 'string' ||
        !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(status)
      )
        throw new PermanentEventError('INVALID_TRANSITION');
      data[field] = status;
    }
    if (
      typeof rawData.notificationKind !== 'string' ||
      !['status_update', 'completed', 'cancelled'].includes(
        rawData.notificationKind,
      )
    )
      throw new PermanentEventError('INVALID_TRANSITION_KIND');
    data.notificationKind = rawData.notificationKind;
    if (typeof rawData.resolutionId === 'string' && isUUID(rawData.resolutionId)) data.resolutionId = rawData.resolutionId;
  }
  if (type === 'payment.refunded' && typeof rawData.resolutionId === 'string') {
    if (!isUUID(rawData.resolutionId)) throw new PermanentEventError('INVALID_RESOLUTION_ID');
    data.resolutionId = rawData.resolutionId;
  }
  if (type === 'order.dispute.decision.recorded' || type === 'order.dispute.resolved') {
    if (!['dismiss', 'rework', 'refund'].includes(String(rawData.action))) throw new PermanentEventError('INVALID_DISPUTE_ACTION');
    data.action = rawData.action;
  }
  if (type.startsWith('wallet.')) {
    if (typeof rawData.reason === 'string') data.reason = rawData.reason;
    if (typeof rawData.paymentId === 'string')
      data.paymentId = rawData.paymentId;
    if (typeof rawData.orderId === 'string') data.orderId = rawData.orderId;
    if (typeof rawData.referenceType === 'string')
      data.referenceType = rawData.referenceType;
  }
  if (type === 'matching.completed') {
    const customerId = resolveField(rawData, 'customerId');
    if (typeof customerId === 'string' && isUUID(customerId)) {
      data.customerId = customerId.toLowerCase();
    }
  }
  if (type === 'worker.service_registration.rejected') {
    if (typeof rawData.reason === 'string') data.reason = rawData.reason;
  }
  if (type.startsWith('worker.service_registration.')) {
    if (typeof rawData.decision === 'string') data.decision = rawData.decision;
    if (typeof rawData.workerProfileId === 'string' && isUUID(rawData.workerProfileId)) {
      data.workerProfileId = rawData.workerProfileId.toLowerCase();
    }
  }
  // Whitelist metadata; unknown business fields and secrets never reach storage/logs.
  return {
    eventId: envelope.eventId.toLowerCase(),
    eventType: type,
    eventVersion: 1,
    source: contract.source,
    occurredAt: envelope.occurredAt,
    ...(envelope.correlationId
      ? { correlationId: envelope.correlationId }
      : {}),
    data,
  } as NotificationEvent;
}
