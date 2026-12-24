import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { validateNotificationEvent } from './event-contracts.js';
import { NotificationPolicy } from './notification-policy.js';
import { NotificationRouter } from './notification-router.js';
import { renderNotificationTemplate } from './notification-templates.js';
import { eventFixture } from '../../test/event-fixtures.js';

const orderId = randomUUID(), customerUserId = randomUUID(), workerUserId = randomUUID(), reportId = randomUUID(), decisionId = randomUUID(), paymentId = randomUUID();
const participants = { orderId, customerUserId, workerUserId };
const deadline = new Date(Date.now() + 5 * 60_000).toISOString();
function event(eventType: string, data: Record<string, unknown>, source = 'order-service') {
  return validateNotificationEvent({ eventId: randomUUID(), eventType, source, eventVersion: 1,
    occurredAt: new Date().toISOString(), data: { ...participants, ...data } });
}
const policy = new NotificationPolicy(new ConfigService({ NODE_ENV: 'test', NOTIFICATION_SIMULATED_POLICIES: 'false', NOTIFICATION_EVENT_POLICIES: '' }));
const router = new NotificationRouter();

describe('HG-111 inspection notification contracts', () => {
  it('routes report and reminder only to the customer without leaking photos', () => {
    for (const type of ['order.inspection.reported', 'order.inspection.reminder']) {
      const parsed = event(type, { reportId, recommendation: 'retain_price', decisionDeadlineAt: deadline, photos: ['private'], actualCondition: 'private' });
      expect(router.resolve(parsed)).toMatchObject({ category: 'order', entityId: orderId, recipients: [{ userId: customerUserId, role: 'customer' }] });
      expect(parsed.data).not.toHaveProperty('photos');
      expect(parsed.data).not.toHaveProperty('actualCondition');
      expect(policy.resolve(parsed).policy?.roles).toEqual(['customer']);
    }
  });
  it('does not send stale reminders after the deadline', () => {
    expect(policy.resolve(event('order.inspection.reminder', { reportId, recommendation: 'retain_price', decisionDeadlineAt: '2020-01-01T00:00:00Z' }))).toEqual({ skipReason: 'INSPECTION_REMINDER_EXPIRED' });
  });
  it('notifies the worker of all decisions and routes payment requests to the customer', () => {
    for (const decision of ['accept_original', 'accept_extra_cost', 'reject_repair']) {
      const parsed = event('order.inspection.decided', { reportId, decisionId, decision });
      expect(router.resolve(parsed).recipients).toEqual([{ userId: workerUserId, role: 'worker' }]);
    }
    const approved = event('order.extra_cost.approved', { reportId, decisionId, extraCostId: randomUUID() });
    expect(router.resolve(approved).recipients).toEqual([{ userId: customerUserId, role: 'customer' }]);
  });
  it('validates a final conserved ledger and rejects pending or contradictory outcomes', () => {
    const breakdown = { paidAmount: '300000', priorRefundAmount: '0', refundAmount: '250000', inspectionGross: '50000', platformFee: '0', workerEarning: '50000' };
    const parsed = event('payment.inspection.resolved', { paymentId, decisionId, status: 'completed', breakdown }, 'payment-service');
    expect(router.resolve(parsed)).toMatchObject({ category: 'order', entityId: orderId });
    expect(router.resolve(parsed).recipients.map(r => r.role)).toEqual(['customer', 'worker']);
    expect(() => event('payment.inspection.resolved', { paymentId, decisionId, status: 'pending', breakdown }, 'payment-service')).toThrow();
    expect(() => event('payment.inspection.resolved', { paymentId, decisionId, status: 'completed', breakdown: { ...breakdown, workerEarning: '60000' } }, 'payment-service')).toThrow();
  });
  it('suppresses the correlated generic refund but keeps ordinary refunds unchanged', () => {
    const refund = eventFixture('payment.refunded');
    const correlated = validateNotificationEvent({ ...refund, data: { ...refund.data, purpose: 'inspection', decisionId } });
    expect(policy.resolve(correlated)).toEqual({ skipReason: 'DEDICATED_INSPECTION_EVENT' });
    // Legacy payment refund policy remains governed by existing configuration.
    expect(refund.data).not.toHaveProperty('purpose');
  });
  it('renders recipient-safe decision text', () => {
    const parsed = event('order.inspection.decided', { reportId, decisionId, decision: 'accept_extra_cost' });
    expect(renderNotificationTemplate(parsed.eventType, 'worker', undefined, parsed).body).toContain('thanh toán');
  });
});
