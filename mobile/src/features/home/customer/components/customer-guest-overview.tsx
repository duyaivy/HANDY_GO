import { useRouter } from 'expo-router';
import * as React from 'react';
import { Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { Button, Text } from '@/components/ui';
import { ClockIcon, ShieldCheckIcon } from '@/components/ui/icons';
import { RouteNames } from '@/constants/route-names';
import { CatalogStatus } from '@/features/catalog/components/catalog-status';
import { useCatalog } from '@/features/catalog/hooks/use-catalog';
import { startCatalogBooking } from '@/features/catalog/start-catalog-booking';
import { ContinueBooking } from '@/features/orders/customer/components/continue-booking';
import { useConnectivity } from '@/lib/network/connectivity';
import { useAuthStore } from '@/stores/use-auth-store';

import { PopularServicesSection } from './popular-services-section';

export function CustomerGuestOverview({ publicOnly = false }: { publicOnly?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = React.useState('');
  const catalog = useCatalog();
  const services = React.useMemo(() => catalog.data?.services.slice(0, 8) ?? [], [catalog.data?.services]);
  const isAuthenticated = useAuthStore.use.isAuthenticated();
  const hydrationError = useAuthStore.use.hydrationError();
  const offlineCustomerId = useAuthStore.use.offlineCustomerId?.();
  const hydrate = useAuthStore.use.hydrate();
  const isOffline = useConnectivity(state => state.connected === false);
  const categoryRoute = publicOnly && !offlineCustomerId ? RouteNames.PUBLIC_CATALOG : RouteNames.CUSTOMER_CATEGORY;

  const openCategory = () => router.push(categoryRoute);
  const handleContinue = () => {
    if (isAuthenticated) {
      router.replace(RouteNames.ROOT);
      return;
    }
    router.push(RouteNames.AUTH_LOGIN);
  };

  const handleSwitchToWorker = () => {
    useAuthStore.getState().setGuestRole('Worker');
    router.replace(RouteNames.WORKER_HOME as any);
  };

  const handleSearch = () => {
    const trimmed = searchQuery.trim();
    if (trimmed) {
      router.push({
        pathname: categoryRoute,
        params: { q: trimmed },
      });
    }
    else {
      openCategory();
    }
  };

  return (
    <View
      testID="customer-guest-overview-screen"
      className="flex-1 bg-neutral-50 dark:bg-neutral-950"
      style={{ paddingTop: insets.top }}
    >
      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{ paddingBottom: 16 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={catalog.isRefreshing} onRefresh={catalog.refresh} />}
      >
        {/* ── HEADER ── */}
        <View className="flex-row items-center justify-between pt-3 pb-2">
          <Text className="text-3xl font-black text-neutral-900 dark:text-white">
            Tổng quan
          </Text>

          {!publicOnly && !offlineCustomerId && (
            <Pressable
              testID="customer-guest-role-switch-chip"
              onPress={handleSwitchToWorker}
              accessibilityRole="button"
              accessibilityLabel="Đổi sang App Thợ"
              className="flex-row items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 shadow-2xs active:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40"
            >
              <View className="mr-1.5 size-2 rounded-full bg-[#F5A524]" />
              <Text className="text-xs font-bold text-amber-800 dark:text-amber-300">
                App Thợ ⇄
              </Text>
            </Pressable>
          )}
        </View>

        {/* ── SEARCH BAR ── */}
        <View className="mt-2 flex-row items-center rounded-2xl border border-neutral-200 bg-white px-3.5 py-1.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
          <TextInput
            testID="customer-guest-search-input"
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearch}
            placeholder="Tìm thợ sửa máy lạnh, điện nước, đồ gia dụng..."
            placeholderTextColor="#9CA3AF"
            className="flex-1 text-sm text-neutral-900 dark:text-white"
          />
          <Pressable
            onPress={handleSearch}
            className="size-9 items-center justify-center rounded-xl bg-[#F5A524] shadow-xs active:bg-primary-600"
          >
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx="11" cy="11" r="8" />
              <Path d="m21 21-4.3-4.3" />
            </Svg>
          </Pressable>
        </View>

        {offlineCustomerId && (
          <>
            <ContinueBooking />
            <Button label="Xem đơn đã lưu" onPress={() => router.push(RouteNames.CUSTOMER_ORDERS as any)} />
            <Button label="Xem trò chuyện đã lưu" onPress={() => router.push(RouteNames.CUSTOMER_CHAT)} />
          </>
        )}
        {!publicOnly && !offlineCustomerId && (
          <View className="mt-4 flex-row items-center justify-between rounded-3xl border border-neutral-200 bg-white p-4.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
            <View className="flex-1 pr-3">
              <Text className="text-base font-bold text-neutral-900 dark:text-white">
                Bạn chưa có tài khoản HandyGo?
              </Text>
              <Text className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Đăng ký ngay để tìm kiếm thợ uy tín và nhận ưu đãi đặt dịch vụ.
              </Text>
              <Pressable
                testID="customer-guest-start-btn"
                onPress={() => router.push(RouteNames.AUTH_LOGIN as any)}
                className="mt-3.5 flex-row items-center self-start rounded-full bg-[#F5A524] px-4 py-2 shadow-xs active:bg-amber-600"
              >
                <Text className="mr-1 text-xs font-bold text-neutral-900">Bắt đầu</Text>
                <Text className="text-xs font-bold text-neutral-900">→</Text>
              </Pressable>
            </View>

            {/* Right Avatar/Illustration */}
            <View className="size-20 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/40">
              <Svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <Circle cx="9" cy="7" r="4" />
                <Path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <Path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </Svg>
            </View>
          </View>

        )}

        <View className="mt-6">
          {(publicOnly || offlineCustomerId) && hydrationError && (
            <View className="mb-3 gap-2">
              <Text className="text-sm text-neutral-600 dark:text-neutral-300">
                {offlineCustomerId
                  ? 'Bạn có thể tiếp tục lưu bản nháp. Hãy xác minh lại phiên trước khi gửi.'
                  : 'Chưa thể xác minh phiên đăng nhập. Bạn vẫn có thể xem danh mục.'}
              </Text>
              {!isOffline && <Button label="Xác minh lại phiên" size="sm" variant="outline" onPress={() => hydrate()} />}
            </View>
          )}
          {catalog.data && (
            <CatalogStatus isRefreshing={catalog.isRefreshing} isUsingSavedData={catalog.isUsingSavedData} onRetry={catalog.refresh} />
          )}
          <PopularServicesSection
            services={services}
            isLoading={catalog.isLoading}
            isError={catalog.isUnavailable}
            onSelectService={(_, service) => offlineCustomerId
              ? startCatalogBooking(router, service)
              : router.push({ pathname: categoryRoute, params: { q: service.name } })}
            onViewAll={openCategory}
            onRetry={catalog.refresh}
          />
        </View>

        {!publicOnly && (
          <View className="mt-6 overflow-hidden rounded-3xl border border-amber-200 bg-linear-to-r from-amber-500 to-orange-600 p-5 shadow-sm dark:border-amber-900">
            <View className="flex-row items-center justify-between">
              <View className="rounded-full bg-white/20 px-2.5 py-0.5">
                <Text className="text-[10px] font-extrabold tracking-wider text-white">
                  HANDYGO DỊCH VỤ
                </Text>
              </View>
              <Text className="text-[10px] font-semibold text-white/90">
                Cam kết chất lượng
              </Text>
            </View>

            <Text className="mt-2 text-xl font-black text-white">
              100.000+ Thợ trên toàn quốc
            </Text>
            <Text className="mt-1 text-xs text-amber-100">
              Có mặt sau 10 - 15 phút • Tặng kèm bảo hành 30 ngày cho mọi đơn đặt.
            </Text>

            <View className="mt-3.5 flex-row space-x-3">
              <View className="flex-row items-center">
                <ShieldCheckIcon size={14} color="#FDE68A" />
                <Text className="ml-1 text-[10px] font-bold text-white">Thợ đã xác thực</Text>
              </View>
              <View className="flex-row items-center">
                <ClockIcon size={14} color="#FDE68A" />
                <Text className="ml-1 text-[10px] font-bold text-white">Báo giá minh bạch</Text>
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      {!offlineCustomerId && (!publicOnly || !isOffline) && (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          className="border-t border-neutral-100 bg-white/95 px-4 pt-3 shadow-lg dark:border-neutral-800 dark:bg-neutral-900/95"
        >
          <Pressable
            testID="customer-guest-cta-bottom"
            onPress={handleContinue}
            accessibilityRole="button"
            accessibilityLabel={isAuthenticated ? 'Về trang chủ' : 'Bắt đầu ngay'}
            className="h-12 w-full flex-row items-center justify-center rounded-full bg-[#F5A524] shadow-md shadow-amber-500/20 active:bg-amber-600"
          >
            <Text className="text-base font-bold text-neutral-900">
              {isAuthenticated ? 'Về trang chủ' : 'Bắt đầu ngay'}
            </Text>
            <Text className="ml-2 text-base font-bold text-neutral-900">
              →
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
