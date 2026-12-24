import type { OpenDisputePayload, Order, ServiceRequest } from '../types/order.types';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { OrdersApi } from '../api/orders.api';
import { extractItems, getNextPageFromResponse } from './order-pages';
import { invalidateOrderRelatedQueries, ordersQueryKeys } from './orders-query-keys';
import { useOrderDetailRead } from './use-order-detail-read';
import { orderListFallback, useOrderReadAccess } from './use-order-read-access';

export function useCustomerOrders(activeTab = 'Searching') {
  const access = useOrderReadAccess('customer');
  const isSearchingTab = activeTab === 'Searching';
  const isCancelledTab = activeTab === 'Cancelled';
  const isFinishedTab = activeTab === 'Finished';
  const isInProcessTab = activeTab === 'In process';
  const isDisputedTab = activeTab === 'Disputed';

  // Server status filter per tab
  const requestsStatusFilter = isSearchingTab
    ? 'open_for_bidding,draft,bidding_closed'
    : isCancelledTab
      ? 'cancelled,expired'
      : '';

  const ordersStatusFilter = isInProcessTab
    ? 'created,confirmed,in_progress,awaiting_customer_confirmation'
    : isFinishedTab
      ? 'completed'
      : isDisputedTab
        ? 'disputed'
        : isCancelledTab
          ? 'cancelled'
          : '';

  const shouldFetchRequests = isSearchingTab || isCancelledTab || activeTab === 'All';
  const shouldFetchOrders = !isSearchingTab;

  // Lấy danh sách Service Requests (phân trang + server filter + infinite query)
  const requestsQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.customerRequests({ tab: activeTab, status: requestsStatusFilter })),
    queryFn: ({ pageParam, signal }) => access.readPage(signal, () => OrdersApi.getMyRequests({
      page: pageParam,
      limit: 10,
      status: requestsStatusFilter || undefined,
    }), { kind: 'request', filter: requestsStatusFilter, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    enabled: access.online && access.focused && shouldFetchRequests,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: access.online && access.focused ? 5000 : false,
    refetchIntervalInBackground: false,
  });

  // Lấy danh sách Orders (phân trang + server filter + infinite query)
  const ordersQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.customerOrders({ tab: activeTab, status: ordersStatusFilter })),
    queryFn: ({ pageParam, signal }) => access.readPage(signal, () => OrdersApi.getMyOrders({
      page: pageParam,
      limit: 10,
      status: ordersStatusFilter || undefined,
      role: 'customer',
    }), { kind: 'order', filter: ordersStatusFilter, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    enabled: access.online && access.focused && shouldFetchOrders,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: access.online && access.focused ? 5000 : false,
    refetchIntervalInBackground: false,
  });

  const requestsData = requestsQuery.data;
  const requests: ServiceRequest[] = React.useMemo(() => {
    if (!shouldFetchRequests || !requestsData?.pages) {
      return [];
    }
    return requestsData.pages.flatMap(page => extractItems<ServiceRequest>(page));
  }, [shouldFetchRequests, requestsData]);

  const ordersData = ordersQuery.data;
  const orders: Order[] = React.useMemo(() => {
    if (!shouldFetchOrders || !ordersData?.pages) {
      return [];
    }
    return ordersData.pages.flatMap(page => extractItems<Order>(page));
  }, [shouldFetchOrders, ordersData]);

  const isLoading = (shouldFetchRequests && requestsQuery.isLoading)
    || (shouldFetchOrders && ordersQuery.isLoading);

  const isError = Boolean(
    (shouldFetchRequests && requestsQuery.isError)
    || (shouldFetchOrders && ordersQuery.isError),
  );

  const isRefetching = requestsQuery.isRefetching || ordersQuery.isRefetching;

  const refetch = async () => {
    const promises: Promise<unknown>[] = [];
    if (shouldFetchRequests) {
      promises.push(requestsQuery.refetch());
    }
    if (shouldFetchOrders) {
      promises.push(ordersQuery.refetch());
    }
    await Promise.all(promises);
  };

  const hasNextPage = Boolean(
    (shouldFetchRequests && requestsQuery.hasNextPage)
    || (shouldFetchOrders && ordersQuery.hasNextPage),
  );

  const isFetchingNextPage = Boolean(
    requestsQuery.isFetchingNextPage || ordersQuery.isFetchingNextPage,
  );

  const fetchNextPage = async () => {
    const promises: Promise<unknown>[] = [];
    if (shouldFetchRequests && requestsQuery.hasNextPage && !requestsQuery.isFetchingNextPage) {
      promises.push(requestsQuery.fetchNextPage());
    }
    if (shouldFetchOrders && ordersQuery.hasNextPage && !ordersQuery.isFetchingNextPage) {
      promises.push(ordersQuery.fetchNextPage());
    }
    await Promise.all(promises);
  };

  return {
    savedList: orderListFallback(access, [
      ...(shouldFetchRequests ? [requestsQuery] : []),
      ...(shouldFetchOrders ? [ordersQuery] : []),
    ], [
      ...(shouldFetchRequests ? [`request:${requestsStatusFilter}:1`] : []),
      ...(shouldFetchOrders ? [`order:${ordersStatusFilter}:1`] : []),
    ]),
    activeTab,
    isSearchingTab,
    isCancelledTab,
    isDisputedTab,
    requests,
    orders,

    // Unified states
    isLoading,
    isError,
    isRefetching,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,

    // Independent request source states (for Cancelled tab)
    requestsLoading: requestsQuery.isLoading,
    requestsRefetching: requestsQuery.isRefetching,
    requestsError: requestsQuery.error,
    isRequestsError: requestsQuery.isError,
    hasNextRequests: Boolean(requestsQuery.hasNextPage),
    isFetchingNextRequests: requestsQuery.isFetchingNextPage,
    fetchNextRequests: () => requestsQuery.fetchNextPage(),
    refetchRequests: () => requestsQuery.refetch(),

    // Independent order source states (for Cancelled tab)
    ordersLoading: ordersQuery.isLoading,
    ordersRefetching: ordersQuery.isRefetching,
    ordersError: ordersQuery.error,
    isOrdersError: ordersQuery.isError,
    hasNextOrders: Boolean(ordersQuery.hasNextPage),
    isFetchingNextOrders: ordersQuery.isFetchingNextPage,
    fetchNextOrders: () => ordersQuery.fetchNextPage(),
    refetchOrders: () => ordersQuery.refetch(),
  };
}

