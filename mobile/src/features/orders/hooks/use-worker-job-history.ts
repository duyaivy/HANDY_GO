import type { Order } from '../types/order.types';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { OrdersApi } from '../api/orders.api';
import { extractItems, getNextPageFromResponse } from './order-pages';
import { ordersQueryKeys } from './orders-query-keys';
import { orderListFallback, useOrderReadAccess } from './use-order-read-access';

export type WorkerJobHistoryTab = 'all' | 'completed' | 'cancelled';

export function useWorkerJobHistory(
  activeTab: WorkerJobHistoryTab = 'all',
  searchQuery = '',
) {
  const access = useOrderReadAccess('worker');
  const trimmedSearch = searchQuery.trim();
  const statusFilter
    = activeTab === 'completed'
      ? 'completed'
      : activeTab === 'cancelled'
        ? 'cancelled'
        : 'completed,cancelled';

  const query = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.workerHistory({
      tab: activeTab,
      status: statusFilter,
      search: trimmedSearch,
    })),
    queryFn: ({ pageParam, signal }) => access.readPage(signal, () => OrdersApi.getMyOrders({
      page: pageParam,
      limit: 10,
      status: statusFilter,
      role: 'worker',
      search: trimmedSearch || undefined,
    }), { kind: 'order', filter: statusFilter, page: pageParam, search: trimmedSearch }),
    enabled: access.online && access.focused,
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    staleTime: 30000,
  });

  const summaryQuery = useQuery({
    queryKey: access.key(ordersQueryKeys.orderSummary({ role: 'worker' })),
    queryFn: ({ signal }) => access.request(() => OrdersApi.getOrderSummary({ role: 'worker' }), signal),
    enabled: access.online && access.focused,
    staleTime: 30000,
  });

  const orders: Order[] = React.useMemo(() => {
    if (!query.data?.pages) {
      return [];
    }
    const all = query.data.pages.flatMap(p => extractItems<Order>(p));
    // Filter out active states and disputed from history list
    return all.filter(o => o.status === 'completed' || o.status === 'cancelled');
  }, [query.data]);

  const isStatsLoading = summaryQuery.isLoading;
  const isStatsError = summaryQuery.isError;

  // Quick stats: independent of active tab and pagination
  const stats = React.useMemo(() => {
    if (summaryQuery.isSuccess && summaryQuery.data != null) {
      return {
        completedCount: summaryQuery.data.completedCount ?? 0,
        cancelledCount: summaryQuery.data.cancelledCount ?? 0,
        totalEarnings: summaryQuery.data.totalCompletedAmount ?? 0,
      };
    }
    return {
      completedCount: null,
      cancelledCount: null,
      totalEarnings: null,
    };
  }, [summaryQuery.isSuccess, summaryQuery.data]);

  return {
    savedList: orderListFallback(access, [query], [`order:${statusFilter}:1`]),
    orders,
    stats,
    isStatsLoading,
    isStatsError,
    isLoading: query.isLoading,
    isError: query.isError,
    isRefetching: query.isRefetching,
    refetch: async () => {
      await Promise.all([query.refetch(), summaryQuery.refetch()]);
    },
    hasNextPage: Boolean(query.hasNextPage),
    isFetchingNextPage: Boolean(query.isFetchingNextPage),
    fetchNextPage: () => {
      if (access.online && query.hasNextPage && !query.isFetchingNextPage) {
        return query.fetchNextPage();
      }
    },
  };
}
