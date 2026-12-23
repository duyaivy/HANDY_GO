import { Module } from '@nestjs/common';
import { BookingProposalsController } from './booking-proposals.controller.js';
import { BookingProposalsService } from './booking-proposals.service.js';
import { OrdersModule } from '../orders/orders.module.js';
import { CatalogPricingModule } from '../service-requests/services/catalog-pricing.module.js';

@Module({
  imports: [OrdersModule, CatalogPricingModule],
  controllers: [BookingProposalsController],
  providers: [BookingProposalsService],
  exports: [BookingProposalsService],
})
export class BookingProposalsModule {}