export function useCustomerOrderDetail(orderId?: string) {
  const queryClient = useQueryClient();

  const {
    access,
    order,
    orderQuery,
    historyQuery,
    statusHistory,
    verifyCurrentOrder,
    savedDetail,
    savedTimeline,
  } = useOrderDetailRead('customer', orderId ?? '', Boolean(orderId && orderId !== '224466' && orderId !== 'demo-001'));
  const orderKey = access.key(ordersQueryKeys.orderDetail(orderId ?? ''));

  const workerProfileQuery = useQuery({
    queryKey: access.key(['order-worker-profile', order?.workerUserId, (order as any)?.selectedBidId, order?.serviceRequestId]),
    queryFn: async () => {
      if (!order) {
        return null;
      }

      // 1. Snapshot worker từ Order API nếu có dữ liệu hợp lệ
      const workerSnapshot = (order as any)?.worker;
      if (workerSnapshot?.fullName && typeof workerSnapshot.fullName === 'string' && workerSnapshot.fullName.trim()) {
        return {
          fullName: workerSnapshot.fullName.trim(),
          avatarUrl: workerSnapshot.avatarUrl || undefined,
          rating: typeof workerSnapshot.rating === 'number'
            ? workerSnapshot.rating
            : (typeof workerSnapshot.averageRating === 'number' ? workerSnapshot.averageRating : undefined),
          completedJobsCount: typeof workerSnapshot.completedJobsCount === 'number'
            ? workerSnapshot.completedJobsCount
            : (typeof workerSnapshot.completedOrderCount === 'number' ? workerSnapshot.completedOrderCount : undefined),
          headline: workerSnapshot.headline || undefined,
        };
      }

      let profileData: {
        fullName?: string;
        avatarUrl?: string;
        rating?: number;
        completedJobsCount?: number;
        headline?: string;
      } | null = null;

      // 2. Lấy hồ sơ trực tiếp theo order.workerUserId qua OrdersApi.getWorkerProfile
      if (order.workerUserId) {
        try {
          const profileRes = await OrdersApi.getWorkerProfile(order.workerUserId);
          const rawProfile = profileRes?.data;
          if (rawProfile?.fullName) {
            profileData = {
              fullName: rawProfile.fullName,
              avatarUrl: rawProfile.avatarUrl || undefined,
              rating: typeof rawProfile.averageRating === 'number'
                ? rawProfile.averageRating
                : (typeof (rawProfile as any).rating === 'number' ? (rawProfile as any).rating : undefined),
              completedJobsCount: typeof rawProfile.completedOrderCount === 'number'
                ? rawProfile.completedOrderCount
                : (typeof (rawProfile as any).completedJobsCount === 'number' ? (rawProfile as any).completedJobsCount : undefined),
              headline: rawProfile.headline || undefined,
            };
          }
        }
        catch {
          // ignore và chuyển sang các fallback tiếp theo
        }
      }

      // 3. Fallback / Merge: Lấy chi tiết từ selectedBidId nếu có
      const selectedBidId = (order as any)?.selectedBidId;
      if (selectedBidId) {
        try {
          const res = await OrdersApi.getBidDetail(selectedBidId);
          if (res?.data?.workerProfile) {
            const bidWorker = res.data.workerProfile;
            return {
              fullName: profileData?.fullName || bidWorker.fullName,
              avatarUrl: profileData?.avatarUrl || bidWorker.avatarUrl || undefined,
              rating: typeof profileData?.rating === 'number'
                ? profileData.rating
                : (typeof bidWorker.averageRating === 'number' ? bidWorker.averageRating : undefined),
              completedJobsCount: typeof profileData?.completedJobsCount === 'number'
                ? profileData.completedJobsCount
                : (typeof bidWorker.completedOrderCount === 'number' ? bidWorker.completedOrderCount : undefined),
              headline: profileData?.headline || (bidWorker as any)?.headline || undefined,
            };
          }
        }
        catch {
          // ignore
        }
      }

      // Nếu đã lấy được profile trực tiếp thành công, trả về ngay
      if (profileData?.fullName) {
        return profileData;
      }

      // 4. Fallback: Tìm trong candidates (bidding / recommendations) của serviceRequestId
      if (order.serviceRequestId) {
        try {
          const candRes = await OrdersApi.getCandidates(order.serviceRequestId);
          const biddingItems = candRes?.data?.bidding?.items || [];
          const matchedBid = biddingItems.find(
            (b: any) => b.workerId === order.workerUserId || b.workerUserId === order.workerUserId,
          );
          if (matchedBid?.workerProfile) {
            return {
              fullName: matchedBid.workerProfile.fullName,
              avatarUrl: matchedBid.workerProfile.avatarUrl || undefined,
              rating: typeof matchedBid.workerProfile.averageRating === 'number' ? matchedBid.workerProfile.averageRating : undefined,
              completedJobsCount: typeof matchedBid.workerProfile.completedOrderCount === 'number' ? matchedBid.workerProfile.completedOrderCount : undefined,
              headline: (matchedBid.workerProfile as any)?.headline || undefined,
            };
          }

          const recItems = candRes?.data?.matching?.recommendations || [];
          const matchedRec = recItems.find(
            (r: any) => r.workerId === order.workerUserId || r.workerUserId === order.workerUserId,
          );
          if (matchedRec?.workerProfile) {
            return {
              fullName: matchedRec.workerProfile.fullName,
              avatarUrl: matchedRec.workerProfile.avatarUrl || undefined,
              rating: typeof matchedRec.workerProfile.averageRating === 'number' ? matchedRec.workerProfile.averageRating : undefined,
              completedJobsCount: typeof matchedRec.workerProfile.completedOrderCount === 'number' ? matchedRec.workerProfile.completedOrderCount : undefined,
              headline: (matchedRec.workerProfile as any)?.headline || undefined,
            };
          }
        }
        catch {
          // ignore and fall back to request bids
        }

        try {
          const res = await OrdersApi.getRequestBids(order.serviceRequestId);
          const rawItems = (res?.data as any)?.items || res?.data || [];
          const items = Array.isArray(rawItems) ? rawItems : [];
          const matched = items.find((b: any) => b.workerId === order.workerUserId || b.workerUserId === order.workerUserId);
          if (matched?.workerProfile) {
            return {
              fullName: matched.workerProfile.fullName,
              avatarUrl: matched.workerProfile.avatarUrl || undefined,
              rating: typeof matched.workerProfile.averageRating === 'number' ? matched.workerProfile.averageRating : undefined,
              completedJobsCount: typeof matched.workerProfile.completedOrderCount === 'number' ? matched.workerProfile.completedOrderCount : undefined,
              headline: (matched.workerProfile as any)?.headline || undefined,
            };
          }
        }
        catch {
          // ignore
        }
      }

      return null;
    },
    enabled: access.online && access.focused && Boolean(order),
    staleTime: 60000,
  });

  const confirmCompletionMutation = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      if (!orderId) {
        throw new Error('Order ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.confirmCompletion(orderId));
    },
    onSuccess: (updatedOrder) => {
      queryClient.setQueryData(orderKey, updatedOrder);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const requestReworkMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (reason: string) => {
      if (!orderId) {
        throw new Error('Order ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.requestRework(orderId, reason));
    },
    onSuccess: (updatedOrder) => {
      queryClient.setQueryData(orderKey, updatedOrder);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const cancelOrderMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payload?: string | { reason: string; inspectionReportId: string }) => {
      if (!orderId) {
        throw new Error('Order ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => typeof payload === 'object'
        ? OrdersApi.cancelOrder(orderId, payload.reason, payload.inspectionReportId)
        : OrdersApi.cancelOrder(orderId, payload));
    },
    onSuccess: (updatedOrder) => {
      queryClient.setQueryData(orderKey, updatedOrder);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const openDisputeMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payload: string | OpenDisputePayload) => {
      if (!orderId) {
        throw new Error('Order ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.openDispute(orderId, payload));
    },
    onSuccess: (updatedOrder) => {
      queryClient.setQueryData(orderKey, updatedOrder);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  return {
    order,
    savedDetail,
    savedTimeline,
    verifyCurrentOrder,
    assertOnline: access.assertOnline,
    worker: order ? workerProfileQuery.data || (order as any).worker || null : null,
    statusHistory,
    isLoading: orderQuery.isLoading,
    isRefetching: orderQuery.isRefetching,
    isError: orderQuery.isError,
    error: orderQuery.error,
    refetch: async () => {
      if (access.online) {
        await Promise.all([
          orderQuery.refetch(),
          order ? historyQuery.refetch() : undefined,
          order ? workerProfileQuery.refetch() : undefined,
        ]);
      }
    },
    confirmCompletion: confirmCompletionMutation.mutateAsync,
    isConfirming: confirmCompletionMutation.isPending,
    requestRework: requestReworkMutation.mutateAsync,
    isRequestingRework: requestReworkMutation.isPending,
    cancelOrder: cancelOrderMutation.mutateAsync,
    isCancelling: cancelOrderMutation.isPending,
    openDispute: openDisputeMutation.mutateAsync,
    isDisputing: openDisputeMutation.isPending,
  };
}
