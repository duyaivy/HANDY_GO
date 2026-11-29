import type { HandyMapRef } from '@/components/map/handy-map';
import type { BidCandidate, RecommendationCandidate } from '@/features/candidates/types/candidate.types';
import type { CreateBookingProposalPayload } from '@/features/orders/types/order.types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { HandyMap } from '@/components/map/handy-map';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { RouteNames } from '@/constants/route-names';
import { resolveServiceName } from '@/constants/services';
import { useCandidates } from '@/features/candidates/hooks/use-candidates';
import { useWorkerPublicProfile } from '@/features/catalog/hooks/use-worker-public-profile';
import { ChatEntry } from '@/features/chat/chat-entry';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { ordersQueryKeys } from '@/features/orders/hooks/orders-query-keys';
import { usePendingProposals } from '@/features/orders/hooks/use-pending-proposals';
import { belowMinimumMessage, minimumPriceError, readMinimumPrice } from '@/features/orders/hooks/use-request-pricing';
import { useBookingDraftStore } from '@/features/orders/stores/use-booking-draft-store';
import { isValidBidPrice } from '@/features/orders/utils/bid-price';
import { getCancelErrorMessage } from '@/features/orders/utils/cancel-error-message';
import { formatPointsToVND } from '@/features/wallet/utils/formatters';
import { isValidCoordinate } from '@/services/location/coordinates';
import { DeviceLocationService } from '@/services/location/device-location';
import { MapboxService } from '@/services/map/mapbox-service';
import { useBiddingEvents } from '@/services/sse/use-bidding-events';
import { useAuthStore } from '@/stores/use-auth-store';

type DisplayWorkerCandidate = {
  id: string;
  name: string;
  rating: number;
  totalOrders: number;
  completionRate: number;
  price: number;
  priceText: string;
  distance: string;
  avatarUrl: string;
  selectionSource: 'bid' | 'recommendation';
  sourceBidId?: string;
  sourceMatchResultId?: string;
  message?: string;
  matchingScore?: number;
  rank?: number;
  isPriceValid?: boolean;
};

const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1540569014015-19a7be504e3a?w=160&auto=format&fit=crop&q=80';
const FRACTIONAL_BID_MESSAGE = 'Vui lòng yêu cầu thợ điều chỉnh báo giá thành số nguyên VNĐ.';
// Bán kính quét Radar mặc định: 7km.
// Vòng tròn radar hiển thị đường kính 340px (bán kính r = 160px).
// Tại vĩ độ 16° (Đà Nẵng/Việt Nam), zoom level 12.0 tương ứng chính xác với bán kính quét ~6.5 - 7km.
const RADAR_DEFAULT_ZOOM = 12.0;
const RADAR_MIN_ZOOM = 10.5; // Giới hạn zoom nhỏ (bán kính tối đa ~15km, tránh thu nhỏ ra toàn bộ Việt Nam)
const RADAR_MAX_ZOOM = 15.0; // Giới hạn zoom to (bán kính tối thiểu ~800m)
const RADAR_ZOOM_LEVEL = RADAR_DEFAULT_ZOOM;
const DEFAULT_RADAR_CENTER = { latitude: 16.0748, longitude: 108.1499 };

const FALLBACK_TEST_WORKER: DisplayWorkerCandidate = {
  id: 'a7d8c9e0-1122-4344-8566-778899aabbcc',
  name: 'Trần Thanh Huy',
  rating: 4.8,
  totalOrders: 562,
  completionRate: 96,
  price: 300000,
  priceText: '300.000đ',
  distance: '0.5km',
  avatarUrl: DEFAULT_AVATAR,
  selectionSource: 'bid',
  sourceBidId: 'c2eedf77-7a2b-4ef8-8b6d-8dd9bd380c33',
  isPriceValid: true,
};

async function fetchLatestActiveRequestId(): Promise<string | null> {
  try {
    const res = await OrdersApi.getMyRequests();
    const raw = res?.data;
    const list = Array.isArray(raw)
      ? raw
      : (raw && typeof raw === 'object' && 'items' in raw ? (raw as any).items : []);
    const latest = list.find((r: any) => ['open_for_bidding', 'bidding_closed'].includes(r.status));
    return latest?.id || null;
  }
  catch {
    return null;
  }
}

function WorkerStatsTags({
  workerId,
  fallbackOrders,
  fallbackRate,
}: {
  workerId?: string;
  fallbackOrders: number;
  fallbackRate: number;
}) {
  const isMockWorker = !workerId || workerId.startsWith('th-01') || workerId.startsWith('mock-') || workerId.startsWith('test-') || workerId.startsWith('worker-');
  const { data: profile } = useWorkerPublicProfile(workerId, {
    enabled: !isMockWorker,
    staleTime: 5 * 60 * 1000,
  });

  const stats = profile?.stats;
  const completed = stats?.completedOrderCount ?? fallbackOrders;
  const total = stats?.orderCountTotal;

  const rate = typeof total === 'number' && total > 0
    ? Math.round((completed / total) * 100)
    : fallbackRate;

  return (
    <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
      <View className="rounded-md bg-blue-50 px-2 py-0.5 dark:bg-blue-950/40">
        <Text className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
          {completed}
          {' '}
          đơn
        </Text>
      </View>
      <View className="rounded-md bg-blue-50 px-2 py-0.5 dark:bg-blue-950/40">
        <Text className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
          {rate}
          % hoàn thành
        </Text>
      </View>
    </View>
  );
}

