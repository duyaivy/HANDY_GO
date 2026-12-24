import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isRecord,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
} from '../events/event-contracts.js';

export interface PushPolicy {
  enabled: boolean;
  mode: 'mandatory' | 'optional' | 'disabled';
}

export interface PushPolicyDecision {
  enabled: boolean;
  mode: 'mandatory' | 'optional' | 'disabled';
  skipReason?: string;
}

const defaultPolicies: Record<string, PushPolicy> = {
  'order.inspection.reported': { enabled: true, mode: 'mandatory' },
  'order.inspection.reminder': { enabled: true, mode: 'mandatory' },
  'order.inspection.decided': { enabled: true, mode: 'mandatory' },
  'order.inspection.resolution_updated': { enabled: true, mode: 'mandatory' },
  'order.extra_cost.approved': { enabled: true, mode: 'mandatory' },
  'payment.inspection.resolved': { enabled: true, mode: 'mandatory' },
  'message.created': { enabled: true, mode: 'optional' },
  'worker.service_registration.approved': { enabled: true, mode: 'mandatory' },
  'worker.service_registration.rejected': { enabled: true, mode: 'mandatory' },
};

export function simulatedPushPolicies(): Record<string, PushPolicy> {
  const map: Record<string, PushPolicy> = {};
  for (const type of NOTIFICATION_EVENTS) {
    map[type] = {
      enabled: true,
      mode:
        type.startsWith('matching.') || type.startsWith('bid.')
          ? 'optional'
          : 'mandatory',
    };
  }
  return map;
}

@Injectable()
export class PushPolicyResolver {
  private readonly policies: Record<string, PushPolicy>;

  constructor(config: ConfigService) {
    const isSimulated =
      config.get<string>('PUSH_SIMULATED_POLICIES') === 'true' ||
      config.get<string>('NOTIFICATION_SIMULATED_POLICIES') === 'true';

    const nodeEnv = config.get<string>('NODE_ENV') ?? 'development';

    if (isSimulated && ['test', 'development'].includes(nodeEnv)) {
      this.policies = simulatedPushPolicies();
      return;
    }

    const raw = config.get<string>('PUSH_EVENT_POLICIES');
    if (!raw) {
      this.policies = { ...defaultPolicies };
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) {
        this.policies = {};
        return;
      }

      const map: Record<string, PushPolicy> = { ...defaultPolicies };
      for (const [key, val] of Object.entries(parsed)) {
        if (
          isRecord(val) &&
          typeof val.mode === 'string' &&
          ['mandatory', 'optional', 'disabled'].includes(val.mode)
        ) {
          map[key] = {
            enabled: val.mode !== 'disabled' && val.enabled !== false,
            mode: val.mode as PushPolicy['mode'],
          };
        }
      }
      this.policies = map;
    } catch {
      this.policies = {};
    }
  }

  resolve(event: NotificationEvent): PushPolicyDecision {
    const policy = this.policies[event.eventType];
    if (!policy || !policy.enabled || policy.mode === 'disabled') {
      return {
        enabled: false,
        mode: 'disabled',
        skipReason: 'PUSH_POLICY_DISABLED',
      };
    }

    return {
      enabled: true,
      mode: policy.mode,
    };
  }
}
