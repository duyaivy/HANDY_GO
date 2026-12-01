import { AppException, isWholeVndAmount } from '@app/common';
import { ConfigService } from '@app/config';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../../common/constants/order-errors.js';
import { ORDER_CONSTANTS } from '../../common/constants/order.constants.js';

function finitePrice(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface CatalogServicePricing {
  id?: string;
  name?: string;
  isActive: boolean;
  basePriceMin: number | null;
  basePriceMax: number | null;
}

@Injectable()
export class CatalogPricingClient {
  constructor(private readonly config: ConfigService) {}

  private async fetchPricing(
    serviceId: string,
  ): Promise<Record<string, unknown> | undefined> {
    const origin =
      this.config.get('CATALOG_SERVICE_URL') || 'http://localhost:3003';
    const secret = this.config.internalServiceSecret;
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
      if (response.status === 404) return undefined;
      if (!response.ok) throw new Error('Catalog unavailable');
      return (await response.json())?.data as Record<string, unknown> | undefined;
    } catch {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ORDER_ERROR_CODES.SERVICE_UNAVAILABLE,
        'Catalog pricing could not be verified. Please retry publication.',
      );
    }
  }

  async getServicePricing(
    serviceId: string,
  ): Promise<CatalogServicePricing | null> {
    const pricing = await this.fetchPricing(serviceId);
    if (!pricing) return null;
    return {
      id: typeof pricing.id === 'string' ? pricing.id : undefined,
      name: typeof pricing.name === 'string' ? pricing.name : undefined,
      isActive: pricing.isActive === true,
      basePriceMin: finitePrice(pricing.basePriceMin),
      basePriceMax: finitePrice(pricing.basePriceMax),
    };
  }

  async getMinimumPrice(serviceId: string): Promise<number> {
    const pricing = await this.fetchPricing(serviceId);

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
