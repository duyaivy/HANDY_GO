import type { OrderStatusHistoryItem } from '../../types/order.types';
import type { TrackingEventItem } from '@/features/tracking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  View,
} from 'react-native';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { PRIMARY_COLOR } from '@/constants/colors';
import { RouteNames } from '@/constants/route-names';
import {
  OrderTrackingTimeline,
  useTrackingEvents,
  useTrackingSummary,
} from '@/features/tracking';
import { WorkerCashPaymentCard } from '@/features/wallet/worker/components/worker-cash-payment-card';
import { OrderDisputeModal, OrderEvidenceGallery } from '../../components';
import { OrderInspectionPanel } from '../../components/order-inspection-panel';
import { SavedOrderDetail, SavedOrderTimeline } from '../../components/saved-order-read';
import { useWorkerJobDetail } from '../../hooks/use-worker-jobs';
import { getDisputeCategoryLabel } from '../../utils/dispute-utils';

function formatVND(amount: number | string | undefined | null): string {
  if (!amount) {
    return '0đ';
  }
  const n = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  return `${n.toLocaleString('vi-VN')}đ`;
}

function formatOrderStatus(status?: string | null): string {
  switch (status) {
    case 'created':
      return 'Vừa tạo';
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

function checkIsTooEarly(scheduledAt?: string | null, jobId?: string): boolean {
  if (!scheduledAt || jobId === 'JOB-1020') {
    return false;
  }
  const diffMinutes = (new Date(scheduledAt).getTime() - Date.now()) / (60 * 1000);
  return diffMinutes > 30;
}

export type WorkerJobDetailScreenProps = {
  jobId?: string;
  onBack?: () => void;
};

export function WorkerJobDetailScreen({
  jobId: propJobId,
  onBack,
}: WorkerJobDetailScreenProps = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; serviceRequestId?: string }>();
  const jobId = propJobId || params.id || '';

  const {
    savedDetail,
    savedTimeline,
    verifyCurrentOrder,
    assertOnline,
    confirmReadiness,
    isConfirmingReadiness,
    isDisputing,
    isLoading,
    isRefetching,
    isStartingOrder,
    openDispute,
    order,
    refetch,
    startOrder,
    statusHistory,
  } = useWorkerJobDetail(jobId);

  const [isDisputeOpen, setIsDisputeOpen] = React.useState(false);

  // Lấy serviceRequestId từ order hoặc params
  const serviceRequestId = savedDetail ? undefined : order?.serviceRequestId || params.serviceRequestId;

  // Lấy dữ liệu summary từ Tracking Service
  const {
    data: trackingSummary,
    isError: isTrackingError,
    isLoading: isTrackingLoading,
  } = useTrackingSummary(serviceRequestId);

  const [demoStatus, setDemoStatus] = React.useState('created');
  const retryTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeJobId = React.useRef(jobId);
  const notifiedEventIds = React.useRef(new Set<string>());

  React.useEffect(() => {
    activeJobId.current = jobId;
    const notifiedIds = notifiedEventIds.current;
    return () => {
      activeJobId.current = '';
      notifiedIds.clear();
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
      }
    };
  }, [jobId]);

  // Xử lý sự kiện thời gian thực từ Tracking SSE
  const handleWorkerRealtimeEvent = React.useCallback((event: TrackingEventItem) => {
    if (event.entityType !== 'order' || event.entityId !== jobId) {
      return;
    }
    void refetch().then((result) => {
      if (activeJobId.current !== jobId) {
        return;
      }
      if (event.eventType === 'order.status.changed' && event.toStatus && result?.data?.status !== event.toStatus) {
        if (retryTimer.current) {
          clearTimeout(retryTimer.current);
        }
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null;
          if (activeJobId.current === jobId) {
            void refetch();
          }
        }, 2000);
      }
    });

    // Mọi event cập nhật dữ liệu; chỉ event nghiệp vụ chuyên biệt được hiện Alert một lần.
    if (event.eventType !== 'order.rework_requested' && event.eventType !== 'order.completed' && event.eventType !== 'order.disputed') {
      return;
    }
    if (notifiedEventIds.current.has(event.eventId)) {
      return;
    }
    notifiedEventIds.current.add(event.eventId);

    // Chỉ event nghiệp vụ của khách mới là yêu cầu làm lại; reason của admin không phải rework.
    if (event.eventType === 'order.rework_requested') {
      const reworkReason = event.metadata?.reworkReason;
      const reworkReasonText = typeof reworkReason === 'string' && reworkReason.trim()
        ? reworkReason.trim()
        : 'Khách hàng yêu cầu chỉnh sửa lại công việc';
      Alert.alert(
        '⚠️ Yêu cầu chỉnh sửa công việc',
        `Khách hàng vừa gửi yêu cầu sửa lại:\n\n"${reworkReasonText}"\n\nVui lòng kiểm tra và hoàn thiện lại công việc.`,
        [{ text: 'Đã hiểu', style: 'default' }],
      );
    }

    // 2. Trường hợp Khách hàng đã duyệt nghiệm thu thành công
    if (event.eventType === 'order.completed') {
      Alert.alert(
        '🎉 Nghiệm thu thành công!',
        'Khách hàng đã xác nhận hoàn thành công việc. Vui lòng kiểm tra trạng thái thanh toán trong chi tiết đơn hàng.',
        [{ text: 'Tuyệt vời', style: 'default' }],
      );
    }

    // 3. Trường hợp đơn bị tranh chấp / khiếu nại
    if (event.eventType === 'order.disputed') {
      Alert.alert(
        '🚨 Đơn hàng đang được khiếu nại',
        'Đơn hàng đang trong trạng thái xem xét tranh chấp bởi Quản trị viên.',
        [{ text: 'Xem chi tiết', style: 'destructive' }],
      );
    }
  }, [jobId, refetch]);

  // Lắng nghe sự kiện SSE với callback xử lý thông báo
  const { connectionStatus } = useTrackingEvents(serviceRequestId, handleWorkerRealtimeEvent);

  const currentStatus = jobId === 'JOB-1020' ? demoStatus : order?.status;
  const lastStatusChange = order?.statusHistory?.at(-1);
  const activeReworkReason = currentStatus === 'in_progress'
    && lastStatusChange?.fromStatus === 'awaiting_customer_confirmation'
    && lastStatusChange.toStatus === 'in_progress'
    ? lastStatusChange.reason
    : null;

  // Lean Dispatch Rule 3 (Guard): Kiểm tra nếu chưa tới 30 phút trước giờ hẹn
  const isTooEarly = React.useMemo(() => {
    return checkIsTooEarly(order?.scheduledAt, jobId);
  }, [order?.scheduledAt, jobId]);

  const handleBack = () => {
    if (onBack) {
      onBack();
    }
    else {
      router.back();
    }
  };

  const handleConfirmReadiness = async () => {
    try {
      if (jobId === 'JOB-1020') {
        setDemoStatus('confirmed');
      }
      else {
        await confirmReadiness();
      }
      Alert.alert('Thành công', 'Đã xác nhận sẵn sàng thi công!');
    }
    catch (err: any) {
      Alert.alert('Chưa thể xác nhận sẵn sàng', err?.message || 'Vui lòng thử lại.');
    }
  };

  const paymentBlocked = jobId !== 'JOB-1020' && order?.paymentFlow !== 'legacy_postpaid' && order?.paymentState !== 'paid';
  const inspectionBlocked = Boolean(order?.inspectionPolicyVersion && order.canStartRepair !== true);
  const handleStartOrder = async () => {
    if (paymentBlocked || inspectionBlocked)
      return;
    try {
      if (jobId === 'JOB-1020') {
        setDemoStatus('in_progress');
      }
      else {
        await startOrder();
      }
      Alert.alert('Bắt đầu', 'Đơn hàng đã bắt đầu tính thời gian thi công!');
    }
    catch (err: any) {
      const message
        = err?.response?.data?.message
          || err?.message
          || 'Không thể bắt đầu đơn việc lúc này.';
      Alert.alert('Chưa thể bắt đầu thi công', message);
    }
  };

  if (savedDetail) {
    return <SavedOrderDetail {...savedDetail} onBack={handleBack} refetch={refetch} />;
  }

  return (
    <Screen safeArea className="bg-neutral-50 dark:bg-neutral-950">
      <AppBar
        mode="stack"
        title="Chi tiết đơn việc"
        subtitle={`Mã đơn: #${jobId}`}
        onBack={handleBack}
      />

      <ScrollView testID="worker-job-detail-screen" className="flex-1 p-4">
        {order?.id && jobId !== 'JOB-1020' ? <WorkerCashPaymentCard key={`cash-${order.id}`} orderId={order.id} completed={order.status === 'completed'} verifyCurrentOrder={verifyCurrentOrder} /> : null}
        {order?.inspectionPolicyVersion ? <OrderInspectionPanel key={`inspection-${order.id}`} order={order} role="worker" onRefresh={refetch} onDispute={() => setIsDisputeOpen(true)} verifyCurrentOrder={verifyCurrentOrder} assertOnline={assertOnline} /> : null}
        {savedTimeline && <SavedOrderTimeline timeline={savedTimeline} />}
        {isLoading && (
          <View className="items-center justify-center py-4">
            <ActivityIndicator size="small" color={PRIMARY_COLOR} />
          </View>
        )}
        {isRefetching && (
          <Text className="mb-2 text-xs text-neutral-500">Đang cập nhật trạng thái đơn việc...</Text>
        )}

        {/* Thẻ thông tin khách hàng & địa chỉ làm việc */}
        <View className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-bold text-neutral-900 dark:text-white">
              {order?.agreedScope || 'Sửa chữa thiết bị / dịch vụ'}
            </Text>
            <View className="rounded-full bg-blue-100 px-2.5 py-0.5 dark:bg-blue-950/40">
              <Text className="text-[10px] font-bold text-blue-800 dark:text-blue-300">
                {formatOrderStatus(currentStatus)}
              </Text>
            </View>
          </View>

          <Text className="mt-2 text-xs text-neutral-500">
            📍 Địa chỉ:
            {' '}
            <Text className="font-semibold text-neutral-800 dark:text-neutral-200">
              {order?.addressText || '123 Nguyễn Lương Bằng, Đà Nẵng'}
            </Text>
          </Text>

          {order?.scheduledAt && (
            <Text className="mt-1 text-xs text-blue-600 dark:text-blue-400">
              🕒 Giờ hẹn:
              {' '}
              <Text className="font-semibold">
                {new Date(order.scheduledAt).toLocaleString('vi-VN')}
              </Text>
            </Text>
          )}

          <View className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
            <Text className="text-xs text-neutral-500">
              Giá thoả thuận:
              {' '}
              <Text className="text-base font-bold text-primary">
                {formatVND(order?.agreedPrice || 350000)}
              </Text>
            </Text>
          </View>
        </View>

        {/* Thông tin thanh toán & cọc */}
        <View className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
          <Text className="mb-2 text-xs font-bold text-neutral-900 dark:text-white">
            Trạng thái thanh toán
          </Text>
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500">Tiền cọc / Giữ chỗ</Text>
              <Text className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                {order?.paymentState === 'paid'
                  ? 'Đã thanh toán'
                  : order?.paymentFlow === 'upfront_escrow'
                    ? 'Chưa thanh toán'
                    : 'Không yêu cầu cọc'}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500">Phương thức thanh toán</Text>
              <Text className="text-xs font-bold text-emerald-600">
                {order?.paymentFlow === 'upfront_escrow'
                  ? 'Ví HandyGo (Thanh toán trước)'
                  : 'Tiền mặt (Thu sau khi xong)'}
              </Text>
            </View>
          </View>
        </View>

        {/* Dòng thời gian Timeline các mốc trạng thái */}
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
              /* FALLBACK: Render statusHistory tĩnh cũ nếu Tracking Service không khả dụng */
              statusHistory && statusHistory.length > 0 && (
                <View className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
                  <Text className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">
                    Lịch sử trạng thái đơn hàng (Dự phòng)
                  </Text>
                  <View className="gap-2.5">
                    {statusHistory.map((item: OrderStatusHistoryItem, idx: number) => (
                      <View key={item.id || idx} className="flex-row items-start gap-2.5">
                        <View className="mt-1 size-2 rounded-full bg-primary" />
                        <View className="flex-1">
                          <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                            Chuyển sang:
                            {' '}
                            {formatOrderStatus(item.toStatus)}
                          </Text>
                          <Text className="text-[10px] text-neutral-400">
                            {new Date(item.createdAt).toLocaleString('vi-VN')}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              )
            )}

        {/* Khối hành động thi công theo trạng thái */}
        <View className="mb-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
          <Text className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">
            Thao tác thi công
          </Text>

          {currentStatus === 'created' && (
            <Button
              testID="worker-confirm-readiness-btn"
              label={isConfirmingReadiness ? 'Đang xác nhận...' : '1. Xác Nhận Sẵn Sàng (ORD-07)'}
              variant="default"
              disabled={isConfirmingReadiness}
              className="h-12 w-full rounded-2xl bg-[#F5A524]"
              textClassName="text-sm font-bold text-neutral-900"
              onPress={handleConfirmReadiness}
            />
          )}

          {currentStatus === 'confirmed' && (
            <View>
              <Button
                testID="worker-start-order-btn"
                label={
                  isStartingOrder
                    ? 'Đang bắt đầu...'
                    : paymentBlocked
                      ? 'Chờ khách hàng thanh toán'
                      : inspectionBlocked
                        ? 'Chờ hoàn tất khảo sát'
                        : isTooEarly
                          ? 'Chưa tới giờ (Mở trước 30 phút)'
                          : '2. Bắt Đầu Thi Công (ORD-07)'
                }
                variant="default"
                disabled={isStartingOrder || isTooEarly || paymentBlocked || inspectionBlocked}
                className={`h-12 w-full rounded-2xl ${isTooEarly ? 'bg-neutral-400' : 'bg-blue-600'}`}
                textClassName="text-sm font-bold text-white"
                onPress={handleStartOrder}
              />
              {isTooEarly && (
                <Text className="mt-1.5 text-center text-[11px] text-amber-600 dark:text-amber-400">
                  🕒 Nút bắt đầu thi công sẽ tự động mở trước giờ hẹn 30 phút.
                </Text>
              )}
              {paymentBlocked && (
                <Text className="mt-1.5 text-center text-xs text-amber-700 dark:text-amber-300">
                  Khách hàng cần thanh toán trước. Sau đó bạn đến địa điểm để khảo sát trước khi thi công.
                </Text>
              )}
              {!isTooEarly && !paymentBlocked && !inspectionBlocked && (
                <Text className="mt-1.5 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                  Sau khi bắt đầu thi công, bạn sẽ có thể chụp và gửi ảnh nghiệm thu kết quả.
                </Text>
              )}
            </View>
          )}

          {currentStatus === 'in_progress' && (
            <View>
              {activeReworkReason && (
                <View
                  testID="worker-rework-alert-banner"
                  className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30"
                >
                  <Text className="text-xs font-bold text-amber-800 dark:text-amber-200">
                    ⚠️ Khách hàng yêu cầu chỉnh sửa lại công việc
                  </Text>
                  <Text className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    &quot;
                    {activeReworkReason}
                    &quot;
                  </Text>
                </View>
              )}
              <Button
                testID="worker-complete-job-nav-btn"
                label="3. Chụp Ảnh Bằng Chứng & Báo Xong Việc →"
                variant="default"
                className="h-12 w-full rounded-2xl bg-emerald-600 active:bg-emerald-700"
                textClassName="text-sm font-bold text-white"
                onPress={() => router.push(RouteNames.WORKER_JOB_COMPLETE(jobId) as any)}
              />
              <Button
                testID="worker-open-dispute-btn"
                label="Khiếu Nại / Mở Tranh Chấp"
                variant="outline"
                disabled={isDisputing}
                className="mt-2.5 h-10 w-full rounded-2xl border-rose-400 active:bg-rose-50 dark:border-rose-700 dark:active:bg-rose-950/20"
                textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
                onPress={() => setIsDisputeOpen(true)}
              />
            </View>
          )}

          {currentStatus === 'awaiting_customer_confirmation' && (
            <View className="gap-2.5">
              <View className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/20">
                <Text className="text-xs font-bold text-amber-900 dark:text-amber-300">
                  ✅ Bạn đã nộp ảnh bằng chứng và báo xong việc!
                </Text>
                <Text className="mt-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                  Đang chờ khách hàng kiểm tra và bấm nghiệm thu hoàn tất.
                </Text>
              </View>
              <Button
                testID="worker-open-dispute-btn"
                label="Khiếu Nại / Mở Tranh Chấp"
                variant="outline"
                disabled={isDisputing}
                className="h-10 w-full rounded-2xl border-rose-400 active:bg-rose-50 dark:border-rose-700 dark:active:bg-rose-950/20"
                textClassName="text-xs font-bold text-rose-600 dark:text-rose-400"
                onPress={() => setIsDisputeOpen(true)}
              />
            </View>
          )}

          {currentStatus === 'completed' && (
            <View className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/20">
              <Text className="text-xs font-bold text-emerald-900 dark:text-emerald-300">
                🎉 Đơn hàng đã hoàn tất!
              </Text>
              <Text className="mt-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                Khách hàng đã nghiệm thu công việc.
              </Text>
            </View>
          )}

          {currentStatus === 'disputed' && (
            <View
              testID="worker-disputed-banner"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20"
            >
              <Text className="text-xs font-bold text-rose-900 dark:text-rose-300">
                🚨 Đơn hàng đang được khiếu nại
              </Text>
              {getDisputeCategoryLabel(order?.disputeCategory) && (
                <Text className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  Loại vấn đề:
                  {' '}
                  {getDisputeCategoryLabel(order?.disputeCategory)}
                </Text>
              )}
              <Text className="mt-1 text-[11px] text-rose-800 dark:text-rose-200">
                {order?.disputeReason || trackingSummary?.order?.disputeReason || 'Đơn hàng đang trong trạng thái xem xét tranh chấp bởi Quản trị viên.'}
              </Text>
            </View>
          )}

          {currentStatus !== 'disputed' && order?.disputeResolutionNote && (
            <View
              testID="worker-dispute-resolution-card"
              className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20"
            >
              <Text className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                ⚖️ Kết quả xử lý khiếu nại
              </Text>
              <Text className="mt-1 text-[11px] text-indigo-800 dark:text-indigo-300">
                {order.disputeResolutionNote}
              </Text>
            </View>
          )}

          {currentStatus === 'cancelled' && (
            <View className="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
              <Text className="text-xs font-bold text-rose-900 dark:text-rose-300">
                ❌ Đơn hàng đã bị hủy
              </Text>
              {(order?.cancelledAt || order?.updatedAt) && (
                <Text className="mt-1 text-[11px] text-rose-800 dark:text-rose-200">
                  Thời gian hủy:
                  {' '}
                  {new Date(order?.cancelledAt || order?.updatedAt || '').toLocaleString('vi-VN')}
                </Text>
              )}
              {order?.cancelReason && (
                <Text className="mt-0.5 text-[11px] text-rose-800 dark:text-rose-200">
                  Lý do:
                  {' '}
                  {order.cancelReason}
                </Text>
              )}
            </View>
          )}
        </View>

        {order?.evidences && order.evidences.some(ev => ev.evidenceType === 'dispute')
          ? (
              <View className="mt-4">
                <OrderEvidenceGallery evidences={order.evidences.filter(ev => ev.evidenceType === 'dispute')} />
              </View>
            )
          : null}

        {jobId === 'JOB-1020'
          ? (
              <View className="mt-6 items-center justify-center py-2">
                <Text className="text-center text-xs font-medium text-neutral-400 opacity-60">
                  Chức năng đang được phát triển
                </Text>
              </View>
            )
          : null}
        {order?.serviceRequestId ? <Button label="Lịch sử trò chuyện" onPress={() => router.push({ pathname: RouteNames.WORKER_CHAT, params: { requestId: order.serviceRequestId } } as never)} /> : null}
      </ScrollView>
      {isDisputeOpen
        ? (
            <OrderDisputeModal
              visible={isDisputeOpen}
              role="worker"
              orderCode={order?.orderCode || jobId}
              isSubmitting={isDisputing}
              onSubmit={openDispute}
              onSuccess={() => {
                Alert.alert('Đã gửi khiếu nại', 'Yêu cầu tranh chấp của bạn đã được ghi nhận.');
              }}
              onClose={() => setIsDisputeOpen(false)}
            />
          )
        : null}
    </Screen>
  );
}
