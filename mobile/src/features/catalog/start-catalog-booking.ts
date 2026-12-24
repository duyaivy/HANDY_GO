import type { CategoryResponseDto, ServiceResponseDto } from './types';
import { RouteNames } from '@/constants/route-names';
import { useBookingDraftStore } from '@/features/orders/stores/use-booking-draft-store';

export function startCatalogBooking(service: ServiceResponseDto, category?: CategoryResponseDto) {
  const categoryName = service.category?.name || category?.name;
  useBookingDraftStore.getState().startBookingForService(service.id, service.name, {
    categoryId: service.categoryId,
    categoryName,
    serviceSuggestionGroups: service.suggestionGroups ?? null,
    categorySuggestionGroups: service.category?.suggestionGroups ?? category?.suggestionGroups ?? null,
  });

  return {
    pathname: RouteNames.CUSTOMER_BOOKING,
    params: {
      serviceId: service.id,
      serviceName: service.name,
      categoryId: service.categoryId,
      ...(categoryName ? { categoryName } : {}),
    },
  };
}
