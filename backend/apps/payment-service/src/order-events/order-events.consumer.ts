import { Controller, Optional } from '@nestjs/common';
import { Ctx, EventPattern, Payload, RmqContext } from '@nestjs/microservices';
import { EVENT_PATTERNS } from '@app/common';
import { PaymentInboxService } from '../common/inbound/payment-inbox.service.js';
import { DisputeRefundService } from './dispute-refund.service.js';
import {
  ORDER_CANCELLED,
  ORDER_COMPLETED,
  ORDER_CREATED,
  ORDER_DISPUTED,
  ORDER_DISPUTE_RESOLVED,
  ORDER_EXTRA_COST_APPROVED,
  ORDER_EXTRA_COST_CANCELLED,
  ORDER_WARRANTY_COMPLETED,
  OrderEventsService,
} from './order-events.service.js';

@Controller()
export class OrderEventsConsumer {
  constructor(
    private readonly inbox: PaymentInboxService,
    @Optional() private readonly disputes?: DisputeRefundService,
    @Optional() private readonly orderEvents?: OrderEventsService,
  ) {}

  @EventPattern(EVENT_PATTERNS.ORDER_DISPUTE_DECISION_RECORDED)
  async disputeDecision(@Payload() payload: unknown, @Ctx() context: unknown) {
    await this.inbox.consume(EVENT_PATTERNS.ORDER_DISPUTE_DECISION_RECORDED, payload, context as RmqContext);
    await this.disputes?.executeAfterInbox(payload);
  }

  @EventPattern(ORDER_CREATED)
  created(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_CREATED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_COMPLETED)
  completed(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_COMPLETED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_WARRANTY_COMPLETED)
  warrantyCompleted(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_WARRANTY_COMPLETED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_DISPUTED)
  disputed(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_DISPUTED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_DISPUTE_RESOLVED)
  disputeResolved(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_DISPUTE_RESOLVED, payload, context as RmqContext);
  }

  @EventPattern(EVENT_PATTERNS.ORDER_INSPECTION_RESOLUTION_UPDATED)
  inspectionResolutionUpdated(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(EVENT_PATTERNS.ORDER_INSPECTION_RESOLUTION_UPDATED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_CANCELLED)
  async cancelled(@Payload() payload: unknown, @Ctx() context: unknown) {
    await this.inbox.consume(ORDER_CANCELLED, payload, context as RmqContext);
    await this.orderEvents?.executeCancelRefundAfterInbox(payload);
  }

  @EventPattern(ORDER_EXTRA_COST_APPROVED)
  extraCostApproved(@Payload() payload: unknown, @Ctx() context: unknown) {
    return this.inbox.consume(ORDER_EXTRA_COST_APPROVED, payload, context as RmqContext);
  }

  @EventPattern(ORDER_EXTRA_COST_CANCELLED)
  async extraCostCancelled(@Payload() payload: unknown, @Ctx() context: unknown) {
    await this.inbox.consume(ORDER_EXTRA_COST_CANCELLED, payload, context as RmqContext);
    await this.orderEvents?.executeExtraCostCompensationAfterInbox(payload);
  }
}
