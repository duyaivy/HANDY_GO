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

function isValidReconciliationItem(
  item: unknown,
): item is DisputeReconciliationItem {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.eventId === "string" &&
    candidate.eventId.length > 0 &&
    typeof candidate.status === "string" &&
    candidate.status.length > 0
  );
}

function parsePaginationNumber(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function normalizeReconciliationList(
  raw: unknown,
  fallbackPage: number,
  fallbackLimit: number,
): DisputeReconciliationListResponse {
  if (Array.isArray(raw)) {
    if (!raw.every(isValidReconciliationItem)) {
      throw new Error("Dữ liệu đối soát hoàn tiền không đúng định dạng.");
    }
    return {
      items: raw,
      pagination: {
        page: fallbackPage,
        limit: fallbackLimit,
        total: raw.length,
        totalPages: 1,
      },
    };
  }

  if (!raw || typeof raw !== "object") {
    throw new Error("Dữ liệu đối soát hoàn tiền từ Backend không đúng định dạng.");
  }

  const record = raw as Record<string, unknown>;
  const rawItems =
    record.items !== undefined
      ? record.items
      : record.data !== undefined
        ? record.data
        : undefined;

  if (!Array.isArray(rawItems) || !rawItems.every(isValidReconciliationItem)) {
    throw new Error("Dữ liệu đối soát hoàn tiền từ Backend không đúng định dạng.");
  }

  const metaSource =
    record.pagination !== undefined ? record.pagination : record.meta;
  if (
    metaSource !== undefined &&
    (!metaSource || typeof metaSource !== "object" || Array.isArray(metaSource))
  ) {
    throw new Error("Thông tin phân trang đối soát không đúng định dạng.");
  }
  const meta = (metaSource ?? {}) as Record<string, unknown>;

  const page = parsePaginationNumber(meta.page ?? record.page) ?? fallbackPage;
  const limit =
    parsePaginationNumber(meta.limit ?? record.limit) ?? fallbackLimit;
  const total =
    parsePaginationNumber(meta.total ?? record.total) ?? rawItems.length;
  const totalPages = Math.max(
    1,
    parsePaginationNumber(meta.totalPages ?? record.totalPages) ??
      (limit > 0 ? Math.ceil(total / limit) : 1),
  );

  if (page < 1 || limit < 1 || total < 0) {
    throw new Error("Giá trị phân trang đối soát không hợp lệ.");
  }

  return {
    items: rawItems,
    pagination: { page, limit, total, totalPages },
  };
}

export type DisputeApiRequestOptions = {
  signal?: AbortSignal;
};

const disputesApiRequest = {
  list: (query: DisputeQuery, options?: DisputeApiRequestOptions) =>
    http.get<SuccessResponse<AdminDisputeListResponse>>(
      `${BASE_PATH}?${queryString.stringify(query, {
        arrayFormat: "none",
        skipEmptyString: true,
        skipNull: true,
      })}`,
      { baseUrl: "", cache: "no-store", signal: options?.signal },
    ),

  orderDetail: (orderId: string, options?: DisputeApiRequestOptions) =>
    http.get<SuccessResponse<DisputeOrderDetail>>(
      `${BASE_PATH}/${encodeURIComponent(orderId)}`,
      { baseUrl: "", cache: "no-store", signal: options?.signal },
    ),

  resolve: (orderId: string, payload: ResolveDisputePayload) =>
    http.post<SuccessResponse<AdminDisputeDecisionResponse>>(
      `${BASE_PATH}/${encodeURIComponent(orderId)}/resolve`,
      payload,
      { baseUrl: "" },
    ),

  resolutionDetail: (
    resolutionId: string,
    options?: DisputeApiRequestOptions,
  ) =>
    http.get<SuccessResponse<DisputeResolutionSummary>>(
      `${BASE_PATH}/resolutions/${encodeURIComponent(resolutionId)}`,
      { baseUrl: "", cache: "no-store", signal: options?.signal },
    ),

  listReconciliations: async (
    query: DisputeReconciliationQuery,
    options?: DisputeApiRequestOptions,
  ) => {
    const response = await http.get<SuccessResponse<unknown>>(
      `${BASE_PATH}/reconciliations?${queryString.stringify(query, {
        arrayFormat: "none",
        skipEmptyString: true,
        skipNull: true,
      })}`,
      { baseUrl: "", cache: "no-store", signal: options?.signal },
    );
    if (
      !response.payload ||
      typeof response.payload !== "object" ||
      !("data" in response.payload)
    ) {
      throw new Error("Phản hồi đối soát hoàn tiền từ Backend không hợp lệ.");
    }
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
