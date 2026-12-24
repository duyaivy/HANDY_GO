import type { useRouter } from 'expo-router';
import type { CategoryResponseDto, ServiceResponseDto } from './types';
import { Alert } from 'react-native';
import { RouteNames } from '@/constants/route-names';
import { discardBookingDraft, useBookingDraftStore } from '@/features/orders/stores/use-booking-draft-store';

export function startCatalogBooking(
  router: ReturnType<typeof useRouter>,
  service: ServiceResponseDto,
  { category, replaceService = false }: { category?: CategoryResponseDto; replaceService?: boolean } = {},
) {
  const categoryName = service.category?.name || category?.name;
  const meta = {
    categoryId: service.categoryId,
    categoryName,
    serviceSuggestionGroups: service.suggestionGroups ?? null,
    categorySuggestionGroups: service.category?.suggestionGroups ?? category?.suggestionGroups ?? null,
  };
  const store = useBookingDraftStore.getState();
  const open = () => router.push(RouteNames.CUSTOMER_BOOKING);
  const select = () => {
    useBookingDraftStore.getState().setService(service.id, service.name, meta);
    router.push({
      pathname: RouteNames.CUSTOMER_BOOKING,
      params: {
        serviceId: service.id,
        serviceName: service.name,
        categoryId: service.categoryId,
        ...(categoryName ? { categoryName } : {}),
      },
    });
  };

  if (store.storageStatus === 'opening' || store.storageStatus === 'error') {
    Alert.alert('Bản nháp booking', 'Chưa thể mở kho bản nháp. Vui lòng thử lại.');
    return;
  }
  if (store.localDraftId && store.serviceId !== service.id && !replaceService) {
    Alert.alert('Bạn đang có bản nháp', 'Bạn muốn tiếp tục bản nháp đang làm hay bắt đầu bản nháp mới?', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Tiếp tục bản nháp', onPress: open },
      {
        text: 'Bắt đầu bản nháp mới',
        style: 'destructive',
        onPress: () => {
          if (useBookingDraftStore.getState().localDraftId === store.localDraftId && discardBookingDraft()) {
            select();
          }
        },
      },
    ]);
    return;
  }
  select();
}
