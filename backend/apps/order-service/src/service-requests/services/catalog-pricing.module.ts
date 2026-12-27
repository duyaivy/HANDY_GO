import { Module } from '@nestjs/common';
import { CatalogPricingClient } from './catalog-pricing.client.js';

@Module({
  providers: [CatalogPricingClient],
  exports: [CatalogPricingClient],
})
export class CatalogPricingModule {}
