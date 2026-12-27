import { Module } from '@nestjs/common';
import { CloudinaryModule } from '@app/cloudinary';
import { OrdersController } from './orders.controller.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { InspectionDeadlineSchedulerService } from './workers/inspection-deadline-scheduler.service.js';
import { OrdersService } from './orders.service.js';
import { TrustedGatewayGuard } from '../common/guards/trusted-gateway.guard.js';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { PaymentRefundClient } from './payment-refund.client.js';
import { ProposalSourceVerifierService } from '../booking-proposals/services/proposal-source-verifier.service.js';
import { CatalogPricingModule } from '../service-requests/services/catalog-pricing.module.js';

@Module({
  imports: [CatalogPricingModule, CloudinaryModule],
  controllers: [OrdersController, AdminOrdersController],
  providers: [OrdersService, InspectionDeadlineSchedulerService, PaymentRefundClient, ProposalSourceVerifierService, TrustedGatewayGuard, AdminGuard],
  exports: [OrdersService, ProposalSourceVerifierService],
})
export class OrdersModule {}
