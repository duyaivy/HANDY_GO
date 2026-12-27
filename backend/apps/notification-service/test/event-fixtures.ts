import { randomUUID } from 'node:crypto';
import {
  EVENT_CONTRACTS,
  NOTIFICATION_EVENTS,
  validateNotificationEvent,
  type NotificationEvent,
  type NotificationEventType,
} from '../src/events/event-contracts.js';

/** Simulated contracts, not production publishers. All stored IDs are UUIDs. */
export function eventFixture(type: NotificationEventType): NotificationEvent {
  const contract = EVENT_CONTRACTS[type];
  const data: Record<string, unknown> = Object.fromEntries(
    contract.ids.map((id) => [id, randomUUID()]),
  );
  if (type === 'order.inspection.reported' || type === 'order.inspection.reminder') Object.assign(data, {
    recommendation: 'retain_price', decisionDeadlineAt: new Date(Date.now() + 300_000).toISOString(),
  });
  if (type === 'order.inspection.decided') data.decision = 'accept_original';
  if (type === 'order.inspection.resolution_updated') data.inspectionDisposition = 'valid_inspection_fee';
  if (type === 'order.extra_cost.approved') Object.assign(data, { reportId: randomUUID(), decisionId: randomUUID() });
  if (type === 'payment.inspection.resolved') Object.assign(data, { status: 'completed', breakdown: {
    paidAmount: '300000', priorRefundAmount: '0', refundAmount: '250000', inspectionGross: '50000', platformFee: '0', workerEarning: '50000',
  } });
  if (type === 'message.created')
    Object.assign(data, { orderId: null, sequence: '1', messageType: 'TEXT' });
  if (type === 'matching.eligible_workers.ready')
    data.eligibleWorkerIds = [randomUUID(), randomUUID()];
  if (type === 'matching.completed') data.customerId = randomUUID();
  if (type === 'order.status.changed')
    Object.assign(data, {
      previousStatus: 'TEST_BEFORE',
      nextStatus: 'TEST_AFTER',
      notificationKind: 'status_update',
    });
  if (type === 'order.dispute.decision.recorded' || type === 'order.dispute.resolved') data.action = 'refund';
  return validateNotificationEvent({
    eventId: randomUUID(),
    eventType: type,
    eventVersion: 1,
    source: contract.source,
    occurredAt: new Date().toISOString(),
    correlationId: `simulation-${randomUUID()}`,
    data,
  });
}

export function allEventFixtures(): NotificationEvent[] {
  return NOTIFICATION_EVENTS.map(eventFixture);
}
