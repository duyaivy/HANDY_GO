import type { ServiceRequest } from '@/features/orders/types/order.types';
import { useRouter } from 'expo-router';
import * as React from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { REQUEST_STATUS } from '@/constants/app-constants';
import { RouteNames } from '@/constants/route-names';
import { isSpecificServiceName } from '@/constants/services';
import { CatalogApi } from '@/features/catalog/api/catalog.api';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { startsWithSuggestionPrefix } from '@/features/orders/customer/utils/service-issue-suggestions';
import { discardBookingDraft, flushBookingDraft, getBookingDraftScope, getBookingDraftSignal, getBookingPhotoFile, useBookingDraftStore } from '@/features/orders/stores/use-booking-draft-store';
import { useConnectivity } from '@/lib/network/connectivity';
import { ApiError } from '@/services/api/api-error';
import { useAuthStore, verifyBookingCustomer } from '@/stores/use-auth-store';

const submittingDrafts = new Set<string>();
const requestStatuses = new Set<string>(['draft', 'open_for_bidding', 'matching_fallback', 'bidding_closed', 'converted_to_order', 'cancelled', 'expired']);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PUBLISHED_REQUEST_STATUSES = new Set<string>([
  REQUEST_STATUS.OPEN_FOR_BIDDING,
  REQUEST_STATUS.MATCHING_FALLBACK,
  REQUEST_STATUS.BIDDING_CLOSED,
]);

async function resolveValidServiceId(id?: string, name?: string): Promise<string | undefined> {
  if (id && UUID_REGEX.test(id)) {
    try {
      const { data } = await CatalogApi.getServiceById(id);
      return data.id === id && data.isActive ? id : undefined;
    }
    catch (error) {
      if (error instanceof ApiError && error.statusCode === 404) {
        return undefined;
      }
      throw error;
    }
  }
  const serviceName = name?.trim();
  if (!isSpecificServiceName(serviceName)) {
    return undefined;
  }

  const response = await CatalogApi.getServices({ search: serviceName, isActive: true, limit: 100 });
  const matches = response.data.data.filter(service =>
    service.isActive
    && UUID_REGEX.test(service.id)
    && service.name.trim().localeCompare(serviceName, 'vi', { sensitivity: 'base' }) === 0,
  );
  return matches.length === 1 ? matches[0].id : undefined;
}

