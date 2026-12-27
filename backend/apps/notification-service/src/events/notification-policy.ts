import { optionalValue } from '@app/config';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isRecord,
  NOTIFICATION_EVENTS,
  PermanentEventError,
  type NotificationEvent,
  type NotificationEventType,
} from './event-contracts.js';
import type {
  NotificationTemplate,
  RecipientRole,
} from './notification-templates.js';

export interface EventPolicy {
  mode: 'mandatory' | 'optional' | 'disabled';
  roles: RecipientRole[];
  template?: NotificationTemplate;
}
export interface PolicyConfiguration {
  events: Partial<Record<NotificationEventType, EventPolicy>>;
  transitions: Record<string, EventPolicy>;
}

/** Canonical production event policies for bidding, matching, and proposal flows (BE-05) */
export const DEFAULT_PRODUCTION_POLICIES: Partial<
  Record<NotificationEventType, EventPolicy>
> = {
  'message.created': { mode: 'optional', roles: ['recipient'] },
  'bid.submitted': { mode: 'optional', roles: ['customer'] },
  'bid.revised': { mode: 'optional', roles: ['customer'] },
  'matching.eligible_workers.ready': { mode: 'optional', roles: ['worker'] },
  'booking_proposal.created': { mode: 'mandatory', roles: ['worker'] },
  'matching.completed': { mode: 'optional', roles: ['customer'] },
  'order.inspection.reported': { mode: 'mandatory', roles: ['customer'] },
  'order.inspection.reminder': { mode: 'mandatory', roles: ['customer'] },
  'order.inspection.decided': { mode: 'mandatory', roles: ['worker'] },
  'order.inspection.resolution_updated': { mode: 'mandatory', roles: ['customer', 'worker'] },
  'order.extra_cost.approved': { mode: 'mandatory', roles: ['customer'] },
  'payment.inspection.resolved': { mode: 'mandatory', roles: ['customer', 'worker'] },
  'order.dispute.decision.recorded': { mode: 'mandatory', roles: ['customer', 'worker'] },
  'order.dispute.resolved': { mode: 'mandatory', roles: ['customer', 'worker'] },
  'order.warranty.completed': { mode: 'mandatory', roles: ['customer', 'worker'] },
  'worker.service_registration.approved': { mode: 'mandatory', roles: ['worker'] },
  'worker.service_registration.rejected': { mode: 'mandatory', roles: ['worker'] },
};

/** Illustrative choices only. Explicit opt-in and NODE_ENV guard are mandatory. */
export function simulatedPolicies(): PolicyConfiguration {
  const events = Object.fromEntries(
    NOTIFICATION_EVENTS.map((type) => [
      type,
      {
        mode:
          type.startsWith('matching.') || type.startsWith('bid.')
            ? 'optional'
            : 'mandatory',
        roles: ['customer', 'worker', 'payer', 'recipient', 'owner'],
      },
    ]),
  ) as PolicyConfiguration['events'];
  events['order.completed'] = { mode: 'mandatory', roles: ['customer'] };
  return { events, transitions: {} };
}

function parsePolicy(value: unknown, transition = false): EventPolicy {
  if (
    !isRecord(value) ||
    typeof value.mode !== 'string' ||
    !['mandatory', 'optional', 'disabled'].includes(value.mode) ||
    !Array.isArray(value.roles) ||
    value.roles.length === 0 ||
    value.roles.some(
      (role) =>
        typeof role !== 'string' ||
        !['customer', 'worker', 'payer', 'recipient', 'owner'].includes(role),
    )
  )
    throw new Error('INVALID_NOTIFICATION_POLICY');
  if (transition && value.mode !== 'disabled') {
    const template = value.template;
    if (
      !isRecord(template) ||
      typeof template.title !== 'string' ||
      !template.title.trim() ||
      template.title.length > 300 ||
      typeof template.body !== 'string' ||
      !template.body.trim() ||
      template.body.length > 2000 ||
      /[{}]/.test(template.title) ||
      /[{}]/.test(template.body.replaceAll('{{audience}}', ''))
    )
      throw new Error('INVALID_NOTIFICATION_TRANSITION_TEMPLATE');
  } else if (value.template !== undefined) {
    throw new Error('UNEXPECTED_NOTIFICATION_TEMPLATE');
  }
  return value as unknown as EventPolicy;
}

