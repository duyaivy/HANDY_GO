
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import disputesApiRequest from "../api/disputes.api";
import type {
  DisputeQuery,
  DisputeReconciliationQuery,
  ResolveDisputePayload,
} from "../types";

export const DISPUTE_QUERY_KEY = ["disputes"] as const;

export const useDisputeListQuery = (queryConfig: DisputeQuery, enabled = true) =>
  useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "list", queryConfig],
    queryFn: async () =>
      (await disputesApiRequest.list(queryConfig)).payload.data,
    placeholderData: keepPreviousData,
    enabled,
  });

// Tìm chính xác khiếu nại khi điều hướng từ Quản lý đơn hàng.
export const useDisputeByOrderQuery = (
  orderId?: string,
  orderCode?: string,
) =>
  useQuery({
    queryKey: [
      ...DISPUTE_QUERY_KEY,
      "by-order",
      orderId,
      orderCode,
    ],
    queryFn: async ({ signal }) => {
      if (!orderId || !orderCode) {
        throw new Error("Thiếu thông tin đơn hàng.");
      }

      let page = 1;

      while (true) {
        signal.throwIfAborted();

        const response = await disputesApiRequest.list({
          page,
          limit: 100,
          search: orderCode,
        });

        signal.throwIfAborted();

        const data = response.payload.data;

        const matched = data.items.find(
          (item) => item.orderId === orderId,
        );

        if (matched) {
          return matched;
        }

        if (page >= data.pagination.totalPages) {
          return null;
        }

        page += 1;
      }
    },
    enabled: Boolean(orderId && orderCode),
    staleTime: 0,
    refetchOnMount: "always",
  });

export const useDisputeOrderDetailQuery = (orderId?: string) =>
  useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "order-detail", orderId],
    queryFn: async () => {
      if (!orderId) throw new Error("Thiếu mã đơn hàng");
      return (await disputesApiRequest.orderDetail(orderId)).payload.data;
    },
    enabled: Boolean(orderId),
  });

export const useDisputeResolutionQuery = (resolutionId?: string) =>
  useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "resolution", resolutionId],
    queryFn: async () => {
      if (!resolutionId) throw new Error("Thiếu mã quyết định xử lý");
      return (await disputesApiRequest.resolutionDetail(resolutionId)).payload
        .data;
    },
    enabled: Boolean(resolutionId),
  });

export const useResolveDisputeMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      orderId,
      payload,
    }: {
      orderId: string;
      payload: ResolveDisputePayload;
    }) => disputesApiRequest.resolve(orderId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: DISPUTE_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
};

export const useDisputeReconciliationListQuery = (
  queryConfig: DisputeReconciliationQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "reconciliations", queryConfig],
    queryFn: async () =>
      (await disputesApiRequest.listReconciliations(queryConfig)).payload.data,
    placeholderData: keepPreviousData,
    enabled,
  });

export const useReplayDisputeReconciliationMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (eventId: string) =>
      disputesApiRequest.replayReconciliation(eventId),

    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: DISPUTE_QUERY_KEY,
        }),
        queryClient.invalidateQueries({
          queryKey: ["orders"],
        }),
      ]);
    },
  });
};
