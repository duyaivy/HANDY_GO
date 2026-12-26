import type { OrderReadRole } from '../stores/order-read-store';
import type { Order } from '../types/order.types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/services/api/api-error';
import { OrdersApi } from '../api/orders.api';
import { evictOrderRead, isCurrentOrderReadRow, saveOrderDetail, saveOrderTimeline } from '../stores/order-read-store';
import { ordersQueryKeys } from './orders-query-keys';
import { isOrderReadDenied, isOrderReadUnavailable, useOrderReadAccess } from './use-order-read-access';

function polling(status?: string) {
  if (status === 'disputed') {
    return 8000;
  }
  return ['completed', 'cancelled'].includes(status ?? '') ? false : 3000;
}

/**
 * Inspection report writes and linked payment projections may not touch the
 * parent Order updatedAt. Compare action-relevant contract fields explicitly.
 */
export function inspectionActionVersion(order: Order): string {
  const report = order.inspection;
  const extra = order.extraCosts?.find(item => item.id === report?.extraCostId);
  return JSON.stringify([
    order.inspectionPolicyVersion ?? null,
    order.inspectionFeeSnapshot ?? null,
    order.inspectionAcknowledgedAt ?? null,
    report?.reportId ?? null,
    report?.decisionId ?? null,
    report?.decision ?? null,
    report?.decisionDeadlineAt ?? null,
    report?.decisionResumedAt ?? null,
    extra?.id ?? null,
    extra?.status ?? null,
    extra?.paymentState ?? null,
    extra?.amount ?? null,
    order.canStartRepair ?? null,
    order.inspectionResolutionId ?? null,
    order.inspectionDisposition ?? null,
    order.inspectionAppealDeadlineAt ?? null,
    order.inspectionAppealResolvedAt ?? null,
  ]);
}

export function useOrderDetailRead(role: OrderReadRole, id: string, enabled: boolean) {
  const access = useOrderReadAccess(role);
  const client = useQueryClient();
  const live = access.online && access.focused && enabled;
  const orderOptions = {
    queryKey: access.key(ordersQueryKeys.orderDetail(id)),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try {
        const order = await access.request(() => OrdersApi.getOrderDetail(id), signal);
        const owner = role === 'customer' ? order.customerUserId : order.workerUserId;
        if (order.id !== id || owner !== access.scope?.userId) {
          throw new ApiError('AUTH_ERROR', 'Không thể mở đơn trong vai trò hiện tại.', { statusCode: 403 });
        }
        saveOrderDetail(access.scope, signal, order);
        return order;
      }
      catch (error) {
        if (isOrderReadDenied(error)) {
          evictOrderRead(access.scope, signal, id);
        }
        throw error;
      }
    },
    staleTime: 0,
    retry: false,
  };
  const orderQuery = useQuery({
    ...orderOptions,
    enabled: live,
    refetchInterval: query => live && role === 'customer' && polling(query.state.data?.status),
    refetchIntervalInBackground: false,
  });

  const historyQuery = useQuery({
    queryKey: access.key(ordersQueryKeys.orderStatusHistory(id)),
    queryFn: async ({ signal }) => {
      try {
        const timeline = await access.request(() => OrdersApi.getStatusHistory(id), signal);
        if (Array.isArray(timeline)) {
          saveOrderTimeline(access.scope, signal, { id, events: timeline });
        }
        return timeline;
      }
      catch (error) {
        if (isOrderReadDenied(error)) {
          evictOrderRead(access.scope, signal, id);
        }
        throw error;
      }
    },
    enabled: live && Boolean(orderQuery.data) && !orderQuery.isError,
    retry: false,
    staleTime: 0,
    refetchInterval: live && role === 'customer' && orderQuery.data && !orderQuery.isError
      ? polling(orderQuery.data.status)
      : false,
    refetchIntervalInBackground: false,
  });

  const denied = isOrderReadDenied(orderQuery.error) || isOrderReadDenied(historyQuery.error);
  const row = denied
    ? undefined
    : access.snapshot?.rows.find(row =>
        row.kind === 'order' && row.id === id && isCurrentOrderReadRow(row),
      );
  const showSaved = enabled && (denied || !access.online || orderQuery.isError || !orderQuery.data);
  const order = showSaved ? undefined : orderQuery.data;
  const statusHistory = order ? historyQuery.data ?? order.statusHistory ?? [] : [];

  async function verifyCurrentOrder() {
    access.assertOnline();
    if (!order || denied) {
      throw new Error('Tải lại đơn trước khi thực hiện thao tác.');
    }
    // Realtime refetches may cancel the screen query while an action awaits it.
    // Verify through an unobserved query so screen refreshes cannot cancel it.
    const current = await client.fetchQuery({
      ...orderOptions,
      queryKey: [...orderOptions.queryKey, 'action-verification'],
      gcTime: 0,
    });
    client.setQueryData(orderOptions.queryKey, current);
    access.assertOnline();
    if (current.status !== order.status || current.paymentState !== order.paymentState || current.updatedAt !== order.updatedAt || inspectionActionVersion(current) !== inspectionActionVersion(order)) {
      throw new Error('Đơn đã thay đổi. Vui lòng kiểm tra và xác nhận lại.');
    }
  }

  return {
    access,
    order,
    orderQuery,
    historyQuery,
    statusHistory,
    verifyCurrentOrder,
    savedDetail: showSaved
      ? {
          row,
          denied,
          opening: !denied && (access.opening || (orderQuery.isFetching && !row)),
          canRefresh: !denied && access.canRefresh,
          reconnect: access.reconnect,
        }
      : undefined,
    savedTimeline: order && isOrderReadUnavailable(historyQuery.error) && !order.statusHistory ? row?.timeline : undefined,
  };
}