@Injectable()
export class NotificationPolicy {
  private readonly policies: PolicyConfiguration;

  constructor(config: ConfigService) {
    if (config.get<string>('NOTIFICATION_SIMULATED_POLICIES') === 'true') {
      if (
        !['test', 'development'].includes(config.get<string>('NODE_ENV') ?? '')
      )
        throw new Error('SIMULATED_POLICIES_REQUIRE_TEST_OR_DEVELOPMENT');
      this.policies = simulatedPolicies();
      return;
    }
    const raw = optionalValue(
      config.get<string>('NOTIFICATION_EVENT_POLICIES'),
    );
    if (!raw) {
      this.policies = {
        events: { ...DEFAULT_PRODUCTION_POLICIES },
        transitions: {},
      };
      return;
    }
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new Error('INVALID_NOTIFICATION_POLICY_JSON');
    }
    if (
      !isRecord(input) ||
      !isRecord(input.events) ||
      !isRecord(input.transitions)
    )
      throw new Error('INVALID_NOTIFICATION_POLICY_CONFIG');
    const events: PolicyConfiguration['events'] = {
      ...DEFAULT_PRODUCTION_POLICIES,
    };
    for (const [key, value] of Object.entries(input.events)) {
      if (!NOTIFICATION_EVENTS.includes(key as NotificationEventType))
        throw new Error('UNKNOWN_NOTIFICATION_POLICY_EVENT');
      events[key as NotificationEventType] = parsePolicy(value);
    }
    const transitions: Record<string, EventPolicy> = {};
    for (const [key, value] of Object.entries(input.transitions)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}->[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key))
        throw new Error('INVALID_NOTIFICATION_POLICY_TRANSITION');
      transitions[key] = parsePolicy(value, true);
    }
    this.policies = { events, transitions };
  }

  resolve(event: NotificationEvent): {
    policy?: EventPolicy;
    skipReason?: string;
  } {
    if (event.eventType === 'order.inspection.reminder' && Date.parse(event.data.decisionDeadlineAt) <= Date.now()) {
      return { skipReason: 'INSPECTION_REMINDER_EXPIRED' };
    }
    if (event.eventType === 'order.extra_cost.approved' && !event.data.reportId) {
      return { skipReason: 'LEGACY_EXTRA_COST' };
    }
    if (event.eventType === 'payment.refunded' && event.data.purpose === 'inspection') {
      return { skipReason: 'DEDICATED_INSPECTION_EVENT' };
    }
    if (event.eventType === 'order.cancelled' && event.data.inspectionDisposition && !this.policies.events[event.eventType]) {
      return { policy: { mode: 'mandatory', roles: ['customer', 'worker'] } };
    }
    if (event.eventType === 'order.status.changed') {
      if ('resolutionId' in event.data) return { skipReason: 'DEDICATED_DISPUTE_EVENT' };
      if (event.data.notificationKind !== 'status_update')
        return { skipReason: 'DEDICATED_LIFECYCLE_EVENT' };
      const policy =
        this.policies.transitions[
          `${event.data.previousStatus}->${event.data.nextStatus}`
        ];
      return policy ? { policy } : { skipReason: 'TRANSITION_POLICY_PENDING' };
    }
    if (event.eventType === 'order.dispute.decision.recorded' && event.data.action !== 'refund') {
      return { skipReason: 'DEDICATED_DISPUTE_EVENT' };
    }
    if (event.eventType === 'payment.refunded' && event.data.resolutionId) {
      return { skipReason: 'DEDICATED_DISPUTE_EVENT' };
    }
    const policy = this.policies.events[event.eventType];
    // Preserve unapproved events for review/replay instead of applying guessed rules.
    if (!policy) throw new PermanentEventError('BUSINESS_POLICY_PENDING');
    return { policy };
  }
}
