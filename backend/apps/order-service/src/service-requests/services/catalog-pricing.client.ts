import { AppException, isWholeVndAmount } from '@app/common';
import { ConfigService } from '@app/config';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../../common/constants/order-errors.js';
import { ORDER_CONSTANTS } from '../../common/constants/order.constants.js';

@Injectable()
export class CatalogPricingClient {
  constructor(private readonly config: ConfigService) {}

  async getMinimumPrice(serviceId: string): Promise<number> {
    const origin =
      this.config.get('CATALOG_SERVICE_URL') || 'http://localhost:3003';
    const secret = this.config.internalServiceSecret;
    let pricing:
      | { isActive?: unknown; basePriceMin?: unknown; basePriceMax?: unknown }
      | undefined;
    try {
      if (!secret) throw new Error('Missing internal authorization');
      const response = await fetch(
        new URL(
          `/api/v1/internal/services/${encodeURIComponent(serviceId)}/pricing`,
          origin,
        ),
        {
          headers: { [ORDER_CONSTANTS.HEADER_INTERNAL_SECRET]: secret },
          redirect: 'error',
          signal: AbortSignal.timeout(3000),
        },
      );
      if (!response.ok && response.status !== 404)
        throw new Error('Catalog unavailable');
      if (response.ok) pricing = (await response.json()).data;
    } catch {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ORDER_ERROR_CODES.SERVICE_UNAVAILABLE,
        'Catalog pricing could not be verified. Please retry publication.',
      );
    }

    if (
      pricing?.isActive !== true ||
      !isWholeVndAmount(pricing.basePriceMin) ||
      !isWholeVndAmount(pricing.basePriceMax) ||
      pricing.basePriceMin >= pricing.basePriceMax
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ORDER_ERROR_CODES.CATALOG_PRICE_UNAVAILABLE,
        ORDER_ERROR_MESSAGES.CATALOG_PRICE_UNAVAILABLE,
      );
    }
    return pricing.basePriceMin;
  }
}
