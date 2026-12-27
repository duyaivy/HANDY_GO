import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';
import { PlaceholderScreen } from '@/components/placeholder-screen';
import { Button } from '@/components/ui/button';
import { RouteNames } from '@/constants/route-names';
import { KNOWN_SERVICES_BY_ID } from '@/constants/services';
import { useCatalog } from '../hooks/use-catalog';
import { startCatalogBooking } from '../start-catalog-booking';

export type ServiceDetailScreenProps = {
  serviceId?: string;
};

export function ServiceDetailScreen({ serviceId: propServiceId }: ServiceDetailScreenProps = {}) {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ id?: string }>();
  const serviceId = propServiceId || searchParams?.id;
  const { data } = useCatalog();
  const service = data?.services.find(item => item.id === serviceId);
  const knownName = serviceId ? KNOWN_SERVICES_BY_ID[serviceId.toLowerCase()] : undefined;

  const handleBooking = () => {
    if (service) {
      startCatalogBooking(router, service, { category: data?.categories.find(category => category.id === service.categoryId) });
      return;
    }

    router.push({
      pathname: RouteNames.CUSTOMER_CATEGORY,
      params: knownName ? { q: knownName } : {},
    });
  };

  return (
    <PlaceholderScreen
      pageName="Chi tiết dịch vụ"
      title="Chi tiết dịch vụ"
      subtitle={serviceId ? `Mã dịch vụ: #${serviceId}` : undefined}
      testID="customer-service-detail-screen"
    >
      <View className="mt-4">
        <Button
          testID="service-book-now-btn"
          label={service ? 'Đặt dịch vụ' : 'Chọn dịch vụ'}
          variant="default"
          className="h-10 rounded-xl bg-[#F5A524] px-6"
          textClassName="text-xs font-bold text-neutral-900"
          onPress={handleBooking}
        />
      </View>
    </PlaceholderScreen>
  );
}
