import type { BookingProposal, OpenDisputePayload, Order, UploadEvidencePayload } from '../types/order.types';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { OrdersApi } from '../api/orders.api';
import { extractItems, getNextPageFromResponse } from './order-pages';
import { invalidateOrderRelatedQueries, ordersQueryKeys } from './orders-query-keys';
import { useOrderDetailRead } from './use-order-detail-read';
import { orderListFallback, useOrderReadAccess } from './use-order-read-access';

export function useWorkerJobs() {
  const access = useOrderReadAccess('worker');
  const proposalStatusFilter = 'proposed';
  const orderStatusFilter = 'created,confirmed,in_progress,awaiting_customer_confirmation,disputed';

  // Lấy danh sách Proposals với server filter + infinite pagination
  const proposalsQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.workerProposals({ status: proposalStatusFilter })),
    queryFn: ({ pageParam, signal }) => access.request(() => OrdersApi.getMyWorkerProposals({
      page: pageParam,
      limit: 10,
      status: proposalStatusFilter,
    }), signal),
    enabled: access.online && access.focused,
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: access.online && access.focused ? 4000 : false,
    refetchIntervalInBackground: false,
  });

  // Lấy danh sách Active Orders với server filter + infinite pagination
  const ordersQuery = useInfiniteQuery({
    queryKey: access.key(ordersQueryKeys.workerOrders({ status: orderStatusFilter })),
    queryFn: ({ pageParam, signal }) => access.readPage(signal, () => OrdersApi.getMyOrders({
      page: pageParam,
      limit: 10,
      status: orderStatusFilter,
      role: 'worker',
    }), { kind: 'order', filter: orderStatusFilter, page: pageParam }),
    enabled: access.online && access.focused,
    initialPageParam: 1,
    getNextPageParam: getNextPageFromResponse,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: access.online && access.focused ? 5000 : false,
    refetchIntervalInBackground: false,
  });

  const proposalsData = proposalsQuery.data;
  const proposals: BookingProposal[] = React.useMemo(() => {
    if (!proposalsData?.pages) {
      return [];
    }
    const all = proposalsData.pages.flatMap(p => extractItems<BookingProposal>(p));
    // Safe client-side deduplication / sanity filter
    return all.filter(p => p.status === 'proposed');
  }, [proposalsData]);

  const ordersData = ordersQuery.data;
  const activeOrders: Order[] = React.useMemo(() => {
    if (!ordersData?.pages) {
      return [];
    }
    const all = ordersData.pages.flatMap(p => extractItems<Order>(p));
    return all.filter(o => o.status !== 'completed' && o.status !== 'cancelled');
  }, [ordersData]);

  const isRefetching = proposalsQuery.isRefetching || ordersQuery.isRefetching;

  const refetch = async () => {
    await Promise.all([proposalsQuery.refetch(), ordersQuery.refetch()]);
  };

  return {
    savedOrders: orderListFallback(access, [ordersQuery], [`order:${orderStatusFilter}:1`]),
    isOnline: access.online,
    proposals,
    activeOrders,
    isLoadingOrders: ordersQuery.isLoading,
    isLoadingProposals: proposalsQuery.isLoading,
    isRefetching,
    refetch,

    // Infinite query pagination helpers
    hasNextProposals: Boolean(proposalsQuery.hasNextPage),
    isFetchingNextProposals: proposalsQuery.isFetchingNextPage,
    fetchNextProposals: () => proposalsQuery.fetchNextPage(),

    hasNextOrders: Boolean(ordersQuery.hasNextPage),
    isFetchingNextOrders: ordersQuery.isFetchingNextPage,
    fetchNextOrders: () => ordersQuery.fetchNextPage(),
  };
}

export function useAcceptProposal() {
  const queryClient = useQueryClient();
  const access = useOrderReadAccess('worker');

  return useMutation({
    networkMode: 'always',
    mutationFn: async (proposalId: string) => {
      access.assertOnline();
      const proposal = await access.request(() => OrdersApi.getProposalDetail(proposalId));
      if (proposal.status !== 'proposed' || proposal.workerUserId !== access.scope?.userId) {
        throw new Error('Đề xuất đã thay đổi. Vui lòng tải lại danh sách.');
      }
      return access.request(() => OrdersApi.acceptProposal(proposalId));
    },
    onSuccess: () => {
      invalidateOrderRelatedQueries(queryClient);
    },
  });
}

export function useWorkerJobDetail(jobId?: string) {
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
  } = useOrderDetailRead('worker', jobId ?? '', Boolean(jobId && jobId !== 'JOB-1020'));
  const orderKey = access.key(ordersQueryKeys.orderDetail(jobId ?? ''));

  const confirmReadinessMutation = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.confirmReadiness(jobId));
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(orderKey, updated);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const startOrderMutation = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.startOrder(jobId));
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(orderKey, updated);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const uploadEvidenceMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payload: UploadEvidencePayload) => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.uploadEvidence(jobId, payload));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: orderKey });
    },
  });

  const uploadMultipleEvidencesMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payloads: UploadEvidencePayload[]) => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return Promise.all(payloads.map(payload => access.request(() => OrdersApi.uploadEvidence(jobId, payload))));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: orderKey });
    },
  });

  const deleteEvidenceMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (evidenceId: string) => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.deleteEvidence(jobId, evidenceId));
    },
    onSuccess: (_result, evidenceId) => {
      queryClient.setQueryData<Order>(
        orderKey,
        current => current
          ? { ...current, evidences: current.evidences?.filter(evidence => evidence.id !== evidenceId) }
          : current,
      );
      queryClient.invalidateQueries({ queryKey: orderKey });
      queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all });
    },
  });

  const finishOrderMutation = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.finishOrder(jobId));
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(orderKey, updated);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  const openDisputeMutation = useMutation({
    networkMode: 'always',
    mutationFn: async (payload: string | OpenDisputePayload) => {
      if (!jobId) {
        throw new Error('Job ID is required');
      }
      await verifyCurrentOrder();
      return access.request(() => OrdersApi.openDispute(jobId, payload));
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(orderKey, updated);
      invalidateOrderRelatedQueries(queryClient);
    },
  });

  return {
    order,
    savedDetail,
    savedTimeline,
    verifyCurrentOrder,
    assertOnline: access.assertOnline,
    statusHistory,
    isLoading: orderQuery.isLoading,
    isRefetching: orderQuery.isRefetching,
    refetch: async () => {
      const result = await orderQuery.refetch();
      if (access.online && result.isSuccess && order) {
        await historyQuery.refetch();
      }
      return result;
    },
    confirmReadiness: confirmReadinessMutation.mutateAsync,
    isConfirmingReadiness: confirmReadinessMutation.isPending,
    startOrder: startOrderMutation.mutateAsync,
    isStartingOrder: startOrderMutation.isPending,
    uploadEvidence: uploadEvidenceMutation.mutateAsync,
    isUploadingEvidence: uploadEvidenceMutation.isPending,
    uploadMultipleEvidences: uploadMultipleEvidencesMutation.mutateAsync,
    isUploadingMultipleEvidences: uploadMultipleEvidencesMutation.isPending,
    deleteEvidence: deleteEvidenceMutation.mutateAsync,
    isDeletingEvidence: deleteEvidenceMutation.isPending,
    finishOrder: finishOrderMutation.mutateAsync,
    isFinishingOrder: finishOrderMutation.isPending,
    openDispute: openDisputeMutation.mutateAsync,
    isDisputing: openDisputeMutation.isPending,
  };
}
