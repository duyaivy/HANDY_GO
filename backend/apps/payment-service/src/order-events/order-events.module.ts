import { Module } from '@nestjs/common';
import { CommissionRulesModule } from '../commission-rules/commission-rules.module.js';
import { OrderEventsConsumer } from './order-events.consumer.js';
import { OrderEventsService } from './order-events.service.js';
import { DisputeRefundService } from './dispute-refund.service.js';
import { InspectionResolutionService } from './inspection-resolution.service.js';
import { PaymentClientsModule } from '../common/clients/payment-clients.module.js';
import { RefundsModule } from '../refunds/refunds.module.js';

@Module({
  imports: [CommissionRulesModule, RefundsModule, PaymentClientsModule],
  controllers: [OrderEventsConsumer],
  providers: [OrderEventsService, DisputeRefundService, InspectionResolutionService],
})
export class OrderEventsModule {}
