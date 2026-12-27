import type { Order, ServiceRequest } from '../types/order.types';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { OrdersApi } from '../api/orders.api';
import { extractItems, getNextPageFromResponse } from './order-pages';
import { ordersQueryKeys } from './orders-query-keys';
import { orderListFallback, useOrderReadAccess } from './use-order-read-access';

export type CustomerOrderHistoryTab = 'all' | 'completed' | 'cancelled';

export function useCustomerOrderHistory(
  activeTab: CustomerOrderHistoryTab = 'all',
  searchQuery = '',
) {
  const access = useOrderReadAccess('customer');
  const trimmedSearch = searchQuery.trim();

  // Status filters for server-side query
  const ordersStatusFilter
    = activeTab === 'completed'
      ? 'completed'
      : activeTab === 'cancelled'
        ? 'cancelled'
        : 'completed,cancelled';

  const requestsStatusFilter
    = activeTab === 'completed'
      ? null
      : 'cancelled,expired';

  // 1. Paginated Orders Query (server filters status, customer role, and optional search)
  const ordersQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.customerHistory({
      tab: activeTab,
      status: ordersStatusFilter,
      search: trimmedSearch,
    })),
    queryFn: ({ pageParam, signal }) => access.readPage(signal, () => OrdersApi.getMyOrders({
      page: pageParam,
      limit: 10,
      status: ordersStatusFilter,
      role: 'customer',
      search: trimmedSearch || undefined,
    }), { kind: 'order', filter: ordersStatusFilter, page: pageParam, search: trimmedSearch }),
    enabled: access.online && access.focused,
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    staleTime: 30000,
  });

  // 2. Paginated Requests Query (cancelled or expired requests for 'all' and 'cancelled' tabs)
  const requestsQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.customerRequests({
      tab: `history-${activeTab}`,
      status: requestsStatusFilter ?? '',
      search: trimmedSearch,
    })),
    queryFn: ({ pageParam, signal }) => requestsStatusFilter
      ? access.readPage(signal, () => OrdersApi.getMyRequests({
          page: pageParam,
          limit: 10,
          status: requestsStatusFilter,
          search: trimmedSearch || undefined,
        }), { kind: 'request', filter: requestsStatusFilter, page: pageParam, search: trimmedSearch })
      : [],
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    enabled: access.online && access.focused && requestsStatusFilter !== null,
    staleTime: 30000,
  });

  // 3. High-level Summary Query (role: 'customer') for stable stats across tabs
  const summaryQuery = useQuery({
    queryKey: access.key(ordersQueryKeys.orderSummary({ role: 'customer' })),
    queryFn: ({ signal }) => access.request(() => OrdersApi.getOrderSummary({ role: 'customer' }), signal),
    enabled: access.online && access.focused,
    staleTime: 30000,
  });

  const orders: Order[] = React.useMemo(() => {
    if (!ordersQuery.data?.pages) {
      return [];
    }
    const all = ordersQuery.data.pages.flatMap(p => extractItems<Order>(p));
    // Exclude active orders and disputed orders from history list
    return all.filter(o => o.status === 'completed' || o.status === 'cancelled');
  }, [ordersQuery.data]);

  const requests: ServiceRequest[] = React.useMemo(() => {
    if (!requestsQuery.data?.pages || requestsStatusFilter === null) {
      return [];
    }
    const all = requestsQuery.data.pages.flatMap(p => extractItems<ServiceRequest>(p));
    return all.filter(r => r.status === 'cancelled' || r.status === 'expired');
  }, [requestsQuery.data, requestsStatusFilter]);

  const isStatsLoading = summaryQuery.isLoading;
  const isStatsError = summaryQuery.isError;
  const totalCompletedCount
    = summaryQuery.isSuccess && summaryQuery.data != null
      ? (summaryQuery.data.completedCount ?? 0)
      : null;

  const hasNextOrdersPage = Boolean(ordersQuery.hasNextPage);
  const hasNextRequestsPage = requestsStatusFilter !== null && Boolean(requestsQuery.hasNextPage);
  const isFetchingNextOrdersPage = Boolean(ordersQuery.isFetchingNextPage);
  const isFetchingNextRequestsPage = requestsStatusFilter !== null && Boolean(requestsQuery.isFetchingNextPage);

  const hasNextPage = hasNextOrdersPage || hasNextRequestsPage;
  const isFetchingNextPage = isFetchingNextOrdersPage || isFetchingNextRequestsPage;

  const fetchNextPage = React.useCallback(() => {
    if (!access.online) {
      return;
    }
    if (ordersQuery.hasNextPage && !ordersQuery.isFetchingNextPage) {
      ordersQuery.fetchNextPage();
    }
    if (requestsStatusFilter !== null && requestsQuery.hasNextPage && !requestsQuery.isFetchingNextPage) {
      requestsQuery.fetchNextPage();
    }
  }, [access.online, ordersQuery, requestsQuery, requestsStatusFilter]);

  return {
    savedList: orderListFallback(
      access,
      requestsStatusFilter ? [ordersQuery, requestsQuery] : [ordersQuery],
      [`order:${ordersStatusFilter}:1`, ...(requestsStatusFilter ? [`request:${requestsStatusFilter}:1`] : [])],
    ),
    orders,
    requests,
    totalCompletedCount,
    isStatsLoading,
    isStatsError,
    isLoading: ordersQuery.isLoading || (requestsStatusFilter !== null && requestsQuery.isLoading),
    isRefetching: ordersQuery.isRefetching || (requestsStatusFilter !== null && requestsQuery.isRefetching),
    isError: ordersQuery.isError || (requestsStatusFilter !== null && requestsQuery.isError),
    refetch: async () => {
      await Promise.all([
        ordersQuery.refetch(),
        requestsStatusFilter !== null ? requestsQuery.refetch() : Promise.resolve(),
        summaryQuery.refetch(),
      ]);
    },
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    hasNextOrdersPage,
    hasNextRequestsPage,
  };
}