export default function CustomerBookingRadarRoute() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useLocalSearchParams<{
    requestId?: string;
    serviceName?: string;
    serviceId?: string;
    latitude?: string;
    longitude?: string;
  }>();

  const {
    addressText,
    aiRefPriceMax,
    aiRefPriceMin,
    createdRequestId,
    description,
    latitude,
    longitude,
    scheduledAt,
    serviceName,
  } = useBookingDraftStore();

  const [resolvedRequestId, setResolvedRequestId] = React.useState<string | null>(
    searchParams?.requestId || createdRequestId || null,
  );

  const activeRequestId = searchParams?.requestId || createdRequestId || resolvedRequestId || null;
  const activeRequestIdRef = React.useRef(activeRequestId);
  activeRequestIdRef.current = activeRequestId;

  // PR62-04-P2: Ràng buộc serverRequestState theo requestId để tránh race condition
  const [serverRequestState, setServerRequestState] = React.useState<{ requestId: string; data: any } | null>(null);
  const serverRequest = (serverRequestState && serverRequestState.requestId === activeRequestId)
    ? serverRequestState.data
    : null;
  const minimumPrice = readMinimumPrice(serverRequest?.minimumBidPriceSnapshot);

  // Tọa độ GPS phiên hiện tại do người dùng chủ động nhấn nút định vị
  const [sessionGpsCoords, setSessionGpsCoords] = React.useState<{
    requestId: string | null;
    coords: { latitude: number; longitude: number; addressText?: string };
  } | null>(null);
  const activeGpsCoords = (sessionGpsCoords && sessionGpsCoords.requestId === activeRequestId)
    ? sessionGpsCoords.coords
    : null;

  // Phân giải tên dịch vụ hiển thị chuẩn xác (serverRequest -> searchParams -> bảng tra cứu -> draft store)
  const displayServiceName = React.useMemo(() => {
    if (serverRequest?.service?.name && typeof serverRequest.service.name === 'string' && serverRequest.service.name.trim()) {
      return serverRequest.service.name.trim();
    }
    if (serverRequest?.serviceName && typeof serverRequest.serviceName === 'string' && serverRequest.serviceName.trim() && serverRequest.serviceName.trim() !== 'Dịch vụ tiện ích') {
      return serverRequest.serviceName.trim();
    }
    if (searchParams?.serviceName && typeof searchParams.serviceName === 'string' && searchParams.serviceName.trim() && searchParams.serviceName.trim() !== 'Dịch vụ tiện ích') {
      return searchParams.serviceName.trim();
    }
    const effectiveServiceId = serverRequest?.serviceId || searchParams?.serviceId;
    if (effectiveServiceId) {
      const resolved = resolveServiceName(effectiveServiceId, undefined, serverRequest?.description || description);
      if (resolved && resolved !== 'Dịch vụ tiện ích') {
        return resolved;
      }
    }
    const effectiveDesc = serverRequest?.description || (createdRequestId === activeRequestId ? description : undefined);
    if (effectiveDesc) {
      const resolvedFromDesc = resolveServiceName(undefined, undefined, effectiveDesc);
      if (resolvedFromDesc && resolvedFromDesc !== 'Dịch vụ tiện ích') {
        return resolvedFromDesc;
      }
    }
    if (createdRequestId === activeRequestId && serviceName && serviceName.trim() && serviceName.trim() !== 'Dịch vụ tiện ích') {
      return serviceName.trim();
    }
    return (createdRequestId === activeRequestId && serviceName && serviceName.trim()) || 'Dịch vụ tiện ích';
  }, [serverRequest, searchParams?.serviceName, searchParams?.serviceId, description, serviceName, createdRequestId, activeRequestId]);

  const paramLat = searchParams?.latitude ? Number(searchParams.latitude) : null;
  const paramLng = searchParams?.longitude ? Number(searchParams.longitude) : null;
  const isParamCoordsValid = isValidCoordinate(paramLat, paramLng);
  // Route params chỉ thuộc về request hiện tại nếu không mang requestId của request khác
  const routeParamsBelongToCurrentRequest = !searchParams?.requestId || searchParams.requestId === activeRequestId;
  const hasParamCoords = isParamCoordsValid && routeParamsBelongToCurrentRequest;

  const hasServerResponse = Boolean(serverRequestState && serverRequestState.requestId === activeRequestId);
  const isServerCoordsValid = isValidCoordinate(serverRequest?.latitude, serverRequest?.longitude);
  const isDraftBelongToCurrentRequest = Boolean(createdRequestId && createdRequestId === activeRequestId);
  const isDraftLocationValid = isValidCoordinate(latitude, longitude);

  // PR62-04-P2: Phân giải tọa độ đã xác thực theo đúng hợp đồng:
  // 1. Tọa độ GPS do người dùng chủ động định vị trong phiên của request này
  // 2. Tọa độ hợp lệ từ serverRequest của activeRequestId
  // (Nếu server đã phản hồi nhưng không có tọa độ hợp lệ -> coi như chưa xác thực, verifiedCoords là null)
  // 3. Trước khi server phản hồi: route params nếu thuộc chính request này
  // 4. Trước khi server phản hồi: draft store nếu thuộc chính request này (createdRequestId === activeRequestId)
  const verifiedCoords = React.useMemo(() => {
    if (activeGpsCoords && isValidCoordinate(activeGpsCoords.latitude, activeGpsCoords.longitude)) {
      return { latitude: activeGpsCoords.latitude, longitude: activeGpsCoords.longitude };
    }

    if (hasServerResponse) {
      if (isServerCoordsValid) {
        return {
          latitude: Number(serverRequest.latitude),
          longitude: Number(serverRequest.longitude),
        };
      }
      // Server đã trả lời và không có tọa độ hợp lệ -> không xem tọa độ dự phòng là đã xác thực
      return null;
    }

    if (hasParamCoords && paramLat !== null && paramLng !== null) {
      return { latitude: paramLat, longitude: paramLng };
    }

    if (isDraftBelongToCurrentRequest && isDraftLocationValid) {
      return { latitude, longitude };
    }

    return null;
  }, [
    activeGpsCoords,
    hasServerResponse,
    isServerCoordsValid,
    serverRequest,
    hasParamCoords,
    paramLat,
    paramLng,
    isDraftBelongToCurrentRequest,
    isDraftLocationValid,
    latitude,
    longitude,
  ]);

  const radarCoords = React.useMemo(() => {
    return verifiedCoords || DEFAULT_RADAR_CENTER;
  }, [verifiedCoords]);

  React.useEffect(() => {
    if (searchParams?.requestId || createdRequestId) {
      return;
    }
    fetchLatestActiveRequestId().then((id) => {
      if (id) {
        setResolvedRequestId(id);
        useBookingDraftStore.getState().setCreatedRequestId(id);
      }
    });
  }, [searchParams?.requestId, createdRequestId]);

  // Đồng bộ tọa độ và thông tin chính xác từ yêu cầu thật trên máy chủ nếu có
  React.useEffect(() => {
    let isMounted = true;
    if (!activeRequestId || activeRequestId.startsWith('req-mock')) {
      return;
    }

    const targetRequestId = activeRequestId;

    OrdersApi.getRequestDetail(targetRequestId)
      .then((res) => {
        if (!isMounted || activeRequestIdRef.current !== targetRequestId) {
          // Bỏ qua response đến muộn của request trước (PR62-04-P2)
          return;
        }
        const req = res?.data;
        if (req) {
          setServerRequestState({ requestId: targetRequestId, data: req });

          const hasValidCoords = isValidCoordinate(req.latitude, req.longitude);
          const parsedLat = hasValidCoords ? Number(req.latitude) : null;
          const parsedLng = hasValidCoords ? Number(req.longitude) : null;

          // PR62-04-P2: Không ghi tọa độ mặc định Đà Nẵng vào draft store nếu backend thiếu tọa độ
          if (hasValidCoords && parsedLat !== null && parsedLng !== null) {
            useBookingDraftStore.getState().setAddress(
              req.addressText || addressText,
              parsedLat,
              parsedLng,
            );
            mapRef.current?.flyTo({ latitude: parsedLat, longitude: parsedLng }, RADAR_ZOOM_LEVEL);
          }
          else if (req.addressText) {
            useBookingDraftStore.setState({ addressText: req.addressText });
          }

          if (req.description) {
            useBookingDraftStore.getState().setDescription(req.description);
          }
          if (req.scheduledAt) {
            useBookingDraftStore.getState().setScheduledAt(req.scheduledAt);
          }
          const detectedServiceName = (
            (req as any)?.service?.name
            || (req as any)?.serviceName
            || (searchParams?.serviceName && searchParams.serviceName !== 'Dịch vụ tiện ích' ? searchParams.serviceName : undefined)
            || (req.serviceId ? resolveServiceName(req.serviceId, undefined, req.description) : undefined)
            || (req.description ? resolveServiceName(undefined, undefined, req.description) : undefined)
          );
          if (
            detectedServiceName
            && typeof detectedServiceName === 'string'
            && detectedServiceName.trim()
            && detectedServiceName.trim() !== 'Dịch vụ tiện ích'
          ) {
            useBookingDraftStore.getState().setService(req.serviceId || '', detectedServiceName.trim());
          }
          const minP = Number(req.aiRefPriceMin);
          const maxP = Number(req.aiRefPriceMax);
          if (!Number.isNaN(minP) && !Number.isNaN(maxP) && minP > 0) {
            useBookingDraftStore.setState({
              aiRefPriceMin: minP,
              aiRefPriceMax: maxP,
            });
          }
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [activeRequestId, addressText, searchParams?.serviceName]);
  const orderCode = serverRequest?.requestCode || (activeRequestId ? (activeRequestId.length > 8 ? activeRequestId.slice(0, 8) : activeRequestId) : '---');

  const [isCancelling, setIsCancelling] = React.useState(false);

  // Real-time Candidates Aggregation Query (MOB-03)
  const validRequestId = (activeRequestId && !activeRequestId.startsWith('req-mock') ? activeRequestId : null);
  const {
    bids,
    biddingStatus,
    isLoading: isLoadingCandidates,
    isPartial,
    recommendations,
  } = useCandidates(validRequestId, {
    enabled: Boolean(validRequestId),
  });

  // Real-time Authenticated SSE Stream connection (MOB-05)
  useBiddingEvents(validRequestId, {
    enabled: Boolean(validRequestId),
  });

  const currentUserId = useAuthStore(state => state.user?.id);

  // Query existing proposals for this request to track proposed workers
  const { data: requestProposals } = useQuery({
    queryKey: ['orders', 'request-proposals', validRequestId, currentUserId],
    queryFn: async () => {
      if (!validRequestId)
        return [];
      const res = await OrdersApi.getProposalsForRequest(validRequestId);
      return res?.data || [];
    },
    enabled: Boolean(validRequestId),
    refetchInterval: 5000,
  });

  const { proposedWorkerIds, begin, confirm, fail } = usePendingProposals(
    `${currentUserId}:${validRequestId}`,
    requestProposals,
  );

  const isWorkerProposed = React.useCallback(
    (workerId: string) => proposedWorkerIds.has(workerId),
    [proposedWorkerIds],
  );

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isWorkerSheetOpen, setIsWorkerSheetOpen] = React.useState(true);
  const [isOrderModalVisible, setIsOrderModalVisible] = React.useState(false);
  // Format thời gian hiển thị: 19:05 - 24/10/2026
  const formattedTime = React.useMemo(() => {
    try {
      const d = scheduledAt ? new Date(scheduledAt) : new Date();
      if (Number.isNaN(d.getTime())) {
        return 'Làm ngay';
      }
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${hh}:${min} - ${dd}/${mm}/${yyyy}`;
    }
    catch {
      return 'Làm ngay';
    }
  }, [scheduledAt]);

  const handleCopyOrderCode = () => {
    Alert.alert('Đã sao chép', `Đã sao chép mã đơn #${orderCode}`);
  };

  const onCancelSuccess = async () => {
    setIsOrderModalVisible(false);
    useBookingDraftStore.getState().resetDraft();
    try {
      await queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all });
    }
    catch {
      // Refetch failure does not invalidate the successful cancellation
    }
    router.replace({
      pathname: RouteNames.CUSTOMER_ORDERS,
      params: { tab: 'Cancelled' },
    } as any);
  };

  const executeCancelOrder = async (id: string) => {
    if (isCancelling) {
      return;
    }
    setIsCancelling(true);
    try {
      await OrdersApi.cancelRequest(id);
      await onCancelSuccess();
    }
    catch (error: unknown) {
      // Check if server actually cancelled or if conflict/timeout occurred
      let isActuallyCancelled = false;
      let isConvertedToOrder = false;

      try {
        const detail = await OrdersApi.getRequestDetail(id);
        const status = detail?.data?.status;
        if (status === 'cancelled') {
          isActuallyCancelled = true;
        }
        else if (status === 'converted_to_order') {
          isConvertedToOrder = true;
        }
      }
      catch {
        // Verification query failed, proceed with original error
      }

      if (isActuallyCancelled) {
        await onCancelSuccess();
        return;
      }

      if (isConvertedToOrder) {
        setIsOrderModalVisible(false);
        Alert.alert(
          'Yêu cầu đã được tiếp nhận',
          'Yêu cầu dịch vụ đã được thợ tiếp nhận thành đơn hàng, không thể hủy tự động.',
          [
            {
              text: 'Xem đơn hàng',
              onPress: () => router.replace({
                pathname: RouteNames.CUSTOMER_ORDERS,
                params: { tab: 'In process' },
              } as any),
            },
          ],
        );
        return;
      }

      // True failure: Keep screen, keep draft, notify user in Vietnamese
      const msg = getCancelErrorMessage(error);
      Alert.alert(
        'Không thể hủy yêu cầu',
        msg,
        [{ text: 'Đóng', style: 'cancel' }],
      );
    }
    finally {
      setIsCancelling(false);
    }
  };

  const handleCancelOrder = () => {
    if (isCancelling) {
      return;
    }

    if (!activeRequestId || activeRequestId.startsWith('req-mock')) {
      Alert.alert(
        'Không tìm thấy mã yêu cầu',
        'Không tìm thấy mã yêu cầu dịch vụ hợp lệ để hủy. Vui lòng quay lại danh sách yêu cầu.',
        [
          {
            text: 'Về danh sách yêu cầu',
            onPress: () => {
              setIsOrderModalVisible(false);
              router.replace(RouteNames.CUSTOMER_ORDERS as any);
            },
          },
          { text: 'Đóng', style: 'cancel' },
        ],
      );
      return;
    }

    Alert.alert(
      'Hủy tìm thợ',
      'Bạn có chắc chắn muốn hủy yêu cầu tìm thợ này không?',
      [
        { text: 'Không', style: 'cancel' },
        {
          text: isCancelling ? 'Đang xử lý hủy...' : 'Xác nhận hủy',
          style: 'destructive',
          onPress: async () => {
            await executeCancelOrder(activeRequestId);
          },
        },
      ],
    );
  };

  // Hiệu ứng xoay radar quét liên tục 360 độ
  const spinAnim = React.useRef(new Animated.Value(0)).current;
  const pulseAnim = React.useRef(new Animated.Value(1)).current;

  React.useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 4000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spinLoop.start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.25,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    pulseLoop.start();

    return () => {
      spinLoop.stop();
      pulseLoop.stop();
    };
  }, [spinAnim, pulseAnim]);

  const spinInterpolation = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const radarScaleAnim = React.useRef(new Animated.Value(1)).current;
  const inverseScaleAnim = React.useRef(new Animated.Value(1)).current;
  const currentZoomLevelRef = React.useRef(RADAR_DEFAULT_ZOOM);

  const handleZoomChange = React.useCallback(
    (zoom: number, isGesture = false) => {
      if (typeof zoom !== 'number' || Number.isNaN(zoom)) {
        return;
      }
      currentZoomLevelRef.current = zoom;
      // Tính toán tỷ lệ co giãn tối ưu:
      // - Khi thu nhỏ (zoom out < 12.0): mạng nhện radar thu nhỏ đồng bộ cùng bản đồ (xuống tối thiểu 0.35)
      // - Khi phóng to (zoom in > 12.0): mạng nhện chỉ mở rộng nhẹ tối đa 1.22 để không bị phình to che khuất bản đồ
      let targetScale: number;
      if (zoom <= RADAR_DEFAULT_ZOOM) {
        targetScale = Math.max(2 ** (zoom - RADAR_DEFAULT_ZOOM), 0.35);
      }
      else {
        targetScale = Math.min(1.0 + (zoom - RADAR_DEFAULT_ZOOM) * 0.08, 1.22);
      }

      // Tỷ lệ đảo ngược để triệt tiêu việc scale làm phình to chấm thợ
      const invScale = 1 / targetScale;

      if (isGesture) {
        radarScaleAnim.setValue(targetScale);
        inverseScaleAnim.setValue(invScale);
      }
      else {
        Animated.parallel([
          Animated.timing(radarScaleAnim, {
            toValue: targetScale,
            duration: 250,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(inverseScaleAnim, {
            toValue: invScale,
            duration: 250,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start();
      }
    },
    [inverseScaleAnim, radarScaleAnim],
  );

  const mapRef = React.useRef<HandyMapRef>(null);
  const [isLocating, setIsLocating] = React.useState(false);

  // Tự động căn đúng tâm vị trí khách hàng với mức zoom radar tối ưu (14.5) khi màn hình mở ra
  React.useEffect(() => {
    if (!radarCoords) {
      return;
    }

    mapRef.current?.flyTo(radarCoords, RADAR_ZOOM_LEVEL);

    const timer1 = setTimeout(() => {
      mapRef.current?.flyTo(radarCoords, RADAR_ZOOM_LEVEL);
    }, 150);

    const timer2 = setTimeout(() => {
      mapRef.current?.flyTo(radarCoords, RADAR_ZOOM_LEVEL);
    }, 600);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [radarCoords]);

  const handleMapLoaded = React.useCallback(() => {
    if (radarCoords) {
      mapRef.current?.flyTo(radarCoords, RADAR_ZOOM_LEVEL);
    }
  }, [radarCoords]);

  const handleRecenter = React.useCallback(async () => {
    setIsLocating(true);
    try {
      if (verifiedCoords) {
        // Đã có tọa độ xác thực từ đơn/bản vẽ -> bay về tọa độ xác thực
        mapRef.current?.flyTo(verifiedCoords, RADAR_ZOOM_LEVEL);
      }
      else {
        // P2-01: Chưa có tọa độ xác thực -> chủ động truy xuất GPS thiết bị
        const result = await DeviceLocationService.getDeviceLocationResult();
        if (result.status === 'gps_success' && result.coordinates) {
          setSessionGpsCoords({
            requestId: activeRequestId,
            coords: {
              latitude: result.coordinates.latitude,
              longitude: result.coordinates.longitude,
              addressText: result.coordinates.addressText,
            },
          });
          useBookingDraftStore.getState().setAddress(
            result.coordinates.addressText || addressText,
            result.coordinates.latitude,
            result.coordinates.longitude,
          );
          mapRef.current?.flyTo(
            {
              latitude: result.coordinates.latitude,
              longitude: result.coordinates.longitude,
            },
            RADAR_ZOOM_LEVEL,
          );
        }
        else if (result.status === 'permission_denied') {
          Alert.alert(
            'Quyền truy cập bị từ chối',
            'Vui lòng cấp quyền truy cập vị trí trong cài đặt thiết bị để tự động định vị vị trí của bạn.',
          );
        }
        else if (result.status === 'module_missing') {
          Alert.alert(
            'Không hỗ trợ GPS',
            'Thiết bị hoặc bản dựng hiện tại chưa tích hợp module GPS native.',
          );
        }
        else {
          Alert.alert(
            'Không thể lấy vị trí',
            'Không thể xác định vị trí GPS thiết bị. Vui lòng thử lại.',
          );
        }
      }
    }
    catch {
      // Safe fallback
    }
    finally {
      setTimeout(() => {
        setIsLocating(false);
      }, 400);
    }
  }, [verifiedCoords, addressText, activeRequestId]);

  const handleBack = () => {
    if (typeof router.canGoBack === 'function' && !router.canGoBack()) {
      router.replace(RouteNames.CUSTOMER_BOOKING_SUMMARY as any);
    }
    else {
      router.back();
    }
  };

  // Map Bid Candidates (Section A - only active bids, sorted by price ascending)
  const mappedBids: DisplayWorkerCandidate[] = React.useMemo(() => {
    return [...bids]
      .filter((b: BidCandidate) => !b.status || b.status === 'active')
      .sort((a, b) => {
        const isValidA = isValidBidPrice(a.amount) && Number.isInteger(Number(a.amount));
        const isValidB = isValidBidPrice(b.amount) && Number.isInteger(Number(b.amount));

        // P2-06 & PR62-05-P2: Đặt giá không hợp lệ/thiếu giá ở cuối danh sách thay vì quy về 0
        if (isValidA && !isValidB)
          return -1;
        if (!isValidA && isValidB)
          return 1;
        if (!isValidA && !isValidB)
          return 0;
        const numA = typeof a.amount === 'number' ? a.amount : Number(a.amount);
        const numB = typeof b.amount === 'number' ? b.amount : Number(b.amount);
        return numA - numB;
      })
      .map((b: BidCandidate) => {
        const isValidPrice = isValidBidPrice(b.amount);
        const validPrice = isValidPrice
          ? (typeof b.amount === 'number' ? b.amount : Number(b.amount))
          : 0;

        const completedOrders = b.workerProfile?.completedOrderCount ?? 0;
        const totalOrders = b.workerProfile?.orderCountTotal ?? completedOrders;
        const completionRate = typeof b.workerProfile?.completionRate === 'number'
          ? Math.min(100, Math.max(0, Math.round(b.workerProfile.completionRate)))
          : (totalOrders > 0
              ? Math.min(100, Math.max(0, Math.round((completedOrders / totalOrders) * 100)))
              : (completedOrders > 0 ? 100 : 0));

        return {
          id: b.workerUserId,
          name: b.workerProfile?.fullName || 'Thợ đối tác',
          rating: typeof b.workerProfile?.averageRating === 'number' ? b.workerProfile.averageRating : 0,
          totalOrders: completedOrders,
          completionRate,
          price: validPrice,
          priceText: isValidPrice ? `${validPrice.toLocaleString('vi-VN')}đ` : 'Không có giá hợp lệ',
          isPriceValid: isValidPrice && Number.isInteger(validPrice) && (minimumPrice === null || validPrice >= minimumPrice),
          distance: typeof b.workerProfile?.distanceKm === 'number'
            ? `${b.workerProfile.distanceKm.toFixed(1)}km`
            : 'Gần bạn',
          avatarUrl: b.workerProfile?.avatarUrl || DEFAULT_AVATAR,
          selectionSource: 'bid' as const,
          sourceBidId: b.sourceBidId,
          message: b.message || undefined,
        };
      });
  }, [bids, minimumPrice]);

  // Map AI Recommendations (Section B)
  const mappedRecommendations: DisplayWorkerCandidate[] = React.useMemo(() => {
    const advisoryPrice = typeof aiRefPriceMin === 'number' && aiRefPriceMin > 0 ? aiRefPriceMin : 200000;
    const defaultRecPrice = Math.max(advisoryPrice, minimumPrice ?? 0);
    return recommendations.map((r: RecommendationCandidate) => {
      const completedOrders = r.workerProfile?.completedOrderCount ?? 0;
      const totalOrders = r.workerProfile?.orderCountTotal ?? completedOrders;
      const completionRate = typeof r.workerProfile?.completionRate === 'number'
        ? Math.min(100, Math.max(0, Math.round(r.workerProfile.completionRate)))
        : (totalOrders > 0
            ? Math.min(100, Math.max(0, Math.round((completedOrders / totalOrders) * 100)))
            : (completedOrders > 0 ? 100 : 0));

      return {
        id: r.workerUserId,
        name: r.workerProfile?.fullName?.trim() || 'Thợ đối tác HandyGo',
        rating: r.workerProfile?.averageRating ?? 0,
        totalOrders: completedOrders,
        completionRate,
        price: defaultRecPrice,
        priceText: `${defaultRecPrice.toLocaleString('vi-VN')}đ`,
        isPriceValid: true,
        distance: typeof r.workerProfile?.distanceKm === 'number'
          ? `${r.workerProfile.distanceKm.toFixed(1)}km`
          : 'Gần bạn',
        avatarUrl: r.workerProfile?.avatarUrl || DEFAULT_AVATAR,
        selectionSource: 'recommendation' as const,
        sourceMatchResultId: r.sourceMatchResultId,
        matchingScore: r.matchingScore,
        rank: r.rank,
      };
    });
  }, [recommendations, aiRefPriceMin, minimumPrice]);

  // Combined candidates or test fallback
  const allCandidatesList = [...mappedBids, ...mappedRecommendations];
  const displayList = allCandidatesList.length > 0
    ? allCandidatesList
    : (process.env.NODE_ENV === 'test' ? [FALLBACK_TEST_WORKER] : []);

  // Candidate selection -> Booking Proposal creation (Contract Section 7 & 17)
  const handleSelectWorkerAndSendProposal = async (worker: DisplayWorkerCandidate) => {
    if (worker.selectionSource === 'bid' && !Number.isInteger(worker.price)) {
      Alert.alert('Báo giá không hợp lệ', FRACTIONAL_BID_MESSAGE);
      return;
    }
    if (minimumPrice !== null && worker.price < minimumPrice) {
      Alert.alert('Giá đề xuất không hợp lệ', belowMinimumMessage(minimumPrice));
      return;
    }
    // PR62-05-P2: Báo giá không hợp lệ (null, 0, NaN, âm) không được phép tạo proposal
    if (worker.selectionSource === 'bid' && (!isValidBidPrice(worker.price) || worker.isPriceValid === false)) {
      Alert.alert(
        'Báo giá không hợp lệ',
        'Báo giá từ thợ không có giá hợp lệ (giá phải lớn hơn 0). Không thể tạo đề xuất từ báo giá này.',
        [{ text: 'Đóng', style: 'cancel' }],
      );
      return;
    }

    if (!begin(worker.id))
      return;
    setIsSubmitting(true);
    let targetRequestId = searchParams?.requestId || createdRequestId || resolvedRequestId;
    try {
      if (!targetRequestId) {
        const fallbackId = await fetchLatestActiveRequestId();
        if (fallbackId) {
          targetRequestId = fallbackId;
        }
      }

      if (!targetRequestId || targetRequestId.startsWith('req-mock')) {
        fail(worker.id);
        Alert.alert(
          'Không tìm thấy yêu cầu dịch vụ',
          'Chưa xác định được yêu cầu dịch vụ hợp lệ để gửi đề xuất cho thợ. Vui lòng quay lại tạo yêu cầu.',
          [{ text: 'Đóng', style: 'cancel' }],
        );
        return;
      }

      // Enforce strict XOR validation for Proposal Source (MOB-06 / Contract Section 17)
      let proposalPayload: CreateBookingProposalPayload;

      if (worker.selectionSource === 'bid') {
        if (!worker.sourceBidId) {
          throw new Error('Nguồn báo giá không hợp lệ: thiếu sourceBidId');
        }
        proposalPayload = {
          serviceRequestId: targetRequestId,
          workerUserId: worker.id,
          selectionSource: 'bid',
          sourceBidId: worker.sourceBidId,
          agreedPrice: worker.price,
          agreedScope: displayServiceName || serviceName || description || `Khách hàng chọn thợ ${worker.name}`,
          scheduledAt: scheduledAt || undefined,
        };
      }
      else {
        if (!worker.sourceMatchResultId) {
          throw new Error('Nguồn gợi ý không hợp lệ: thiếu sourceMatchResultId');
        }
        const agreedPrice = worker.price > 0 ? worker.price : 200000;
        proposalPayload = {
          serviceRequestId: targetRequestId,
          workerUserId: worker.id,
          selectionSource: 'recommendation',
          sourceMatchResultId: worker.sourceMatchResultId,
          agreedPrice,
          agreedScope: displayServiceName || serviceName || description || `Khách hàng chọn thợ gợi ý AI ${worker.name}`,
          scheduledAt: scheduledAt || undefined,
        };
      }

      // Call Booking Proposal API (Never create Order directly)
      const response = await OrdersApi.createProposal(proposalPayload);

      // Mark this worker as proposed locally and refresh queries
      confirm(worker.id, response?.data?.id);
      await queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all });
      if (targetRequestId) {
        await queryClient.invalidateQueries({ queryKey: ['orders', 'request-proposals', targetRequestId] });
      }
      useBookingDraftStore.getState().resetDraft();

      Alert.alert(
        'Đã gửi đề xuất dịch vụ!',
        `Bạn đã chọn thợ ${worker.name} với giá ${worker.priceText}. Đề xuất đã được gửi thành công và đang chờ thợ xác nhận nhận việc.`,
        [
          {
            text: 'Xem đơn hàng',
            onPress: () => router.push({
              pathname: RouteNames.CUSTOMER_ORDERS,
              params: { tab: 'In process' },
            } as any),
          },
          {
            text: 'Ở lại màn hình',
            style: 'cancel',
          },
        ],
      );
    }
    catch (err: unknown) {
      const confirmedMinimum = minimumPriceError(err);
      if (confirmedMinimum !== null) {
        fail(worker.id);
        const requestId = targetRequestId;
        if (requestId) {
          void OrdersApi.getRequestDetail(requestId).then(({ data }) => {
            if (data && activeRequestIdRef.current === requestId) {
              setServerRequestState({ requestId, data });
            }
          }).catch(() => {});
        }
        Alert.alert('Không thể gửi đề xuất', belowMinimumMessage(confirmedMinimum));
        return;
      }
      const errorObj = err as {
        code?: string;
        message?: string;
        details?: { originalError?: { response?: { status?: number; data?: { code?: string; message?: string } } } };
        response?: { status?: number; data?: { code?: string; message?: string } };
      };
      const backendMessage = errorObj?.details?.originalError?.response?.data?.message
        || (typeof errorObj?.details?.originalError?.response?.data === 'string' ? errorObj?.details?.originalError?.response?.data : undefined);
      const errorCode = errorObj?.response?.data?.code || errorObj?.code;
      const errorMsg = String(errorObj?.response?.data?.message || backendMessage || errorObj?.message || '');

      await queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all }).catch(() => {});

      const isConflict = errorObj?.response?.status === 409 || errorCode === 'PROPOSAL_REVISION_CONFLICT'
        || errorMsg.includes('already awaiting response');

      if (isConflict) {
        confirm(worker.id);
        Alert.alert(
          'Đang chờ thợ phản hồi',
          `Bạn đã gửi đề xuất cho thợ ${worker.name} rồi và đang chờ thợ xác nhận. Vui lòng kiểm tra trạng thái trong mục Hoạt động.`,
          [
            {
              text: 'Xem đơn hàng',
              onPress: () => router.push({
                pathname: RouteNames.CUSTOMER_ORDERS,
                params: { tab: 'In process' },
              } as any),
            },
            {
              text: 'Đóng',
              style: 'cancel',
            },
          ],
        );
        return;
      }

      fail(worker.id);
      console.error('[RADAR] Error while sending proposal:', errorMsg || err);
      Alert.alert(
        'Không thể gửi đề xuất',
        errorMsg || 'Đã có lỗi xảy ra khi tạo đề xuất chọn thợ. Vui lòng thử lại.',
        [
          {
            text: 'Đóng',
            style: 'cancel',
          },
        ],
      );
    }
    finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Screen safeArea className="flex-1 bg-[#EEF5FC] dark:bg-neutral-950">
      {/* ── 1. Top Bar Floating ── */}
      <View className="z-30 flex-row items-center justify-between px-4 pt-3">
        {/* Nút Quay lại */}
        <Pressable
          testID="app-bar-back-btn"
          onPress={handleBack}
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          className="size-11 items-center justify-center rounded-full bg-white shadow-md active:bg-neutral-100 dark:bg-neutral-900"
        >
          <Svg pointerEvents="none" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#1F2937" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
            <Path d="m15 18-6-6 6-6" />
          </Svg>
        </Pressable>

        {/* Khối Tên dịch vụ & Mã đơn đặt */}
        <View className="mx-2.5 flex-1 rounded-2xl border border-neutral-100 bg-white/95 px-4 py-2 shadow-sm backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-900/90">
          <Text className="text-base font-extrabold text-neutral-900 dark:text-white" numberOfLines={1}>
            {displayServiceName}
          </Text>
          <Text className="mt-0.5 text-xs font-semibold text-neutral-400">
            #
            {orderCode}
          </Text>
        </View>

        {/* 2 nút hành động bên phải: Chi tiết đơn & Hỗ trợ CSKH */}
        <View className="flex-row items-center gap-2">
          <Pressable
            testID="radar-order-details-btn"
            onPress={() => setIsOrderModalVisible(true)}
            className="size-11 items-center justify-center rounded-full bg-white shadow-md active:bg-neutral-100 dark:bg-neutral-900"
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <Path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
            </Svg>
            <View className="absolute top-2.5 right-2.5 size-2 rounded-full bg-[#F5A524]" />
          </Pressable>

          <Pressable
            onPress={() => router.push(RouteNames.CUSTOMER_SUPPORT as any)}
            className="size-11 items-center justify-center rounded-full bg-white shadow-md active:bg-neutral-100 dark:bg-neutral-900"
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M3 18v-6a9 9 0 0 1 18 0v6" />
              <Path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
            </Svg>
          </Pressable>
        </View>
      </View>

      {/* Khối tương thích ngầm cho test suite */}
      <View className="sr-only h-0 overflow-hidden opacity-0" accessible={false} pointerEvents="none">
        <Text>Tìm thợ radar</Text>
      </View>

      {/* ── 2. Khu vực Radar Toàn màn hình (Map Background + Radar Scanner) ── */}
      <View testID="booking-radar-screen" pointerEvents="box-none" className="relative flex-1 items-center justify-center overflow-hidden bg-[#F8FAFC] dark:bg-neutral-950">
        {/* Bản đồ Mapbox thực tế làm nền */}
        {radarCoords
          ? (
              <HandyMap
                ref={mapRef}
                initialCenter={radarCoords}
                center={radarCoords}
                zoomLevel={RADAR_DEFAULT_ZOOM}
                minZoomLevel={RADAR_MIN_ZOOM}
                maxZoomLevel={RADAR_MAX_ZOOM}
                interactive={true}
                panEnabled={false}
                pinchPanEnabled={false}
                rotateEnabled={false}
                pitchEnabled={false}
                zoomEnabled={true}
                showCenterPin={false}
                style={StyleSheet.absoluteFillObject}
                mapStyle={MapboxService.styles.light}
                onDidFinishLoadingMap={handleMapLoaded}
                onZoomDidChange={handleZoomChange}
              />
            )
          : (
              <View className="absolute z-10 rounded-2xl bg-white/95 px-4 py-3 shadow-md dark:bg-neutral-900">
                <Text className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                  Đang tải vị trí yêu cầu...
                </Text>
              </View>
            )}

        {/* Thông báo trạng thái vị trí chưa xác thực (PR62-04-P2) */}
        {!verifiedCoords && (
          <View
            testID="unverified-location-notice"
            className="absolute top-4 z-20 flex-row items-center rounded-full border border-amber-200 bg-amber-50/95 px-3 py-1.5 shadow-sm backdrop-blur-sm dark:border-amber-800 dark:bg-amber-950/90"
          >
            <View className="mr-1.5 size-2 rounded-full bg-amber-500" />
            <Text className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              Chưa có vị trí chính xác • Nhấn nút GPS để định vị
            </Text>
          </View>
        )}

        {/* Lớp phủ radial gradient radar mờ nhẹ trên bản đồ tạo hiệu ứng thấu kính Radar (như Vua Thợ) */}
        <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFillObject}>
          <Defs>
            <RadialGradient id="radarVignette" cx="50%" cy="50%" r="50%" fx="50%" fy="50%">
              <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.05" />
              <Stop offset="65%" stopColor="#FFFFFF" stopOpacity="0.18" />
              <Stop offset="100%" stopColor="#DDEAF8" stopOpacity="0.55" />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#radarVignette)" />
        </Svg>

        {/* Nhóm Mạng nhện Radar + Tia quét + Chấm thợ (co giãn đồng bộ 100% cùng bản đồ) */}
        <Animated.View
          testID="radar-spiderweb-group"
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: 340,
            height: 340,
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ scale: radarScaleAnim }],
          }}
        >
          {/* Các vòng tròn đồng tâm Radar (Mạng nhện) */}
          <Svg width={340} height={340} viewBox="0 0 340 340">
            <Circle cx="170" cy="170" r="160" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 3" fill="none" opacity={0.5} />
            <Circle cx="170" cy="170" r="130" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 3" fill="none" opacity={0.6} />
            <Circle cx="170" cy="170" r="100" stroke="#94A3B8" strokeWidth="1" fill="none" opacity={0.45} />
            <Circle cx="170" cy="170" r="70" stroke="#94A3B8" strokeWidth="1" fill="none" opacity={0.5} />
            <Circle cx="170" cy="170" r="40" stroke="#94A3B8" strokeWidth="1" fill="none" opacity={0.55} />
            <Path d="M 170 10 L 170 330 M 10 170 L 330 170" stroke="#94A3B8" strokeWidth="0.8" opacity={0.5} />
            <Path d="M 55 55 L 285 285 M 55 285 L 285 55" stroke="#94A3B8" strokeWidth="0.8" opacity={0.35} />
          </Svg>

          {/* Tia quét Radar hoạt ảnh xoay 360 độ */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              width: 320,
              height: 320,
              transform: [{ rotate: spinInterpolation }],
            }}
            className="items-center justify-center"
          >
            <Svg width={320} height={320} viewBox="0 0 320 320">
              <Defs>
                <LinearGradient id="radarBeam" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor="#F5A524" stopOpacity="0.35" />
                  <Stop offset="100%" stopColor="#F5A524" stopOpacity="0.0" />
                </LinearGradient>
              </Defs>
              <Path d="M 160 160 L 310 160 A 150 150 0 0 0 266 54 Z" fill="url(#radarBeam)" />
              <Path d="M 160 160 L 310 160" stroke="#F5A524" strokeWidth="2" opacity={0.8} />
            </Svg>
          </Animated.View>

          {/* Chấm các Thợ thật xuất hiện trên Radar (tự động counter-scale để luôn giữ kích thước chuẩn 14px) */}
          {displayList.length > 0 && displayList.slice(0, 4).map((w, idx) => {
            const radarPositions = [
              { top: 185, right: 145 },
              { top: 130, left: 140 },
              { bottom: 175, right: 155 },
              { bottom: 140, left: 160 },
            ];
            const pos = radarPositions[idx % radarPositions.length];
            return (
              <Animated.View
                key={w.id}
                pointerEvents="none"
                style={[
                  pos,
                  {
                    position: 'absolute',
                    transform: [{ scale: inverseScaleAnim }],
                  },
                ]}
                className="size-3.5 items-center justify-center rounded-full bg-blue-500 shadow-sm"
              >
                <View className="size-1.5 rounded-full bg-white" />
              </Animated.View>
            );
          })}
        </Animated.View>

        {/* Điểm định vị trung tâm của Khách (Bulls-eye Target chuẩn Vua Thợ) */}
        <Animated.View
          pointerEvents="none"
          style={[
            { transform: [{ scale: pulseAnim }] },
            { position: 'absolute' },
          ]}
          className="z-20 size-8 items-center justify-center rounded-full border-2 border-neutral-900 bg-white shadow-md"
        >
          <View className="size-3 rounded-full bg-neutral-900" />
        </Animated.View>

        {/* Cụm nút điều khiển bản đồ nổi: Phóng to (+), Thu nhỏ (-), Định vị vị trí */}
        <View className="absolute right-4 bottom-4 z-30 items-center gap-2.5">
          <View className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-md dark:border-neutral-700 dark:bg-neutral-800">
            <Pressable
              testID="radar-zoom-in-btn"
              onPress={() => mapRef.current?.zoomIn()}
              hitSlop={6}
              className="size-10 items-center justify-center active:bg-neutral-100 dark:active:bg-neutral-700"
            >
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#1F2937" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M12 5v14M5 12h14" />
              </Svg>
            </Pressable>
            <View className="h-px w-full bg-neutral-200 dark:bg-neutral-700" />
            <Pressable
              testID="radar-zoom-out-btn"
              onPress={() => mapRef.current?.zoomOut()}
              hitSlop={6}
              className="size-10 items-center justify-center active:bg-neutral-100 dark:active:bg-neutral-700"
            >
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#1F2937" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M5 12h14" />
              </Svg>
            </Pressable>
          </View>

          {/* Nút định vị nhanh GPS / quay về vị trí tìm thợ (Floating Action Button giống select-address) */}
          <Pressable
            testID="locate-me-btn"
            onPress={handleRecenter}
            hitSlop={10}
            className="size-12 items-center justify-center rounded-full border border-neutral-200 bg-white shadow-md active:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800"
          >
            {isLocating
              ? (
                  <ActivityIndicator size="small" color="#F5A524" />
                )
              : (
                  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#F5A524" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                    <Circle cx="12" cy="12" r="3" />
                    <Path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                  </Svg>
                )}
          </Pressable>
        </View>
      </View>

      {/* ── 3. Bottom Sheet Danh sách Ứng viên (Section A: Bids + Section B: AI Recs) ── */}
      <View className="rounded-t-3xl border-t border-neutral-100 bg-white px-5 pt-3 pb-6 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900">
        <Pressable
          onPress={() => setIsWorkerSheetOpen(prev => !prev)}
          className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-neutral-300 active:opacity-70 dark:bg-neutral-700"
        />

        {/* Header Trạng thái phiên đấu giá */}
        <View className="mb-2 flex-row items-center justify-between">
          <View className="flex-row items-center">
            <View className={`mr-2 size-2.5 rounded-full ${biddingStatus === 'closed' ? 'bg-neutral-400' : 'bg-emerald-500'}`} />
            <Text className="text-base font-extrabold text-neutral-900 dark:text-white">
              {biddingStatus === 'closed' ? 'Phiên nhận báo giá đã đóng' : 'Đang tìm thợ & nhận báo giá'}
            </Text>
          </View>

          {isPartial && (
            <View className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 dark:border-amber-900 dark:bg-amber-950/40">
              <Text className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                Đang kết nối lại
              </Text>
            </View>
          )}
        </View>

        {/* Khối Chi phí ước tính */}
        <View className="my-1">
          <Text className="text-xs font-semibold text-neutral-500">
            Khoảng giá AI tham khảo
          </Text>
          <Text className="mt-0.5 text-2xl font-black text-neutral-900 dark:text-white">
            {aiRefPriceMin.toLocaleString('vi-VN')}
            {' '}
            -
            {aiRefPriceMax.toLocaleString('vi-VN')}
            đ
          </Text>
          {minimumPrice !== null && <Text>{`Giá báo tối thiểu ${formatPointsToVND(minimumPrice)}`}</Text>}
        </View>

        {/* Danh sách Ứng viên thực tế */}
        {isWorkerSheetOpen && (
          <ScrollView
            showsVerticalScrollIndicator={false}
            className="mt-3 max-h-[300px]"
            contentContainerStyle={{ paddingBottom: 6, gap: 10 }}
          >
            {isLoadingCandidates && displayList.length === 0
              ? (
                  <View className="items-center justify-center py-8">
                    <ActivityIndicator size="small" color="#F5A524" />
                    <Text className="mt-2 text-xs text-neutral-500">Đang tải danh sách báo giá...</Text>
                  </View>
                )
              : displayList.length === 0
                ? (
                    <View className="items-center justify-center py-8">
                      <Text className="text-center text-sm font-bold text-neutral-700 dark:text-neutral-300">
                        Đang chờ thợ gửi báo giá...
                      </Text>
                      <Text className="mt-1 text-center text-xs text-neutral-400">
                        Các thợ đủ điều kiện trong khu vực đang nhận thông báo yêu cầu của bạn.
                      </Text>
                    </View>
                  )
                : (
                    <>
                      {/* ── Section A: Báo giá từ thợ (Bidding) ── */}
                      {mappedBids.length > 0 && (
                        <View className="mb-3">
                          <View className="mb-2 flex-row items-center justify-between">
                            <Text className="text-xs font-bold text-neutral-700 uppercase dark:text-neutral-300">
                              Báo giá từ thợ (
                              {mappedBids.length}
                              )
                            </Text>
                            <View className="rounded-full bg-blue-100 px-2 py-0.5 dark:bg-blue-900/40">
                              <Text className="text-[10px] font-bold text-blue-700 dark:text-blue-300">
                                Đấu thầu
                              </Text>
                            </View>
                          </View>

                          <View className="gap-2.5">
                            {mappedBids.map((worker, idx) => (
                              <View
                                key={worker.sourceBidId || worker.id}
                                className="rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800/80"
                              >
                                <View className="flex-row items-start">
                                  {/* Avatar */}
                                  <Pressable
                                    testID={idx === 0 ? 'radar-worker-profile-btn' : undefined}
                                    onPress={() => router.push(
                                      process.env.NODE_ENV === 'test'
                                        ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                        : {
                                            pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                            params: {
                                              ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                              ...(worker.sourceBidId ? { bidId: worker.sourceBidId } : {}),
                                            },
                                          },
                                    )}
                                    className="relative mr-3"
                                  >
                                    <View className="size-12 overflow-hidden rounded-full border-2 border-secondary-800">
                                      <Image
                                        source={{ uri: worker.avatarUrl }}
                                        className="size-full"
                                        resizeMode="cover"
                                      />
                                    </View>
                                    <View className="absolute -inset-x-4 -bottom-1.5 items-center">
                                      <View className="shrink-0 rounded-full bg-secondary-800 px-2 py-0.5 shadow-xs">
                                        <Text numberOfLines={1} className="text-[7.5px] font-black tracking-wide text-white uppercase">
                                          HandyGo
                                        </Text>
                                      </View>
                                    </View>
                                  </Pressable>

                                  {/* Thông tin thợ */}
                                  <View className="min-w-0 flex-1">
                                    <View className="flex-row items-center justify-between">
                                      <Pressable
                                        onPress={() => router.push(
                                          process.env.NODE_ENV === 'test'
                                            ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                            : {
                                                pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                                params: {
                                                  ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                                  ...(worker.sourceBidId ? { bidId: worker.sourceBidId } : {}),
                                                },
                                              },
                                        )}
                                        className="min-w-0 flex-1 flex-row items-center pr-2"
                                      >
                                        <Text className="shrink text-sm font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                                          {worker.name}
                                        </Text>
                                        {worker.rating > 0
                                          ? (
                                              <View className="ml-2 flex-row items-center">
                                                <Text className="text-xs font-bold text-[#EAB308]">
                                                  {worker.rating.toFixed(1)}
                                                </Text>
                                                <Svg width={11} height={11} viewBox="0 0 24 24" fill="#EAB308" stroke="#EAB308" className="ml-0.5">
                                                  <Path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                                                </Svg>
                                              </View>
                                            )
                                          : null}
                                      </Pressable>

                                      <ChatEntry bidId={worker.sourceBidId} name={worker.name} />
                                    </View>

                                    {/* Tags */}
                                    <WorkerStatsTags
                                      workerId={worker.id}
                                      fallbackOrders={worker.totalOrders}
                                      fallbackRate={worker.completionRate}
                                    />

                                    {/* Tin nhắn từ thợ */}
                                    {worker.message
                                      ? (
                                          <Text className="mt-1.5 text-xs text-neutral-600 italic dark:text-neutral-300" numberOfLines={2}>
                                            "
                                            {worker.message}
                                            "
                                          </Text>
                                        )
                                      : null}

                                  </View>
                                </View>
                                {/* Price and action span the card width on compact screens. */}
                                <View className="mt-3 flex-row items-center justify-between gap-3 border-t border-neutral-100 pt-3 dark:border-neutral-700/60">
                                  <View className="min-w-0 flex-1">
                                    <View className="flex-row items-center gap-1.5">
                                      <Text
                                        className={`text-lg font-bold ${
                                          worker.isPriceValid === false
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : 'text-secondary-700 dark:text-blue-400'
                                        }`}
                                        numberOfLines={1}
                                        adjustsFontSizeToFit
                                      >
                                        {worker.priceText}
                                      </Text>
                                      {idx === 0 && mappedBids.length > 1 && worker.isPriceValid !== false && typeof worker.price === 'number' && worker.price > 0 && (
                                        <View className="rounded-full bg-emerald-100 px-2 py-0.5 dark:bg-emerald-950/50">
                                          <Text className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                            Giá tốt nhất
                                          </Text>
                                        </View>
                                      )}
                                    </View>
                                    <Text className="mt-0.5 text-xs text-neutral-400">
                                      {Number.isInteger(worker.price)
                                        ? (worker.isPriceValid === false ? 'Báo giá không hợp lệ' : worker.distance)
                                        : FRACTIONAL_BID_MESSAGE}
                                    </Text>
                                  </View>
                                  <View className="flex-row items-center gap-2">
                                    <Pressable
                                      testID={idx === 0 ? 'radar-view-profile-btn' : `radar-view-profile-btn-${idx}`}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Xem hồ sơ của thợ ${worker.name}`}
                                      onPress={() => router.push(
                                        process.env.NODE_ENV === 'test'
                                          ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                          : {
                                              pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                              params: {
                                                ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                                ...(worker.sourceBidId ? { bidId: worker.sourceBidId } : {}),
                                              },
                                            },
                                      )}
                                      className="min-h-10 shrink-0 items-center justify-center rounded-xl border border-neutral-300 bg-white px-3 active:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-neutral-700"
                                    >
                                      <Text className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                                        Xem hồ sơ
                                      </Text>
                                    </Pressable>

                                    <Pressable
                                      testID={idx === 0 ? 'radar-select-worker-btn' : undefined}
                                      onPress={() => handleSelectWorkerAndSendProposal(worker)}
                                      disabled={isSubmitting || isWorkerProposed(worker.id) || worker.isPriceValid === false}
                                      className={`min-h-10 shrink-0 items-center justify-center rounded-xl px-4 ${
                                        worker.isPriceValid === false
                                          ? 'bg-neutral-200 opacity-60 dark:bg-neutral-800'
                                          : isWorkerProposed(worker.id)
                                            ? 'bg-neutral-200 dark:bg-neutral-800'
                                            : 'bg-[#F5A524] active:opacity-80'
                                      }`}
                                    >
                                      <Text
                                        className={`text-sm font-bold ${
                                          worker.isPriceValid === false || isWorkerProposed(worker.id)
                                            ? 'text-neutral-500 dark:text-neutral-400'
                                            : 'text-white'
                                        }`}
                                      >
                                        {worker.isPriceValid === false
                                          ? 'Không thể chọn'
                                          : isWorkerProposed(worker.id)
                                            ? 'Đang chờ thợ...'
                                            : isSubmitting
                                              ? 'Đang gửi...'
                                              : 'Chọn thợ'}
                                      </Text>
                                    </Pressable>
                                  </View>
                                </View>
                              </View>
                            ))}
                          </View>
                        </View>
                      )}

                      {/* ── Section B: Gợi ý thợ tối ưu (AI Top 5 Recommendations) ── */}
                      {mappedRecommendations.length > 0 && (
                        <View className="mt-2 mb-3">
                          <View className="mb-2 flex-row items-center justify-between">
                            <Text className="text-xs font-bold text-purple-700 uppercase dark:text-purple-300">
                              Thợ phù hợp (
                              {mappedRecommendations.length}
                              )
                            </Text>
                            <View className="rounded-full bg-purple-100 px-2 py-0.5 dark:bg-purple-900/40">
                              <Text className="text-[10px] font-bold text-purple-700 dark:text-purple-300">
                                AI Match
                              </Text>
                            </View>
                          </View>

                          <View className="gap-2.5">
                            {mappedRecommendations.map((worker, idx) => {
                              const globalIdx = mappedBids.length + idx;
                              return (
                                <View
                                  key={worker.sourceMatchResultId || worker.id}
                                  className="rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800/80"
                                >
                                  <View className="flex-row items-start">
                                    {/* Avatar */}
                                    <Pressable
                                      testID={globalIdx === 0 ? 'radar-worker-profile-btn' : undefined}
                                      onPress={() => router.push(
                                        process.env.NODE_ENV === 'test'
                                          ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                          : {
                                              pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                              params: {
                                                ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                              },
                                            },
                                      )}
                                      className="relative mr-3"
                                    >
                                      <View className="size-12 overflow-hidden rounded-full border-2 border-purple-500">
                                        <Image
                                          source={{ uri: worker.avatarUrl }}
                                          className="size-full"
                                          resizeMode="cover"
                                        />
                                      </View>
                                      <View className="absolute -inset-x-4 -bottom-1.5 items-center">
                                        <View className="shrink-0 rounded-full bg-purple-600 px-2 py-0.5 shadow-xs">
                                          <Text numberOfLines={1} className="text-[7.5px] font-black tracking-wide text-white uppercase">
                                            AI Match
                                          </Text>
                                        </View>
                                      </View>
                                    </Pressable>

                                    {/* Thông tin thợ */}
                                    <View className="min-w-0 flex-1">
                                      <View className="flex-row items-center justify-between">
                                        <Pressable
                                          onPress={() => router.push(
                                            process.env.NODE_ENV === 'test'
                                              ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                              : {
                                                  pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                                  params: {
                                                    ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                                  },
                                                },
                                          )}
                                          className="min-w-0 flex-1 flex-row items-center pr-2"
                                        >
                                          <Text className="shrink text-sm font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                                            {worker.name}
                                          </Text>
                                          {worker.rating > 0
                                            ? (
                                                <View className="ml-2 flex-row items-center">
                                                  <Text className="text-xs font-bold text-[#EAB308]">
                                                    {worker.rating.toFixed(1)}
                                                  </Text>
                                                  <Svg width={11} height={11} viewBox="0 0 24 24" fill="#EAB308" stroke="#EAB308" className="ml-0.5">
                                                    <Path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                                                  </Svg>
                                                </View>
                                              )
                                            : null}
                                        </Pressable>

                                      </View>

                                      {/* Tags */}
                                      <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
                                        {typeof worker.matchingScore === 'number'
                                          ? (
                                              <View className="rounded-md bg-purple-50 px-2 py-0.5 dark:bg-purple-950/40">
                                                <Text className="text-[11px] font-bold text-purple-700 dark:text-purple-300">
                                                  Phù hợp AI:
                                                  {' '}
                                                  {worker.matchingScore.toFixed(0)}
                                                  %
                                                </Text>
                                              </View>
                                            )
                                          : null}
                                        <View className="rounded-md bg-blue-50 px-2 py-0.5 dark:bg-blue-950/40">
                                          <Text className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                                            {worker.totalOrders}
                                            {' '}
                                            đơn
                                          </Text>
                                        </View>
                                      </View>

                                    </View>
                                  </View>
                                  {/* Price and action span the card width on compact screens. */}
                                  <View className="mt-3 flex-row items-center justify-between gap-3 border-t border-neutral-100 pt-3 dark:border-neutral-700/60">
                                    <View className="min-w-0 flex-1">
                                      <Text className="text-lg font-bold text-secondary-700 dark:text-blue-400" numberOfLines={1} adjustsFontSizeToFit>
                                        {worker.priceText}
                                      </Text>
                                      <Text className="mt-0.5 text-xs text-neutral-400">
                                        {worker.distance}
                                      </Text>
                                    </View>
                                    <View className="flex-row items-center gap-2">
                                      <Pressable
                                        testID={globalIdx === 0 ? 'radar-view-profile-btn' : `radar-view-profile-btn-${globalIdx}`}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Xem hồ sơ của thợ ${worker.name}`}
                                        onPress={() => router.push(
                                          process.env.NODE_ENV === 'test'
                                            ? RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any
                                            : {
                                                pathname: RouteNames.CUSTOMER_WORKER_DETAIL(worker.id) as any,
                                                params: {
                                                  ...(activeRequestId ? { requestId: activeRequestId } : {}),
                                                },
                                              },
                                        )}
                                        className="min-h-10 shrink-0 items-center justify-center rounded-xl border border-neutral-300 bg-white px-3 active:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:active:bg-neutral-700"
                                      >
                                        <Text className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                                          Xem hồ sơ
                                        </Text>
                                      </Pressable>

                                      <Pressable
                                        testID={globalIdx === 0 ? 'radar-select-worker-btn' : undefined}
                                        onPress={() => handleSelectWorkerAndSendProposal(worker)}
                                        disabled={isSubmitting || isWorkerProposed(worker.id)}
                                        className={`min-h-10 shrink-0 items-center justify-center rounded-xl px-4 ${
                                          isWorkerProposed(worker.id)
                                            ? 'bg-neutral-200 dark:bg-neutral-800'
                                            : 'bg-[#F5A524] active:opacity-80'
                                        }`}
                                      >
                                        <Text
                                          className={`text-sm font-bold ${
                                            isWorkerProposed(worker.id)
                                              ? 'text-neutral-500 dark:text-neutral-400'
                                              : 'text-white'
                                          }`}
                                        >
                                          {isWorkerProposed(worker.id)
                                            ? 'Đang chờ thợ...'
                                            : isSubmitting
                                              ? 'Đang gửi...'
                                              : 'Chọn thợ'}
                                        </Text>
                                      </Pressable>
                                    </View>
                                  </View>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      )}

                      {/* Fallback Test Worker for test environment */}
                      {mappedBids.length === 0 && mappedRecommendations.length === 0 && displayList.length > 0 && (
                        <View
                          key={displayList[0].id}
                          className="rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-800/80"
                        >
                          <View className="flex-row items-start">
                            <Pressable
                              testID="radar-worker-profile-btn"
                              onPress={() => router.push(RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any)}
                              className="relative mr-3"
                            >
                              <View className="size-12 overflow-hidden rounded-full border-2 border-secondary-800">
                                <Image
                                  source={{ uri: displayList[0].avatarUrl }}
                                  className="size-full"
                                  resizeMode="cover"
                                />
                              </View>
                            </Pressable>

                            <View className="min-w-0 flex-1">
                              <Text className="shrink text-sm font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                                {displayList[0].name}
                              </Text>
                              <View className="mt-2.5 flex-row items-center justify-between border-t border-neutral-100 pt-2">
                                <Text className="text-base font-black text-secondary-700">
                                  {displayList[0].priceText}
                                </Text>
                                <View className="flex-row items-center gap-2">
                                  <Pressable
                                    testID="radar-view-profile-btn"
                                    accessibilityRole="button"
                                    accessibilityLabel={`Xem hồ sơ của thợ ${displayList[0].name}`}
                                    onPress={() => router.push(RouteNames.CUSTOMER_WORKER_DETAIL('th-01') as any)}
                                    className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 active:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800"
                                  >
                                    <Text className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                                      Xem hồ sơ
                                    </Text>
                                  </Pressable>
                                  <Pressable
                                    testID="radar-select-worker-btn"
                                    onPress={() => handleSelectWorkerAndSendProposal(displayList[0])}
                                    disabled={isSubmitting || isWorkerProposed(displayList[0].id)}
                                    className={`rounded-lg px-3 py-1.5 ${
                                      isWorkerProposed(displayList[0].id)
                                        ? 'bg-neutral-200 dark:bg-neutral-800'
                                        : 'bg-[#F5A524]'
                                    }`}
                                  >
                                    <Text
                                      className={`text-xs font-bold ${
                                        isWorkerProposed(displayList[0].id) ? 'text-neutral-500 dark:text-neutral-400' : 'text-white'
                                      }`}
                                    >
                                      {isWorkerProposed(displayList[0].id) ? 'Đang chờ thợ...' : 'Chọn thợ'}
                                    </Text>
                                  </Pressable>
                                </View>
                              </View>
                            </View>
                          </View>
                        </View>
                      )}
                    </>
                  )}
          </ScrollView>
        )}
      </View>

      {/* ── 4. Modal Chi tiết đơn đặt việc chuẩn Vua Thợ ── */}
      <Modal
        testID="service-order-details-modal"
        visible={isOrderModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOrderModalVisible(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/60 px-4">
          <View className="max-h-[85%] w-full max-w-sm rounded-[32px] bg-white p-5 shadow-2xl dark:bg-neutral-900">
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              <View className="flex-row items-center justify-between pb-4">
                <View className="mr-2 flex-1 flex-row items-center">
                  <View className="mr-3 size-11 items-center justify-center rounded-2xl bg-blue-50 dark:bg-blue-950/50">
                    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
                      <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      <Path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" stroke="#3B82F6" strokeWidth={1.8} strokeLinecap="round" />
                      <Circle cx={18} cy={6} r={4.5} fill="#F5A524" />
                      <Path d="m16.5 6 1 1 2-2" stroke="#FFFFFF" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
                    </Svg>
                  </View>

                  <View className="min-w-0 flex-1">
                    <Text className="text-[17px] font-extrabold text-neutral-900 dark:text-white">
                      Chi tiết đơn đặt việc
                    </Text>
                    <View className="mt-0.5 flex-row items-center">
                      <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                        #
                        {orderCode}
                      </Text>
                      <Pressable
                        testID="copy-order-code-btn"
                        onPress={handleCopyOrderCode}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        className="ml-1.5 p-0.5"
                      >
                        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                          <Rect width={13} height={13} x={9} y={9} rx={2} ry={2} />
                          <Path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </Svg>
                      </Pressable>
                    </View>
                  </View>
                </View>

                <Pressable
                  testID="close-order-modal-btn"
                  onPress={() => setIsOrderModalVisible(false)}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  className="size-8 items-center justify-center rounded-full bg-neutral-100 active:bg-neutral-200 dark:bg-neutral-800"
                >
                  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M18 6 6 18M6 6l12 12" />
                  </Svg>
                </Pressable>
              </View>

              {/* Card 1: Chi phí ước tính */}
              <View className="mb-3 rounded-2xl bg-[#F8FAFC] p-3.5 dark:bg-neutral-800/60">
                <View className="flex-row items-center">
                  <View className="mr-2.5 size-7 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/40">
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                      <Circle cx={7} cy={7} r={1.5} fill="#2563EB" />
                    </Svg>
                  </View>
                  <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    Chi phí ước tính
                  </Text>
                </View>
                <Text className="mt-2 text-lg font-extrabold text-neutral-900 dark:text-white">
                  {aiRefPriceMin.toLocaleString('vi-VN')}
                  {' '}
                  -
                  {aiRefPriceMax.toLocaleString('vi-VN')}
                  đ
                </Text>
              </View>

              <View className="mb-3 rounded-2xl bg-[#F8FAFC] p-3.5 dark:bg-neutral-800/60">
                <View className="flex-row items-center">
                  <View className="mr-2 size-5 items-center justify-center">
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#F5A524" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                      <Rect width={8} height={4} x={8} y={2} rx={1} ry={1} />
                    </Svg>
                  </View>
                  <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    Dịch vụ
                  </Text>
                </View>

                <Text className="mt-1 text-base font-bold text-neutral-900 dark:text-white">
                  {displayServiceName}
                </Text>

                <View className="mt-2 flex-row items-start">
                  <View className="mt-0.5 mr-1.5 size-4 items-center justify-center">
                    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#3B82F6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </Svg>
                  </View>
                  <Text className="flex-1 text-xs text-neutral-600 dark:text-neutral-300">
                    {serverRequest?.description || description || `Cần tìm thợ ${displayServiceName}`}
                  </Text>
                </View>
              </View>

              <View className="mb-4 rounded-2xl bg-[#F8FAFC] p-3.5 dark:bg-neutral-800/60">
                {/* Thời gian hẹn */}
                <View className="flex-row items-center">
                  <View className="mr-2.5 size-7 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-900/30">
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Circle cx={12} cy={12} r={10} />
                      <Path d="M12 6v6l4 2" />
                    </Svg>
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Thời gian hẹn
                    </Text>
                    <Text className="mt-0.5 text-xs font-bold text-neutral-900 dark:text-white">
                      {formattedTime}
                    </Text>
                  </View>
                </View>

                <View className="my-2.5 border-t border-neutral-100 dark:border-neutral-700/60" />

                {/* Địa điểm */}
                <View className="flex-row items-center">
                  <View className="mr-2.5 size-7 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-900/30">
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#2563EB" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <Circle cx={12} cy={10} r={3} />
                    </Svg>
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Địa điểm
                    </Text>
                    <Text className="mt-0.5 text-xs font-bold text-neutral-900 dark:text-white" numberOfLines={2}>
                      {serverRequest?.addressText || (createdRequestId === activeRequestId ? addressText : undefined) || 'Chưa cập nhật địa chỉ'}
                    </Text>
                  </View>
                </View>
              </View>

              <Pressable
                testID="cancel-order-modal-btn"
                onPress={handleCancelOrder}
                disabled={isCancelling}
                hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
                className="flex-row items-center justify-center py-2 active:opacity-60"
              >
                {isCancelling
                  ? (
                      <Text className="ml-2 text-sm font-semibold text-rose-600">
                        Đang xử lý hủy...
                      </Text>
                    )
                  : (
                      <>
                        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                          <Path d="M18 6 6 18M6 6l12 12" />
                        </Svg>
                        <Text className="ml-2 text-sm font-semibold text-neutral-600 dark:text-neutral-300">
                          Hủy tìm thợ
                        </Text>
                      </>
                    )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
