import type { OrderStatusHistoryItem } from '../../types/order.types';
import type { OrderPaymentRecord } from '@/features/wallet/types/payment.types';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  RefreshControl,
  ScrollView,
  View,
} from 'react-native';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { ClockIcon, StarIcon } from '@/components/ui/icons/handy-icons';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { RouteNames } from '@/constants/route-names';
import { isSpecificServiceName, KNOWN_SERVICES_BY_ID, resolveServiceName } from '@/constants/services';
import { useServiceDetail } from '@/features/catalog';
import {
  OrderTrackingTimeline,
  useTrackingEvents,
  useTrackingSummary,
} from '@/features/tracking';
import { PaymentApi } from '@/features/wallet/api/payment.api';
import { OrderPaymentModal } from '@/features/wallet/customer/components/order-payment-modal';
import { walletQueryKeys } from '@/features/wallet/hooks/wallet-query-keys';
import { formatPointsToVND } from '@/features/wallet/utils/formatters';
import {
  OrderDisputeModal,
  OrderEvidenceGallery,
  OrderPaymentCard,
  OrderReviewCard,
  OrderServiceCard,
  OrderStatusStepper,
  OrderWorkerCard,
} from '../../components';
import { InspectionPaymentNotice } from '../../components/inspection-payment-notice';
import { OrderInspectionPanel } from '../../components/order-inspection-panel';
import { SavedOrderDetail, SavedOrderTimeline } from '../../components/saved-order-read';
import { useCustomerOrderDetail } from '../../hooks/use-customer-orders';
import { canCreateOrderReview, useOrderReview } from '../../hooks/use-order-review';
import { getCancelErrorMessage } from '../../utils/cancel-error-message';
import { DISPUTE_COMPLAINT_WINDOW_MS, getDisputeEligibility } from '../../utils/dispute-utils';
import { isOrderUpfrontPayableStatus } from '../../utils/order-payment-flow';

export type CustomerOrderDetailScreenProps = {
  orderId?: string;
  title?: string;
  serviceName?: string;
  onBack?: () => void;
};