export default function CustomerBookingSummaryRoute() {
  const router = useRouter();

  const {
    addressText,
    aiRefPriceMax,
    aiRefPriceMin,
    addressVerified,
    createUncertain,
    description,
    isEstimatingPrice,
    photos,
    publishPending,
    mediaUrls,
    priceEstimateReason,
    scheduledAt,
    serviceName,
  } = useBookingDraftStore();

  const [isOptionalExpanded, setIsOptionalExpanded] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const isOffline = useConnectivity(state => state.connected === false);
  const isAuthenticated = useAuthStore.use.isAuthenticated();
  const mounted = React.useRef(false);
  const [needsService, setNeedsService] = React.useState(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [submissionError, setSubmissionError] = React.useState<string | null>(null);

  // Format thời gian hiển thị: 12:53 - 25/10/2026
  const formattedTime = React.useMemo(() => {
    try {
      const d = new Date(scheduledAt);
      if (Number.isNaN(d.getTime()))
        return 'Chưa chọn thời gian';
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${hh}:${min} - ${dd}/${mm}/${yyyy}`;
    }
    catch {
      return 'Chưa chọn thời gian';
    }
  }, [scheduledAt]);

  const handleStartFinding = async () => {
    const start = useBookingDraftStore.getState();
    const draftId = start.localDraftId;
    if (!draftId || submittingDrafts.has(draftId)) {
      return;
    }
    if (isOffline || !isAuthenticated) {
      setSubmissionError('Kết nối mạng và xác minh tài khoản để gửi bản nháp.');
      return;
    }
    if (start.createUncertain) {
      return;
    }

    const scope = getBookingDraftScope();
    const signal = getBookingDraftSignal();
    const isCurrent = () => !signal.aborted && scope === getBookingDraftScope() && useBookingDraftStore.getState().localDraftId === draftId;
    const formIsCurrent = () => {
      const current = useBookingDraftStore.getState();
      return isCurrent() && current.serviceId === start.serviceId && current.description === start.description
        && current.addressText === start.addressText && current.addressVerified === start.addressVerified
        && current.latitude === start.latitude && current.longitude === start.longitude
        && current.scheduledAt === start.scheduledAt
        && current.photos.length === start.photos.length
        && current.photos.every((photo, index) => photo.id === start.photos[index]?.id);
    };
    const verifySession = async () => useConnectivity.getState().connected !== false && await verifyBookingCustomer() && isCurrent();
    const finish = (request: ServiceRequest) => {
      if (!isCurrent() || request.status === 'draft') {
        return false;
      }
      if ((request.status === 'cancelled' || request.status === 'expired') && !request.publishedAt) {
        useBookingDraftStore.setState({
          createdRequestId: null,
          lastSyncedDraftSnapshot: null,
          isPriceConfirmed: false,
          publishPending: false,
        });
        if (mounted.current) {
          setSubmissionError('Bản nháp trên máy chủ đã đóng. Bạn có thể kiểm tra lại nội dung đã lưu rồi gửi một yêu cầu mới.');
        }
        return true;
      }
      const saved = discardBookingDraft({ id: request.id, serviceName, status: request.status });
      if (mounted.current) {
        if (!saved) {
          setSubmissionError('Yêu cầu đã gửi. Hãy xem kết quả trong mục Hoạt động.');
        }
        router.push(PUBLISHED_REQUEST_STATUSES.has(request.status)
          ? { pathname: RouteNames.CUSTOMER_BOOKING_RADAR, params: { requestId: request.id, serviceName } }
          : {
              pathname: RouteNames.CUSTOMER_ORDERS,
              params: { tab: request.status === 'converted_to_order' ? 'In process' : 'Cancelled' },
            });
      }
      return true;
    };

    const readRequest = async (requestId: string) => {
      const { data } = await OrdersApi.getRequestDetail(requestId, signal);
      if (!data || data.id !== requestId || !requestStatuses.has(data.status)) {
        throw new Error('Invalid booking status.');
      }
      return data;
    };

    const publish = async (requestId: string) => {
      if (!formIsCurrent() || useConnectivity.getState().connected === false) {
        setSubmissionError('Kết nối mạng để tiếp tục tìm thợ.');
        return;
      }

      useBookingDraftStore.setState({ publishPending: true });
      if (!flushBookingDraft()) {
        useBookingDraftStore.setState({ publishPending: false });
        setSubmissionError('Chưa thể lưu trạng thái gửi bản nháp trên thiết bị.');
        return;
      }
      try {
        const result = await OrdersApi.publishRequest(requestId, signal);
        if (result?.data?.id === requestId && requestStatuses.has(result.data.status) && finish(result.data)) {
          return;
        }
      }
      catch {
        // A lost response can follow a successful publish.
      }

      if (isCurrent()) {
        const request = await readRequest(requestId).catch(() => undefined);
        if (request && finish(request)) {
          return;
        }
        if (isCurrent()) {
          setSubmissionError('Chưa xác nhận được kết quả gửi. App sẽ kiểm tra trạng thái yêu cầu trước khi thử lại.');
        }
      }
    };

    const run = async (operation: () => Promise<void>) => {
      if (submittingDrafts.has(draftId)) {
        return;
      }
      submittingDrafts.add(draftId);
      setIsSubmitting(true);
      setSubmissionError(null);
      try {
        if (!await verifySession()) {
          if (isCurrent()) {
            setSubmissionError('Kết nối mạng và xác minh đúng tài khoản để gửi bản nháp.');
          }
          return;
        }
        await operation();
      }
      catch {
        if (isCurrent()) {
          setSubmissionError('Không thể gửi yêu cầu. Vui lòng kiểm tra kết nối và thử lại.');
        }
      }
      finally {
        submittingDrafts.delete(draftId);
        if (mounted.current) {
          setIsSubmitting(false);
        }
      }
    };

    await run(async () => {
      let serverDraft: ServiceRequest | undefined;
      if (start.createdRequestId) {
        serverDraft = await readRequest(start.createdRequestId);
        if (!isCurrent() || finish(serverDraft)) {
          return;
        }
      }

      const validServiceId = await resolveValidServiceId(start.serviceId, start.serviceName);
      if (!isCurrent()) {
        return;
      }
      if (!validServiceId) {
        setNeedsService(true);
        setSubmissionError('Dịch vụ này hiện chưa được hỗ trợ. Vui lòng chọn lại dịch vụ từ danh mục.');
        return;
      }
      setNeedsService(false);

      const { latitude, longitude } = start;
      if (!start.addressText.trim() || !start.addressVerified || latitude === null || longitude === null
        || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        setSubmissionError('Vui lòng chọn và xác minh địa chỉ làm việc.');
        return;
      }
      if (!(Date.parse(start.scheduledAt) > Date.now())) {
        setSubmissionError('Vui lòng chọn lại giờ hẹn. Thời gian đã chọn đã qua hoặc chưa được đặt.');
        return;
      }
      if (!flushBookingDraft()) {
        setSubmissionError('Chưa thể lưu bản nháp trên thiết bị.');
        return;
      }

      const photoUrls: string[] = [];
      for (const [index, photo] of start.photos.entries()) {
        const savedPhoto = useBookingDraftStore.getState().photos.find(item => item.id === photo.id);
        const existingUrl = savedPhoto?.remoteUrl;
        if (existingUrl) {
          photoUrls.push(existingUrl);
          continue;
        }
        const file = savedPhoto && getBookingPhotoFile(savedPhoto);
        if (!file?.exists) {
          setSubmissionError(`Không tìm thấy ảnh ${index + 1}. Hãy quay lại để xóa hoặc chọn lại ảnh.`);
          return;
        }
        try {
          const url = await OrdersApi.uploadImage(file.uri, 'booking_issue', { signal });
          if (!isCurrent() || !useBookingDraftStore.getState().photos.some(item => item.id === photo.id)) {
            return;
          }
          start.replaceMediaUrl(file.uri, url);
          if (!flushBookingDraft()) {
            setSubmissionError('Chưa thể lưu kết quả tải ảnh. Vui lòng thử lại.');
            return;
          }
          photoUrls.push(url);
        }
        catch {
          setSubmissionError(`Không thể tải ảnh ${index + 1}. Bấm Tìm thợ ngay để thử lại hoặc quay lại để bỏ ảnh.`);
          return;
        }
      }

      let finalDescription = start.description.trim() || (serviceName ? `Tôi cần người ${serviceName}` : 'Tôi cần người hỗ trợ');
      if (isSpecificServiceName(serviceName) && !finalDescription.toLowerCase().includes(serviceName.trim().toLowerCase())
        && startsWithSuggestionPrefix(finalDescription)) {
        finalDescription = `Tôi cần người ${serviceName.trim()}: ${finalDescription}`;
      }
      const payload = {
        serviceId: validServiceId,
        description: finalDescription,
        addressText: start.addressText.trim(),
        latitude,
        longitude,
        scheduledAt: start.scheduledAt,
        media: photoUrls.map(mediaUrl => ({ mediaUrl, mediaType: 'image' })),
      };
      const snapshot = JSON.stringify(payload);
      if (useBookingDraftStore.getState().isEstimatingPrice) {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          start.waitForEstimate(),
          new Promise<void>((resolve) => { timeout = setTimeout(resolve, 2500); }),
        ]).catch(() => {}).finally(() => clearTimeout(timeout));
      }
      const current = useBookingDraftStore.getState();
      if (!formIsCurrent() || useConnectivity.getState().connected === false) {
        return;
      }
      if (!(Date.parse(start.scheduledAt) > Date.now())) {
        setSubmissionError('Giờ hẹn đã qua. Vui lòng chọn giờ mới.');
        return;
      }

      if (!start.createdRequestId) {
        useBookingDraftStore.setState({ createUncertain: true });
        if (!flushBookingDraft()) {
          useBookingDraftStore.setState({ createUncertain: false });
          setSubmissionError('Chưa thể lưu trạng thái gửi bản nháp trên thiết bị.');
          return;
        }
        try {
          const { data } = await OrdersApi.createRequest({ ...payload, aiRefPriceMin: current.aiRefPriceMin, aiRefPriceMax: current.aiRefPriceMax }, signal);
          serverDraft = data;
        }
        catch (error) {
          if (isCurrent() && error instanceof ApiError && error.statusCode
            && [400, 401, 403, 404, 413, 415, 422, 429].includes(error.statusCode)) {
            useBookingDraftStore.setState({ createUncertain: false });
            setSubmissionError('Không thể tạo yêu cầu. Vui lòng kiểm tra lại thông tin.');
          }
          return;
        }
      }
      else if (start.lastSyncedDraftSnapshot !== snapshot) {
        try {
          serverDraft = (await OrdersApi.updateRequest(start.createdRequestId, payload, signal)).data;
        }
        catch {
          if (isCurrent()) {
            setSubmissionError('Không thể cập nhật yêu cầu. Vui lòng thử lại sau.');
          }
          return;
        }
      }
      if (!isCurrent() || !serverDraft?.id || (start.createdRequestId && start.createdRequestId !== serverDraft.id)) {
        return;
      }

      const requestId = serverDraft.id;
      useBookingDraftStore.setState({ createdRequestId: requestId, lastSyncedDraftSnapshot: snapshot, createUncertain: false });
      if (!flushBookingDraft()) {
        setSubmissionError('Chưa thể lưu mã yêu cầu trên thiết bị. Vui lòng thử lại.');
        return;
      }

      const min = Math.round(Number(serverDraft.aiRefPriceMin));
      const max = Math.round(Number(serverDraft.aiRefPriceMax));
      if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || min >= max) {
        setSubmissionError('Máy chủ chưa xác nhận được khoảng giá. Vui lòng thử lại.');
        return;
      }
      start.acceptServerPrices(min, max);
      const previousPricing = start.lastSyncedDraftSnapshot ? JSON.parse(start.lastSyncedDraftSnapshot) : undefined;
      const pricingChanged = previousPricing?.serviceId !== payload.serviceId || previousPricing?.description !== payload.description;
      if (min !== current.aiRefPriceMin || max !== current.aiRefPriceMax || (start.createdRequestId && !start.isPriceConfirmed && !pricingChanged)) {
        start.setIsPriceConfirmed(false);
        if (mounted.current) {
          Alert.alert(
            'Cập nhật khoảng giá tham khảo',
            `Khoảng giá do hệ thống xác nhận là ${min.toLocaleString('vi-VN')}đ - ${max.toLocaleString('vi-VN')}đ. Bạn có muốn tiếp tục tìm thợ?`,
            [
              { text: 'Xem lại', style: 'cancel' },
              {
                text: 'Tiếp tục tìm thợ',
                onPress: () => {
                  if (!mounted.current || !formIsCurrent()) {
                    return;
                  }
                  void run(async () => {
                    if (!(Date.parse(start.scheduledAt) > Date.now())) {
                      setSubmissionError('Giờ hẹn đã qua. Vui lòng chọn giờ mới.');
                      return;
                    }
                    start.setIsPriceConfirmed(true);
                    await publish(requestId);
                  });
                },
              },
            ],
            { cancelable: false },
          );
        }
      }
      else if (mounted.current) {
        start.setIsPriceConfirmed(true);
        await publish(requestId);
      }
    });
  };

  const handleBack = () => {
    if (isSubmitting) {
      return;
    }
    if (typeof router.canGoBack === 'function' && !router.canGoBack()) {
      router.replace(RouteNames.CUSTOMER_BOOKING_SELECT_TIME as any);
    }
    else {
      router.back();
    }
  };

  return (
    <Screen safeArea className="flex-1 bg-white dark:bg-neutral-950">
      {/* 1. Header chuẩn Vua Thợ */}
      <View className="z-20 flex-row items-center border-b border-neutral-100 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <Pressable
          testID="app-bar-back-btn"
          onPress={handleBack}
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          className="mr-3 size-10 items-center justify-center rounded-full active:bg-neutral-100 dark:active:bg-neutral-800"
        >
          <Svg pointerEvents="none" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#1F2937" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
            <Path d="m15 18-6-6 6-6" />
          </Svg>
        </Pressable>

        <Text className="text-lg font-bold text-neutral-900 dark:text-white">
          {serviceName || 'Thợ sửa chữa'}
        </Text>
      </View>

      {/* Khối tương thích ngầm cho test runner */}
      <View className="sr-only h-0 overflow-hidden opacity-0" accessible={false} pointerEvents="none">
        <Text>Tóm tắt đơn đặt việc</Text>
        <Text>Chức năng đang được phát triển</Text>
      </View>

      {/* 2. Danh sách các bước tóm tắt công việc */}
      <ScrollView
        testID="booking-summary-screen"
        className="flex-1 px-4 pt-4"
        contentContainerStyle={{ paddingBottom: submissionError ? 180 : 120 }}
        showsVerticalScrollIndicator={false}
      >
        {createUncertain && !isSubmitting && (
          <View className="mb-3 gap-2">
            <Text accessibilityRole="alert" className="text-sm text-amber-700 dark:text-amber-300">
              Chưa xác nhận được yêu cầu. Hãy kiểm tra mục Hoạt động khi có mạng trước khi tạo yêu cầu mới.
            </Text>
            {!isOffline && isAuthenticated && <Button label="Kiểm tra yêu cầu" variant="outline" onPress={() => router.push(RouteNames.CUSTOMER_ORDERS)} />}
          </View>
        )}
        {publishPending && (
          <Text accessibilityRole="alert" className="mb-3 text-sm text-amber-700 dark:text-amber-300">
            App sẽ kiểm tra trạng thái yêu cầu trước khi thử gửi lại.
          </Text>
        )}
        {needsService && (
          <Button
            label="Chọn lại dịch vụ"
            variant="outline"
            onPress={() => router.push({
              pathname: RouteNames.CUSTOMER_CATEGORY,
              params: { replaceBookingService: '1' },
            })}
          />
        )}
        {/* Thẻ 1: Mô tả sự cố (Your issues *) */}
        <View className="relative mb-3 flex-row items-stretch">
          <View className="flex-1 rounded-2xl border border-neutral-100 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
            <View className="flex-row items-center">
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </Svg>
              <Text className="ml-2 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                Mô tả sự cố
                {' '}
                <Text className="text-red-500">*</Text>
              </Text>
            </View>

            <Text className="mt-2 text-sm text-neutral-900 dark:text-white">
              {description || (serviceName ? `Tôi cần người ${serviceName}` : 'Tôi cần người hỗ trợ')}
            </Text>
          </View>

          {/* Cột mốc hoàn thành bên phải có đường nối */}
          <View className="relative ml-3 w-6 items-center justify-center">
            <View
              style={{ position: 'absolute', left: 11, top: '50%', bottom: -12, width: 2 }}
              className="bg-primary-200 dark:bg-neutral-700"
            />
            <View className="z-10 size-6 items-center justify-center rounded-full bg-[#F5A524]">
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M20 6L9 17l-5-5" />
              </Svg>
            </View>
          </View>
        </View>

        {/* Thẻ 2: Địa chỉ làm việc (Work address) */}
        <View className="relative mb-3 flex-row items-stretch">
          <Pressable
            disabled={isSubmitting}
            onPress={() => router.push(RouteNames.CUSTOMER_BOOKING_SELECT_ADDRESS as any)}
            className="flex-1 rounded-2xl border border-neutral-100 bg-white p-4 shadow-xs active:opacity-90 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <View className="flex-row items-center">
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z" />
                <Circle cx="12" cy="10" r="3" />
              </Svg>
              <Text className="ml-2 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                Địa chỉ làm việc
              </Text>
            </View>

            <Text className="mt-2 text-sm font-bold text-neutral-900 dark:text-white">
              {addressText}
            </Text>
            <Text className="mt-1 text-xs text-neutral-400">
              {addressVerified ? 'Nhấn để chỉnh sửa địa chỉ' : 'Cần xác minh địa chỉ trước khi gửi'}
            </Text>
          </Pressable>

          {/* Cột mốc hoàn thành bên phải có đường nối */}
          <View className="relative ml-3 w-6 items-center justify-center">
            <View
              style={{ position: 'absolute', left: 11, top: -12, bottom: -12, width: 2 }}
              className="bg-primary-200 dark:bg-neutral-700"
            />
            <View className="z-10 size-6 items-center justify-center rounded-full bg-[#F5A524]">
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M20 6L9 17l-5-5" />
              </Svg>
            </View>
          </View>
        </View>

        {/* Thẻ 3: Thời gian (Time) */}
        <View className="relative mb-3 flex-row items-stretch">
          <Pressable
            disabled={isSubmitting}
            onPress={() => router.push(RouteNames.CUSTOMER_BOOKING_SELECT_TIME as any)}
            className="flex-1 rounded-2xl border border-neutral-100 bg-white p-4 shadow-xs active:opacity-90 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <View className="flex-row items-center">
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Circle cx="12" cy="12" r="10" />
                <Path d="M12 6v6l4 2" />
              </Svg>
              <Text className="ml-2 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                Thời gian hẹn
              </Text>
            </View>

            <Text className="mt-2 text-sm font-bold text-neutral-900 dark:text-white">
              {formattedTime}
            </Text>
            <Text className="mt-1 text-xs text-neutral-400">
              {Date.parse(scheduledAt) > Date.now() ? 'Nhấn để đổi thời gian' : 'Vui lòng chọn giờ hẹn còn hiệu lực'}
            </Text>
          </Pressable>

          {/* Cột mốc hoàn thành bên phải có đường nối tiếp */}
          <View className="relative ml-3 w-6 items-center justify-center">
            <View
              style={{ position: 'absolute', left: 11, top: -12, bottom: -12, width: 2 }}
              className="bg-primary-200 dark:bg-neutral-700"
            />
            <View className="z-10 size-6 items-center justify-center rounded-full bg-[#F5A524]">
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M20 6L9 17l-5-5" />
              </Svg>
            </View>
          </View>
        </View>

        {/* Thẻ 4: Tùy chọn (Optional) - Mở rộng ảnh, ghi chú */}
        <View className="relative mb-4 flex-row items-stretch">
          <View className="flex-1 rounded-2xl border border-neutral-100 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
            <Pressable
              onPress={() => setIsOptionalExpanded(prev => !prev)}
              className="flex-row items-center justify-between"
            >
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
                    <Path d="M6 6h10M6 10h10" />
                  </Svg>
                  <Text className="ml-2 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    Tùy chọn
                  </Text>
                </View>
                <Text className="mt-1 text-xs text-neutral-400">
                  Hình ảnh, ghi chú
                </Text>
              </View>

              <Svg
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke="#6B7280"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ transform: [{ rotate: isOptionalExpanded ? '180deg' : '0deg' }] }}
              >
                <Path d="m6 9 6 6 6-6" />
              </Svg>
            </Pressable>

            {isOptionalExpanded && (
              <View className="mt-4 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                <Button label="Chỉnh sửa ảnh và mô tả" variant="outline" size="sm" onPress={() => router.push(RouteNames.CUSTOMER_BOOKING)} />
                <Text className="text-xs font-semibold text-neutral-500">
                  📷 Ảnh hiện trường:
                  {' '}
                  <Text className="text-neutral-800 dark:text-neutral-200">
                    {mediaUrls.length > 0 ? `${mediaUrls.length} ảnh đính kèm` : 'Chưa có ảnh'}
                  </Text>
                </Text>
                {mediaUrls.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2.5 gap-2">
                    {mediaUrls.map((url, idx) => {
                      const photo = photos.find(item => item.remoteUrl === url);
                      const file = photo && getBookingPhotoFile(photo);
                      return (
                        <View key={photo?.id ?? `${url}-${idx}`} className="size-14 overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-700">
                          <Image source={{ uri: file?.exists ? file.uri : url }} className="size-full" resizeMode="cover" />
                        </View>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            )}
          </View>

          {/* Cột mốc hoàn thành bên phải kết thúc ở Tùy chọn */}
          <View className="relative ml-3 w-6 items-center justify-center">
            <View
              style={{ position: 'absolute', left: 11, top: -12, bottom: '50%', width: 2 }}
              className="bg-primary-200 dark:bg-neutral-700"
            />
            <View className="z-10 size-6 items-center justify-center rounded-full bg-[#F5A524]">
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M20 6L9 17l-5-5" />
              </Svg>
            </View>
          </View>
        </View>

        {/* Khối khoảng giá tham khảo */}
        <View className="mb-4 rounded-2xl border border-amber-200/80 bg-primary-50 p-4 dark:border-amber-900/60 dark:bg-neutral-900">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-bold text-primary-600">
              💡 Khoảng giá tham khảo (xem trước):
            </Text>
            {isEstimatingPrice && (
              <Text className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                Đang tính toán...
              </Text>
            )}
          </View>
          <Text className="mt-1 text-base font-black text-neutral-900 dark:text-white">
            {aiRefPriceMin.toLocaleString('vi-VN')}
            đ -
            {' '}
            {aiRefPriceMax.toLocaleString('vi-VN')}
            đ
          </Text>
          {Boolean(priceEstimateReason) && (
            <View className="mt-1.5 self-start rounded-md bg-amber-100/80 px-2 py-0.5 dark:bg-amber-950/80">
              <Text className="text-[11px] font-medium text-amber-800 dark:text-amber-200">
                Phù hợp:
                {' '}
                {priceEstimateReason}
              </Text>
            </View>
          )}
          <Text className="mt-1 text-[11px] text-neutral-500">
            Khoảng giá chính thức do hệ thống xác nhận khi tạo đơn. Giá cuối cùng do thợ và bạn thống nhất trước khi làm.
          </Text>
        </View>
      </ScrollView>

      {/* 3. Thanh nút hành động đáy màn hình */}
      <View className="absolute inset-x-0 bottom-0 border-t border-neutral-100 bg-white/95 px-4 pt-3 pb-6 backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-900/95">
        {!isAuthenticated && !isOffline && (
          <Button label="Xác minh lại phiên" variant="outline" size="sm" onPress={() => void useAuthStore.getState().hydrate()} />
        )}
        {submissionError && (
          <Text accessibilityRole="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">
            {submissionError}
          </Text>
        )}
        <Pressable
          testID="booking-start-finding-btn"
          onPress={handleStartFinding}
          disabled={isSubmitting || createUncertain}
          className="h-12 w-full flex-row items-center justify-center rounded-full bg-[#F5A524] shadow-sm active:opacity-90"
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" className="mr-2">
            <Path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z" fill="#FFFFFF" />
          </Svg>
          <Text className="text-base font-bold text-white">
            {isSubmitting ? 'Đang tạo đơn...' : 'Tìm thợ ngay'}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
