
import { useEffect, useRef } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import disputesApiRequest from "../api/disputes.api";
import { normalizeFilterValues } from "@/shared/api/filter-values";
import type {
  DisputeQuery,
  DisputeReconciliationQuery,
  ResolveDisputePayload,
} from "../types";

export const DISPUTE_QUERY_KEY = ["disputes"] as const;

export const useDisputeListQuery = (filters: DisputeQuery, enabled = true) => {
  const queryConfig = {
    ...filters,
    previousStatus: normalizeFilterValues(filters.previousStatus),
  };
  return useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "list", queryConfig],
    queryFn: async ({ signal }) =>
      (await disputesApiRequest.list(queryConfig, { signal })).payload.data,
    placeholderData: keepPreviousData,
    enabled,
  });
};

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

        const response = await disputesApiRequest.list(
          {
            page,
            limit: 100,
            search: orderCode,
          },
          { signal },
        );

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
    queryFn: async ({ signal }) => {
      if (!orderId) throw new Error("Thiếu mã đơn hàng");
      return (await disputesApiRequest.orderDetail(orderId, { signal }))
        .payload.data;
    },
    enabled: Boolean(orderId),
  });

export const DEFAULT_REFUND_PENDING_POLL_INTERVAL_MS = 5000;

export interface UseDisputeResolutionQueryOptions {
  pollWhilePending?: boolean;
  pollIntervalMs?: number;
}

export const useDisputeResolutionQuery = (
  resolutionId?: string,
  options?: UseDisputeResolutionQueryOptions,
) => {
  const queryClient = useQueryClient();
  const pollWhilePending = options?.pollWhilePending ?? false;
  const pollIntervalMs =
    options?.pollIntervalMs ?? DEFAULT_REFUND_PENDING_POLL_INTERVAL_MS;

  const query = useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "resolution", resolutionId],
    queryFn: async ({ signal }) => {
      if (!resolutionId) throw new Error("Thiếu mã quyết định xử lý");
      return (
        await disputesApiRequest.resolutionDetail(resolutionId, { signal })
      ).payload.data;
    },
    enabled: Boolean(resolutionId),
    refetchInterval: (currentQuery) => {
      if (!pollWhilePending) return false;
      const state = currentQuery.state.data?.state;
      return !state || state === "refund_pending" ? pollIntervalMs : false;
    },
    refetchIntervalInBackground: false,
  });

  const previousRef = useRef<{ resolutionId?: string; state?: string }>({});
  const dataResolutionId = query.data?.resolutionId;
  const dataState = query.data?.state;

  // Khi refund_pending chuyển sang trạng thái kết thúc, đồng bộ lại dispute và đơn hàng.
  useEffect(() => {
    const previous = previousRef.current;
    if (
      resolutionId &&
      dataResolutionId === resolutionId &&
      previous.resolutionId === resolutionId &&
      previous.state === "refund_pending" &&
      dataState &&
      dataState !== "refund_pending"
    ) {
      void queryClient.invalidateQueries({
        queryKey: DISPUTE_QUERY_KEY,
        predicate: (targetQuery) => targetQuery.queryKey[1] !== "resolution",
      });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    }

    previousRef.current = {
      resolutionId: dataResolutionId ?? resolutionId,
      state: dataState,
    };
  }, [resolutionId, dataResolutionId, dataState, queryClient]);

  return query;
};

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
  filters: DisputeReconciliationQuery,
  enabled = true,
) => {
  const queryConfig = { ...filters, status: normalizeFilterValues(filters.status) };
  return useQuery({
    queryKey: [...DISPUTE_QUERY_KEY, "reconciliations", queryConfig],
    queryFn: async ({ signal }) =>
      (await disputesApiRequest.listReconciliations(queryConfig, { signal }))
        .payload.data,
    placeholderData: keepPreviousData,
    enabled,
  });
};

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