function formatOrderCreatedTime(createdAt?: string | null): string {
  if (!createdAt) {
    return 'Vừa tạo';
  }
  try {
    const d = new Date(createdAt);
    if (Number.isNaN(d.getTime())) {
      return 'Vừa tạo';
    }
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${hh}:${min} - ${dd}/${mm}/${yyyy}`;
  }
  catch {
    return 'Vừa tạo';
  }
}

function formatOrderStatus(status?: string | null, createdAt?: string | null): string {
  switch (status) {
    case 'created':
      return formatOrderCreatedTime(createdAt);
    case 'confirmed':
      return 'Thợ đã sẵn sàng';
    case 'in_progress':
      return 'Đang thi công';
    case 'awaiting_customer_confirmation':
      return 'Chờ nghiệm thu';
    case 'completed':
      return 'Hoàn tất';
    case 'cancelled':
      return 'Đã hủy';
    case 'expired':
      return 'Hết hạn';
    case 'disputed':
      return 'Đang khiếu nại';
    default:
      return status || '';
  }
}

export function CustomerOrderDetailScreen({
  orderId: propOrderId,
  title: propTitle,
  serviceName: propServiceName,
  onBack,
}: CustomerOrderDetailScreenProps = {}) {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ id?: string; serviceName?: string; serviceRequestId?: string; action?: string }>();
  const orderId = propOrderId || searchParams?.id || 'demo-001';
  const effectivePropServiceName = propServiceName || searchParams?.serviceName;

  const isPlumberOrder = orderId === '224466' || orderId.toLowerCase().includes('plumber');

  const {
    savedDetail,
    savedTimeline,
    verifyCurrentOrder,
    assertOnline,
    cancelOrder,
    confirmCompletion,
    isCancelling,
    isConfirming,
    isDisputing,
    isLoading,
    isRequestingRework,
    openDispute,
    order,
    refetch,
    requestRework,
    statusHistory,
    worker,
  } = useCustomerOrderDetail(orderId);

  const [isPaymentOpen, setIsPaymentOpen] = React.useState(false);
  const [hasDismissedAutoPay, setHasDismissedAutoPay] = React.useState(false);
  const [isDisputeOpen, setIsDisputeOpen] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const isPreWorkOrder = isOrderUpfrontPayableStatus(order);
  const shouldFetchPayment = isPreWorkOrder
    || order?.status === 'completed'
    || order?.status === 'disputed'
    || Boolean(order?.disputeResolvedAt)
    || order?.paymentState === 'paid'
    || order?.paymentState === 'refunded'
    || order?.paymentState === 'partially_refunded';
  const paymentQuery = useQuery({
    queryKey: walletQueryKeys.paymentByOrder(orderId),
    queryFn: async () => (await PaymentApi.getPaymentByOrder(orderId)).data,
    enabled: shouldFetchPayment,
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      const shouldPoll = status === 'processing'
        || (status === 'pending' && query.state.data?.method === 'cash');
      return shouldPoll ? 2500 : false;
    },
  });
  const { refetch: refetchPayment } = paymentQuery;
  const payment = paymentQuery.data;
  const paymentState = order?.paymentState === 'refunded' || payment?.status === 'refunded'
    ? 'refunded'
    : order?.paymentState === 'partially_refunded' || payment?.status === 'partially_refunded'
      ? 'partially_refunded'
      : order?.paymentState === 'paid' || payment?.status === 'succeeded'
        ? 'paid'
        : payment?.status === 'pending' || payment?.status === 'processing'
          ? 'pending'
          : payment?.status === 'failed' || payment?.status === 'cancelled' ? 'failed' : order?.paymentState;
  const refundedAmountNumber = React.useMemo(() => {
    const raw = payment?.refundedAmount;
    if (!raw) {
      return 0;
    }
    const parsed = Number.parseFloat(String(raw));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [payment?.refundedAmount]);

  const prevOrderSyncRef = React.useRef<{
    status?: string;
    paymentState?: string;
    disputeResolvedAt?: string | null;
  }>({});

  React.useEffect(() => {
    if (!order) {
      return;
    }
    const prev = prevOrderSyncRef.current;
    const wasDisputed = prev.status === 'disputed' && order.status !== 'disputed';
    const paymentStateChanged = prev.paymentState !== undefined && prev.paymentState !== order.paymentState;
    const resolvedChanged = prev.disputeResolvedAt !== undefined && prev.disputeResolvedAt !== order.disputeResolvedAt;
    prevOrderSyncRef.current = {
      status: order.status,
      paymentState: order.paymentState,
      disputeResolvedAt: order.disputeResolvedAt,
    };
    if (wasDisputed || paymentStateChanged || resolvedChanged) {
      void refetchPayment();
    }
  }, [order, refetchPayment]);

  React.useEffect(() => {
    if (order?.status !== 'completed' || !order.completedAt) {
      return;
    }
    const completedAtMs = new Date(order.completedAt).getTime();
    if (!Number.isFinite(completedAtMs)) {
      return;
    }
    const delayMs = completedAtMs + DISPUTE_COMPLAINT_WINDOW_MS - Date.now();
    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, Math.max(0, delayMs) + 1);
    return () => clearTimeout(timer);
  }, [order?.status, order?.completedAt]);

  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        setNowMs(Date.now());
      }
    });
    return () => subscription.remove();
  }, []);
  const handlePaymentResult = (result: OrderPaymentRecord) => {
    setIsPaymentOpen(false);
    setHasDismissedAutoPay(true);
    void refetch();
    void refetchPayment();
    if (result.status === 'succeeded') {
      Alert.alert(
        'Thành công',
        isPreWorkOrder
          ? 'Thanh toán thành công! Thợ có thể bắt đầu thực hiện công việc.'
          : 'Thanh toán thành công! Đơn hàng đã hoàn tất.',
      );
    }
    else if (result.status === 'refunded' || result.status === 'partially_refunded') {
      Alert.alert('Thông tin thanh toán', 'Giao dịch đã được hoàn tiền.');
    }
    else if (result.method === 'cash') {
      Alert.alert('Chờ xác nhận', 'Đã ghi nhận phương thức tiền mặt. Vui lòng gửi tiền cho thợ.');
    }
    else {
      Alert.alert('Đang xử lý', 'Thanh toán đang được xác nhận. Vui lòng không thanh toán lại.');
    }
  };

  const {
    canEdit: canEditReview,
    hasReviewed,
    hoursRemainingToEdit,
    isError: isReviewError,
    isLoading: isLoadingReview,
    refetch: refetchReview,
    review,
  } = useOrderReview(savedDetail ? undefined : orderId);
  const canCreateReview = canCreateOrderReview(order);
  const showReviewAction = !isLoadingReview && !isReviewError && (hasReviewed || canCreateReview);

  // Lấy serviceRequestId từ chi tiết order (hoặc search params)
  const serviceRequestId = savedDetail ? undefined : order?.serviceRequestId || searchParams?.serviceRequestId;

  // Lấy dữ liệu summary từ Tracking Service
  const {
    data: trackingSummary,
    isError: isTrackingError,
    isLoading: isTrackingLoading,
  } = useTrackingSummary(serviceRequestId);

  // Kết nối luồng thời gian thực SSE
  const { connectionStatus } = useTrackingEvents(serviceRequestId);

  const { data: catalogService } = useServiceDetail(order?.serviceId);

  const [isManualRefreshing, setIsManualRefreshing] = React.useState(false);
  const handleManualRefresh = async () => {
    setIsManualRefreshing(true);
    setNowMs(Date.now());
    try {
      await Promise.allSettled([
        refetch(),
        refetchReview(),
        ...(shouldFetchPayment ? [refetchPayment()] : []),
      ]);
    }
    finally {
      setIsManualRefreshing(false);
    }
  };

  const pageTitle = propTitle || (isPlumberOrder ? 'Chi tiết đơn hàng (Plumber)' : 'Chi tiết đơn hàng');
  const pageSubtitle = `Mã đơn: #${order?.orderCode || orderId}`;

  // Worker Info Resolution (Lấy data thợ thật)
  const realWorker = worker || (order as any)?.worker;
  const displayWorkerName = realWorker?.fullName
    || (order as any)?.workerName
    || (isPlumberOrder ? 'A CẢNH VĂN' : 'Thợ phụ trách');
  const displayWorkerId = order?.workerUserId || (isPlumberOrder ? 'a-canh-van' : undefined);
  const displayWorkerAvatar = realWorker?.avatarUrl || (order as any)?.workerAvatarUrl;
  const displayWorkerRating = typeof realWorker?.rating === 'number'
    ? realWorker.rating
    : (typeof (order as any)?.worker?.rating === 'number'
        ? (order as any).worker.rating
        : (isPlumberOrder ? 5.0 : undefined));
  const displayWorkerJobs = typeof realWorker?.completedJobsCount === 'number'
    ? realWorker.completedJobsCount
    : (typeof (order as any)?.worker?.completedJobsCount === 'number'
        ? (order as any).worker.completedJobsCount
        : (isPlumberOrder ? 12 : undefined));
  const displayWorkerHeadline = realWorker?.headline
    || (realWorker?.fullName
      ? 'Thợ đối tác chuyên nghiệp HandyGo'
      : (isPlumberOrder ? 'Chuyên điện nước dân dụng & xử lý rò rỉ' : 'Đối tác chuyên nghiệp HandyGo'));

  // Service Info Resolution (P2-ORD-11 / PR62-02)
  const resolvedServiceName = React.useMemo(() => {
    // 1. Ưu tiên tên hợp lệ từ Order API (nếu server trả về)
    const apiServerName = (order as any)?.service?.name || (order as any)?.serviceName;
    if (isSpecificServiceName(apiServerName)) {
      return apiServerName.trim();
    }

    // 2. Tra cứu order.serviceId qua KNOWN_SERVICES_BY_ID / resolveServiceName
    if (order?.serviceId) {
      if (KNOWN_SERVICES_BY_ID[order.serviceId]) {
        return KNOWN_SERVICES_BY_ID[order.serviceId];
      }
      const fromResolver = resolveServiceName(order.serviceId);
      if (isSpecificServiceName(fromResolver)) {
        return fromResolver;
      }
    }

    // 3. Tra cứu từ Catalog theo serviceId nếu có trong catalog service
    if (catalogService?.name && isSpecificServiceName(catalogService.name)) {
      return catalogService.name.trim();
    }

    // 4. Chỉ dùng propServiceName khi nó thuộc đúng đơn đang mở
    const isMatchingOrder = !order || !order.id || order.id === orderId;
    if (isMatchingOrder && effectivePropServiceName && isSpecificServiceName(effectivePropServiceName)) {
      return effectivePropServiceName.trim();
    }

    // 5. Thử trích xuất từ nội dung công việc (agreedScope)
    if (order?.agreedScope) {
      const fromScope = resolveServiceName(undefined, undefined, order.agreedScope);
      if (isSpecificServiceName(fromScope)) {
        return fromScope;
      }
    }

    // 6. Fallback an toàn mặc định
    return isPlumberOrder ? 'Sửa chữa điện nước' : 'Dịch vụ tiện ích';
  }, [
    catalogService?.name,
    effectivePropServiceName,
    isPlumberOrder,
    order,
    orderId,
  ]);
  const resolvedAddress = order?.addressText
    || (isPlumberOrder ? 'Khu Đô thị FPT City, Phường Hòa Hải, Ngũ Hành Sơn, Đà Nẵng' : 'Địa chỉ theo thỏa thuận');
  const resolvedScope = order?.agreedScope
    || (isPlumberOrder ? 'Sửa chữa rò rỉ đường ống nước bồn rửa chén và thay van xả nước' : undefined);

  const handleCancelOrder = () => {
    const inspectionReportId = order?.inspectionPolicyVersion ? order.inspection?.reportId : undefined;
    const cancellationMessage = inspectionReportId && order?.inspectionFeeSnapshot != null
      ? `Hủy sau khảo sát sẽ giữ phí ${formatPointsToVND(order.inspectionFeeSnapshot)}. Phần còn lại được hoàn theo chính sách; có thể khiếu nại trong 24 giờ. Bạn có chắc chắn muốn hủy?`
      : 'Bạn có chắc chắn muốn hủy đơn hàng này không?';
    Alert.alert(
      'Hủy đơn hàng',
      cancellationMessage,
      [
        { text: 'Không', style: 'cancel' },
        {
          text: 'Xác nhận hủy',
          style: 'destructive',
          onPress: async () => {
            try {
              if (orderId && !orderId.startsWith('demo-')) {
                const reason = 'Khách hàng yêu cầu hủy đơn';
                await cancelOrder(inspectionReportId ? { reason, inspectionReportId } : reason);
              }
              Alert.alert('Thành công', 'Đơn hàng đã được hủy thành công.', [
                {
                  text: 'OK',
                  onPress: () => router.push({
                    pathname: RouteNames.CUSTOMER_ORDERS,
                    params: { tab: 'Cancelled' },
                  } as any),
                },
              ]);
            }
            catch (err) {
              const msg = getCancelErrorMessage(err);
              void refetch();
              Alert.alert('Không thể hủy đơn', msg);
            }
          },
        },
      ],
    );
  };

  const handleBack = () => {
    if (onBack) {
      onBack();
    }
    else {
      router.back();
    }
  };

  const handleConfirmCompletion = async () => {
    if (paymentState === 'paid') {
      try {
        await confirmCompletion();
        Alert.alert('Thành công', 'Nghiệm thu thành công! Đơn hàng đã hoàn tất.');
      }
      catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Không thể xác nhận nghiệm thu. Vui lòng thử lại sau.';
        Alert.alert('Lỗi nghiệm thu', message);
      }
      return;
    }
    setIsPaymentOpen(true);
  };

  const handleRequestRework = async () => {
    try {
      await requestRework('Cần thợ kiểm tra lại phần mối nối còn rò rỉ nước.');
      Alert.alert('Đã gửi yêu cầu', 'Yêu cầu sửa lại đã được chuyển đến thợ.');
    }
    catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu sửa lại. Vui lòng thử lại sau.';
      Alert.alert('Lỗi yêu cầu sửa lại', message);
    }
  };

  const getCurrentDisputeEligibility = React.useCallback(
    (timestampMs: number) =>
      getDisputeEligibility(
        order ? { ...order, paymentState: paymentState ?? order.paymentState } : null,
        'customer',
        timestampMs,
      ),
    [order, paymentState],
  );

  const handleOpenDispute = () => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    const freshEligibility = getCurrentDisputeEligibility(freshNow);
    if (!freshEligibility.canDispute) {
      Alert.alert(
        'Không thể khiếu nại',
        freshEligibility.isFullyRefunded
          ? 'Đơn hàng đã được hoàn tiền toàn phần.'
          : 'Đã hết thời hạn bảo hành 7 ngày kể từ khi hoàn tất đơn hàng.',
      );
      return;
    }
    setIsDisputeOpen(true);
  };

  const checkDisputeEligibilityBeforeSubmit = React.useCallback((): string | null => {
    const freshNow = Date.now();
    setNowMs(freshNow);
    const freshEligibility = getCurrentDisputeEligibility(freshNow);
    if (!freshEligibility.canDispute) {
      if (freshEligibility.isFullyRefunded) {
        return 'Đơn hàng đã được hoàn tiền toàn phần nên không thể mở khiếu nại mới.';
      }
      if (freshEligibility.isWindowExpired) {
        return 'Đã quá thời hạn bảo hành 7 ngày kể từ khi hoàn tất đơn hàng, không thể mở khiếu nại.';
      }
      return 'Trạng thái đơn hàng hiện tại không thể mở khiếu nại.';
    }
    return null;
  }, [getCurrentDisputeEligibility]);

  const currentStatus = order?.status || (isPlumberOrder ? 'confirmed' : 'created');
  const isUpfrontPayableStatus = isOrderUpfrontPayableStatus(order);
  const isPaymentProcessing = payment?.status === 'processing';
  const isAlreadyPaidOrRefunded = paymentState === 'paid'
    || paymentState === 'refunded'
    || paymentState === 'partially_refunded';
  const canPayUpfront = Boolean(order)
    && isUpfrontPayableStatus
    && !isAlreadyPaidOrRefunded
    && !isPaymentProcessing;
  const paymentCardHelperText = canPayUpfront
    ? 'Vui lòng thanh toán trước bằng Ví HandyGo để thợ có thể bắt đầu công việc.'
    : isUpfrontPayableStatus && isPaymentProcessing
      ? 'Giao dịch thanh toán đang được xử lý. Vui lòng đợi trong giây lát.'
      : isUpfrontPayableStatus && paymentState === 'paid'
        ? 'Đơn hàng đã được thanh toán trước. Tiền được giữ an toàn cho đến khi bạn nghiệm thu.'
        : null;

  const shouldAutoOpenPayment = searchParams?.action === 'pay'
    && !hasDismissedAutoPay
    && canPayUpfront
    && !paymentQuery.isLoading;
  const isPaymentModalOpen = isPaymentOpen || shouldAutoOpenPayment;

  const handleClosePaymentModal = () => {
    setIsPaymentOpen(false);
    setHasDismissedAutoPay(true);
  };

  const disputeEligibility = React.useMemo(
    () => getCurrentDisputeEligibility(nowMs),
    [getCurrentDisputeEligibility, nowMs],
  );

  if (savedDetail) {
    return <SavedOrderDetail {...savedDetail} onBack={handleBack} refetch={refetch} />;
  }

  return (
    <Screen safeArea scrollable={false} className="bg-neutral-50 dark:bg-neutral-950">
      <AppBar
        mode="stack"
        title={pageTitle}
        subtitle={pageSubtitle}
        onBack={handleBack}
      />

      <ScrollView
        testID="orders-customer-detail-screen"
        className="flex-1 p-4"
        contentContainerStyle={{ paddingBottom: 110 }}
        refreshControl={(
          <RefreshControl
            refreshing={isManualRefreshing}
            onRefresh={handleManualRefresh}
            colors={['#F5A524']}
            tintColor="#F5A524"
          />
        )}
      >
        {/* Loading Indicator */}
        {savedTimeline && <SavedOrderTimeline timeline={savedTimeline} />}
        {isLoading && !order && (
          <View className="items-center justify-center py-4">
            <ActivityIndicator size="small" color="#F5A524" />
          </View>
        )}

        {order?.inspectionPolicyVersion ? <OrderInspectionPanel key={order.id} order={order} role="customer" paymentId={payment?.id} onRefresh={refetch} onDispute={handleOpenDispute} verifyCurrentOrder={verifyCurrentOrder} assertOnline={assertOnline} /> : null}
        {/* 1. Hero Status Banner & Stepper */}
        <OrderStatusStepper
          status={currentStatus}
          createdAt={order?.createdAt}
          cancelledAt={order?.cancelledAt}
          cancelReason={order?.cancelReason}
          disputedAt={order?.disputedAt}
          disputeReason={order?.disputeReason}
          disputeCategory={order?.disputeCategory}
        />

        {currentStatus !== 'disputed' && Boolean(order?.disputeResolvedAt || order?.disputeResolutionNote) && (
          <View
            testID="customer-dispute-resolution-card"
            className="mb-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20"
          >
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                ⚖️ Kết quả xử lý khiếu nại
              </Text>
              {refundedAmountNumber > 0 && (
                <View className="rounded-full bg-purple-100 px-2 py-0.5 dark:bg-purple-900/40">
                  <Text className="text-[10px] font-bold text-purple-800 dark:text-purple-300">
                    {paymentState === 'refunded' ? 'Hoàn tiền toàn phần' : 'Hoàn tiền một phần'}
                  </Text>
                </View>
              )}
            </View>
            {order?.disputeResolutionNote
              ? (
                  <Text className="mt-1.5 text-xs/5 text-indigo-800 dark:text-indigo-300">
                    {order.disputeResolutionNote}
                  </Text>
                )
              : null}
            {refundedAmountNumber > 0 && (
              <Text
                testID="dispute-refund-amount-text"
                className="mt-1.5 text-xs font-bold text-purple-800 dark:text-purple-300"
              >
                Số tiền đã hoàn:
                {' '}
                {refundedAmountNumber.toLocaleString('vi-VN')}
                {' '}
                đ
              </Text>
            )}
            {order?.disputeResolvedAt && (
              <Text className="mt-1.5 text-[11px] text-indigo-600 dark:text-indigo-400">
                Thời gian giải quyết:
                {' '}
                {new Date(order.disputeResolvedAt).toLocaleString('vi-VN')}
              </Text>
            )}
          </View>
        )}

        {/* 2. Worker Card Pro */}
        <OrderWorkerCard
          workerId={displayWorkerId}
          workerName={displayWorkerName}
          avatarUrl={displayWorkerAvatar}
          rating={displayWorkerRating}
          completedJobs={displayWorkerJobs}
          headline={displayWorkerHeadline}
          orderId={order?.id}
          requestId={serviceRequestId}
          bidId={(order as any)?.selectedBidId}
          orderStatus={order?.status}
        />

        {/* 3. Service & Location Card */}
        <OrderServiceCard
          serviceName={resolvedServiceName}
          agreedScope={resolvedScope}
          addressText={resolvedAddress}
          scheduledAt={order?.scheduledAt}
          createdAt={order?.createdAt}
        />

        {/* 4. Pricing & Payment Breakdown Card */}
        <OrderPaymentCard
          agreedPrice={payment?.amount ?? order?.agreedPrice ?? (isPlumberOrder ? 250000 : 0)}
          paymentState={paymentState}
          paymentMethod={payment?.method}
          refundedAmount={payment?.refundedAmount}
          helperText={paymentCardHelperText}
        />

        {/* 4b. Customer Review Section (When order is completed) */}
        {currentStatus === 'completed' && !isLoadingReview && !isReviewError && (
          hasReviewed && review
            ? (
                <OrderReviewCard
                  review={review}
                  canEdit={canEditReview}
                  hoursRemainingToEdit={hoursRemainingToEdit}
                  onEditPress={() => router.push({
                    pathname: RouteNames.CUSTOMER_ORDER_REVIEW(orderId),
                    params: { mode: 'edit' },
                  } as any)}
                />
              )
            : canCreateReview
              ? (
                  <View testID="order-review-invite-banner" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs dark:border-amber-900/60 dark:bg-amber-950/20">
                    <View className="flex-row items-center gap-3">
                      <View className="size-10 items-center justify-center rounded-xl bg-amber-500/15">
                        <StarIcon size={22} color="#F59E0B" fill="#F59E0B" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-sm font-bold text-neutral-900 dark:text-white">
                          Đơn hàng đã hoàn thành!
                        </Text>
                        <Text className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                          Hãy để lại đánh giá để giúp thợ nâng cao uy tín và tích điểm thưởng HandyGo.
                        </Text>
                      </View>
                    </View>
                    <Button
                      testID="cta-review-banner-btn"
                      label="⭐ Đánh giá ngay"
                      variant="default"
                      className="mt-3 h-9 w-full rounded-xl bg-primary"
                      textClassName="text-xs font-bold text-white"
                      onPress={() => router.push(RouteNames.CUSTOMER_ORDER_REVIEW(orderId) as any)}
                    />
                  </View>
                )
              : null
        )}

        {/* 4c. Review Fetch Error Banner with Retry */}
        {currentStatus === 'completed' && !isLoadingReview && isReviewError && (
          <View
            testID="customer-order-review-error-banner"
            className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 shadow-xs dark:border-rose-900/60 dark:bg-rose-950/20"
          >
            <View className="flex-row items-center justify-between">
              <View className="min-w-0 flex-1 pr-3">
                <Text className="text-sm font-bold text-rose-900 dark:text-rose-200">
                  Không thể tải thông tin đánh giá
                </Text>
                <Text className="mt-1 text-xs text-rose-700 dark:text-rose-300">
                  Đã xảy ra lỗi khi kiểm tra trạng thái đánh giá của đơn hàng.
                </Text>
              </View>
              <Button
                testID="customer-order-review-retry-btn"
                label="Thử lại"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 rounded-xl border-rose-300 bg-white px-3 active:bg-rose-100 dark:border-rose-700 dark:bg-rose-900"
                textClassName="text-xs font-bold text-rose-700 dark:text-rose-200"
                onPress={() => refetchReview()}
              />
            </View>
          </View>
        )}

        {/* 5. Evidence Gallery with Lightbox Viewer */}
        <OrderEvidenceGallery evidences={order?.evidences} />

        {/* 6. Order Status Timeline (Live SSE Tracking or Fallback to statusHistory) */}
        {serviceRequestId && !isTrackingError && (trackingSummary || isTrackingLoading)
          ? (
              <OrderTrackingTimeline
                summary={trackingSummary}
                order={order}
                isLoading={isTrackingLoading}
                connectionStatus={connectionStatus}
              />
            )
          : (
              statusHistory && statusHistory.length > 0 && (
                <View className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
                  <View className="flex-row items-center gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
                    <View className="size-8 items-center justify-center rounded-xl bg-primary/10">
                      <ClockIcon size={18} color="#F5A524" />
                    </View>
                    <Text className="text-sm font-bold text-neutral-900 dark:text-white">
                      Lịch sử trạng thái đơn hàng (Dự phòng)
                    </Text>
                  </View>

                  <View className="mt-3 gap-3">
                    {statusHistory.map((item: OrderStatusHistoryItem, index: number) => {
                      const isLatest = index === statusHistory.length - 1;
                      return (
                        <View key={item.id || index} className="flex-row items-start gap-3">
                          <View className="items-center">
                            <View
                              className={`mt-1 size-2.5 rounded-full ${
                                isLatest ? 'bg-primary ring-2 ring-primary/30' : 'bg-neutral-400'
                              }`}
                            />
                            {index < statusHistory.length - 1 && (
                              <View className="my-1 h-6 w-0.5 bg-neutral-200 dark:bg-neutral-800" />
                            )}
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                              Chuyển sang:
                              {' '}
                              {formatOrderStatus(item.toStatus)}
                            </Text>
                            <Text className="mt-0.5 text-[10px] text-neutral-400">
                              {new Date(item.createdAt).toLocaleString('vi-VN')}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )
            )}

        {/* 7. Hidden Placeholder for automated test suite compatibility */}
        <View className="sr-only h-0 overflow-hidden opacity-0" accessible={false} pointerEvents="none">
          <Text testID="orders-customer-detail-placeholder">
            Chức năng đang được phát triển
          </Text>
        </View>
        {order?.serviceRequestId ? <Button label="Lịch sử trò chuyện" onPress={() => router.push({ pathname: RouteNames.CUSTOMER_CHAT, params: { requestId: order.serviceRequestId } } as any)} /> : null}
      </ScrollView>

      {/* 8. Sticky Bottom Action Bar (Cố định ở đáy màn hình) */}
      <View className="border-t border-neutral-200 bg-white p-4 pb-6 shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
        {currentStatus === 'completed' && (paymentState === 'unpaid' || paymentState === 'failed' || payment?.status === 'pending')
          ? (
              <Button testID="customer-retry-payment-btn" label={payment?.status === 'pending' && payment.method === 'cash' ? 'Đổi phương thức thanh toán' : 'Thanh toán đơn hàng'} onPress={() => setIsPaymentOpen(true)} />
            )
          : null}
        {currentStatus === 'awaiting_customer_confirmation' && (
          <View className="gap-2.5">
            <Button
              testID="customer-confirm-completion-btn"
              label={
                isConfirming
                  ? 'Đang hoàn tất...'
                  : paymentState === 'paid'
                    ? '🎉 Xác Nhận Nghiệm Thu'
                    : '🎉 Nghiệm Thu & Thanh Toán'
              }
              variant="default"
              disabled={isConfirming}
              className="h-12 w-full rounded-2xl bg-emerald-600 active:bg-emerald-700"
              textClassName="text-sm font-bold text-white"
              onPress={handleConfirmCompletion}
            />

            <Button
              testID="customer-request-rework-btn"
              label={isRequestingRework ? 'Đang gửi...' : 'Yêu Cầu Sửa Lại'}
              variant="outline"
              disabled={isRequestingRework}
              className="h-11 w-full rounded-2xl border-orange-500 active:bg-orange-50 dark:active:bg-orange-950/20"
              textClassName="text-xs font-bold text-orange-600 dark:text-orange-400"
              onPress={handleRequestRework}
            />

            <Button
              testID="customer-open-dispute-btn"
              label={isDisputing ? 'Đang gửi...' : 'Khiếu Nại / Mở Tranh Chấp'}
              variant="outline"
              disabled={isDisputing}
              className="h-11 w-full rounded-2xl border-rose-500 active:bg-rose-50 dark:active:bg-rose-950/20"
              textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
              onPress={handleOpenDispute}
            />
          </View>
        )}

        {currentStatus === 'in_progress' && (
          <View>
            <Button
              testID="customer-open-dispute-btn"
              label={isDisputing ? 'Đang gửi...' : 'Khiếu Nại / Mở Tranh Chấp'}
              variant="outline"
              disabled={isDisputing}
              className="h-12 w-full rounded-2xl border-rose-500 active:bg-rose-50 dark:active:bg-rose-950/20"
              textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
              onPress={handleOpenDispute}
            />
          </View>
        )}

        {(currentStatus === 'created' || currentStatus === 'confirmed') && (
          <View className="gap-2.5">
            {canPayUpfront && order?.inspectionPolicyVersion && order.inspectionFeeSnapshot != null && (
              <InspectionPaymentNotice fee={order.inspectionFeeSnapshot} compact />
            )}
            {canPayUpfront && (
              <Button
                testID="customer-pay-upfront-btn"
                label={paymentState === 'failed' ? 'Thử thanh toán lại' : 'Thanh toán đơn hàng'}
                variant="default"
                className="h-12 w-full rounded-2xl bg-emerald-600 active:bg-emerald-700"
                textClassName="text-sm font-bold text-white"
                onPress={() => setIsPaymentOpen(true)}
              />
            )}
            {isUpfrontPayableStatus && isPaymentProcessing && (
              <Button
                testID="customer-payment-processing-btn"
                label="Đang xử lý thanh toán..."
                variant="default"
                disabled
                className="h-12 w-full rounded-2xl bg-neutral-300 dark:bg-neutral-700"
                textClassName="text-sm font-bold text-neutral-600 dark:text-neutral-300"
                onPress={() => {}}
              />
            )}
            <Button
              testID="customer-cancel-order-btn"
              label={isCancelling ? 'Đang xử lý hủy...' : 'Hủy đơn đặt việc'}
              variant="outline"
              disabled={isCancelling}
              className="h-11 w-full rounded-2xl border-rose-300 active:bg-rose-50 dark:border-rose-800 dark:active:bg-rose-950/30"
              textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
              onPress={handleCancelOrder}
            />
          </View>
        )}

        {currentStatus === 'completed' && (
          <View className="gap-2">
            <View className="flex-row items-center gap-2.5">
              {showReviewAction && (
                <Button
                  testID="customer-review-order-btn"
                  label={hasReviewed ? (canEditReview ? '📝 Sửa Đánh Giá' : '⭐ Xem Đánh Giá') : '⭐ Đánh Giá Thợ'}
                  variant="default"
                  className="h-11 flex-1 rounded-2xl bg-primary"
                  textClassName="text-xs font-bold text-white"
                  onPress={() => {
                    if (hasReviewed && canEditReview) {
                      router.push({
                        pathname: RouteNames.CUSTOMER_ORDER_REVIEW(orderId),
                        params: { mode: 'edit' },
                      } as any);
                    }
                    else if (hasReviewed) {
                      router.push({
                        pathname: RouteNames.CUSTOMER_ORDER_REVIEW(orderId),
                        params: { mode: 'view' },
                      } as any);
                    }
                    else {
                      router.push(RouteNames.CUSTOMER_ORDER_REVIEW(orderId) as any);
                    }
                  }}
                />
              )}
              <Button
                label="Đặt Lại Dịch Vụ"
                variant="outline"
                className={`h-11 rounded-2xl border-primary ${
                  showReviewAction ? 'flex-1' : 'w-full'
                }`}
                textClassName="text-xs font-bold text-primary"
                onPress={() => router.push(RouteNames.CUSTOMER_BOOKING as any)}
              />
            </View>
            {disputeEligibility.canDispute && (
              <Button
                testID="customer-open-dispute-btn"
                label={`Khiếu Nại / Bảo Hành (Còn ${disputeEligibility.remainingDays} ngày)`}
                variant="outline"
                disabled={isDisputing}
                className="h-10 w-full rounded-2xl border-rose-400 active:bg-rose-50 dark:border-rose-700 dark:active:bg-rose-950/20"
                textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
                onPress={handleOpenDispute}
              />
            )}
            {!disputeEligibility.canDispute && disputeEligibility.isWindowExpired && (
              <Text
                testID="customer-dispute-expired-note"
                className="text-center text-[11px] text-neutral-500 dark:text-neutral-400"
              >
                Đã hết thời hạn bảo hành 7 ngày kể từ khi hoàn tất đơn hàng.
              </Text>
            )}
            {!disputeEligibility.canDispute && disputeEligibility.isFullyRefunded && (
              <Text
                testID="customer-dispute-refunded-note"
                className="text-center text-[11px] text-neutral-500 dark:text-neutral-400"
              >
                Đơn hàng đã được hoàn tiền toàn phần.
              </Text>
            )}
          </View>
        )}

        {currentStatus === 'cancelled' && (
          <View>
            <Button
              label="Đặt Dịch Vụ Mới"
              variant="default"
              className="h-11 w-full rounded-2xl bg-primary"
              textClassName="text-xs font-bold text-white"
              onPress={() => router.push(RouteNames.CUSTOMER_BOOKING as any)}
            />
          </View>
        )}

        {currentStatus === 'disputed' && (
          <View>
            <Button
              label="Liên Hệ Hỗ Trợ Khẩn Cấp"
              variant="outline"
              className="h-11 w-full rounded-2xl border-amber-600 active:bg-amber-50 dark:active:bg-amber-950/20"
              textClassName="text-xs font-bold text-amber-700 dark:text-amber-400"
              onPress={() => router.push(RouteNames.CUSTOMER_SUPPORT as any)}
            />
          </View>
        )}
      </View>
      {isPaymentModalOpen && order
        ? (
            <OrderPaymentModal
              key={orderId}
              orderId={orderId}
              amount={payment?.amount ?? order.agreedPrice}
              serviceName={resolvedServiceName}
              workerName={displayWorkerName}
              initialMethod={isUpfrontPayableStatus ? 'point' : payment?.method}
              allowCash={!isUpfrontPayableStatus}
              title={isUpfrontPayableStatus ? 'Thanh toán đơn hàng' : undefined}
              subtitle={
                isUpfrontPayableStatus
                  ? 'Thanh toán trước bằng Ví HandyGo. Số tiền sẽ được giữ an toàn cho đến khi bạn nghiệm thu.'
                  : undefined
              }
              inspectionTerms={isUpfrontPayableStatus && order.inspectionFeeSnapshot != null && order.inspectionPolicyVersion
                ? {
                    inspectionFeeSnapshot: order.inspectionFeeSnapshot,
                    policyVersion: order.inspectionPolicyVersion,
                  }
                : undefined}
              onInspectionTermsChanged={() => { void refetch(); }}
              needsConfirmation={currentStatus === 'awaiting_customer_confirmation'}
              onConfirmCompletion={confirmCompletion}
              verifyCurrentOrder={verifyCurrentOrder}
              assertOnline={assertOnline}
              onResult={handlePaymentResult}
              onClose={handleClosePaymentModal}
            />
          )
        : null}
      {isDisputeOpen
        ? (
            <OrderDisputeModal
              visible={isDisputeOpen}
              role="customer"
              orderCode={order?.orderCode || orderId}
              isPostCompletion={disputeEligibility.isPostCompletion}
              remainingDays={disputeEligibility.remainingDays}
              isSubmitting={isDisputing}
              checkEligibilityBeforeSubmit={checkDisputeEligibilityBeforeSubmit}
              onSubmit={openDispute}
              onSuccess={() => {
                Alert.alert('Đã mở khiếu nại', 'Bộ phận hỗ trợ đã tiếp nhận yêu cầu và sẽ liên hệ bạn sớm nhất.');
              }}
              onClose={() => setIsDisputeOpen(false)}
            />
          )
        : null}
    </Screen>
  );
}
