import queryString from "query-string";
import http from "@/shared/api/http";
import type { SuccessResponse } from "@/shared/constants/type";
import type {
  AdminDisputeDecisionResponse,
  AdminDisputeListResponse,
  DisputeOrderDetail,
  DisputeQuery,
  DisputeReconciliationItem,
  DisputeReconciliationListResponse,
  DisputeReconciliationQuery,
  DisputeResolutionSummary,
  ResolveDisputePayload,
} from "../types";

const BASE_PATH = "/api/disputes";

function normalizeReconciliationList(
  raw: unknown,
  fallbackPage: number,
  fallbackLimit: number,
): DisputeReconciliationListResponse {
  if (Array.isArray(raw)) {
    return {
      items: raw as DisputeReconciliationItem[],
      pagination: {
        page: fallbackPage,
        limit: fallbackLimit,
        total: raw.length,
        totalPages: 1,
      },
    };
  }

  const record = (raw && typeof raw === "object" ? raw : {}) as {
    items?: DisputeReconciliationItem[];
    data?: DisputeReconciliationItem[];
    pagination?: {
      page?: number;
      limit?: number;
      total?: number;
      totalPages?: number;
    };
    meta?: {
      page?: number;
      limit?: number;
      total?: number;
      totalPages?: number;
    };
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };

  const items = Array.isArray(record.items)
    ? record.items
    : Array.isArray(record.data)
      ? record.data
      : [];

  const meta = record.pagination ?? record.meta;
  const page = Number(meta?.page ?? record.page ?? fallbackPage) || 1;
  const limit = Number(meta?.limit ?? record.limit ?? fallbackLimit) || 20;
  const total = Number(meta?.total ?? record.total ?? items.length) || 0;
  const totalPages = Math.max(
    1,
    Number(
      meta?.totalPages ??
        record.totalPages ??
        (limit > 0 ? Math.ceil(total / limit) : 1),
    ) || 1,
  );

  return {
    items,
    pagination: { page, limit, total, totalPages },
  };
}

const disputesApiRequest = {
  list: (query: DisputeQuery) =>
    http.get<SuccessResponse<AdminDisputeListResponse>>(
      `${BASE_PATH}?${queryString.stringify(query, {
        skipEmptyString: true,
        skipNull: true,
      })}`,
      { baseUrl: "", cache: "no-store" },
    ),

  orderDetail: (orderId: string) =>
    http.get<SuccessResponse<DisputeOrderDetail>>(
      `${BASE_PATH}/${encodeURIComponent(orderId)}`,
      { baseUrl: "", cache: "no-store" },
    ),

  resolve: (orderId: string, payload: ResolveDisputePayload) =>
    http.post<SuccessResponse<AdminDisputeDecisionResponse>>(
      `${BASE_PATH}/${encodeURIComponent(orderId)}/resolve`,
      payload,
      { baseUrl: "" },
    ),

  resolutionDetail: (resolutionId: string) =>
    http.get<SuccessResponse<DisputeResolutionSummary>>(
      `${BASE_PATH}/resolutions/${encodeURIComponent(resolutionId)}`,
      { baseUrl: "", cache: "no-store" },
    ),

  listReconciliations: async (query: DisputeReconciliationQuery) => {
    const response = await http.get<SuccessResponse<unknown>>(
      `${BASE_PATH}/reconciliations?${queryString.stringify(query, {
        skipEmptyString: true,
        skipNull: true,
      })}`,
      { baseUrl: "", cache: "no-store" },
    );
    return {
      ...response,
      payload: {
        ...response.payload,
        data: normalizeReconciliationList(
          response.payload.data,
          query.page,
          query.limit,
        ),
      },
    };
  },

  replayReconciliation: (eventId: string) =>
    http.post<SuccessResponse<DisputeReconciliationItem | null>>(
      `${BASE_PATH}/reconciliations/${encodeURIComponent(eventId)}/replay`,
      {},
      { baseUrl: "" },
    ),
};

export default disputesApiRequest;
