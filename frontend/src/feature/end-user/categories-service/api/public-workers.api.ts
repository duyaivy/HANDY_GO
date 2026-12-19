import queryString from "query-string";
import http from "@/shared/api/http";
import { serviceReviewsSchema, type ServiceReviewParams } from "../types/public-service-reviews";
import type {
  PublicServiceWorkerCountsResponse,
  PublicServiceWorkersQueryParams,
  PublicServiceWorkersResponse,
  PublicWorkerProfileResponse,
  PublicWorkerReviewsQueryParams,
  PublicWorkerReviewsResponse,
} from "../types/public-workers.types";

const MAX_WORKER_COUNT_BATCH = 100;

const publicRequestOptions = {
  skipAuthRefresh: true,
  skipForbiddenToast: true,
} as const;

const publicWorkersApi = {
  async getServiceReviews(
    serviceId: string,
    { page, limit, rating, hasComment, sortBy }: ServiceReviewParams,
    signal?: AbortSignal,
  ) {
    const query = queryString.stringify({ page, limit, rating, hasComment, sortBy });
    const { payload } = await http.get<unknown>(
      `public/services/${encodeURIComponent(serviceId)}/reviews?${query}`,
      { ...publicRequestOptions, signal },
    );
    return serviceReviewsSchema.parse(payload);
  },

  async getServiceWorkerCounts(
    serviceIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<Record<string, number>> {
    const uniqueIds = [
      ...new Set(serviceIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (uniqueIds.length === 0) {
      return {};
    }

    const chunks: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += MAX_WORKER_COUNT_BATCH) {
      chunks.push(uniqueIds.slice(index, index + MAX_WORKER_COUNT_BATCH));
    }

    const responses = await Promise.all(
      chunks.map((chunk) =>
        http.get<PublicServiceWorkerCountsResponse>(
          `public/services/worker-counts?${queryString.stringify({
            serviceIds: chunk.join(","),
          })}`,
          { ...publicRequestOptions, signal },
        ),
      ),
    );

    const merged: Record<string, number> = {};
    for (const response of responses) {
      const counts = response.payload?.data?.counts;
      if (counts && typeof counts === "object") {
        for (const [serviceId, count] of Object.entries(counts)) {
          if (typeof count === "number" && Number.isFinite(count)) {
            merged[serviceId] = Math.max(0, count);
          }
        }
      }
    }
    return merged;
  },

  async listWorkersByService(
    serviceId: string,
    params: PublicServiceWorkersQueryParams,
    signal?: AbortSignal,
  ): Promise<PublicServiceWorkersResponse["data"]> {
    const hasLat =
      typeof params.latitude === "number" && Number.isFinite(params.latitude);
    const hasLon =
      typeof params.longitude === "number" && Number.isFinite(params.longitude);

    const cleanQuery: Record<string, string | number> = {
      sortBy: params.sortBy ?? "rating",
      sortOrder: params.sortOrder ?? "desc",
      page: params.page ?? 1,
      limit: params.limit ?? 10,
    };

    if (hasLat && hasLon) {
      cleanQuery.latitude = params.latitude as number;
      cleanQuery.longitude = params.longitude as number;
    }

    if (
      typeof params.minRating === "number" &&
      Number.isFinite(params.minRating)
    ) {
      cleanQuery.minRating = params.minRating;
    }

    const { payload } = await http.get<PublicServiceWorkersResponse>(
      `public/services/${encodeURIComponent(serviceId)}/workers?${queryString.stringify(cleanQuery)}`,
      { ...publicRequestOptions, signal },
    );

    return payload.data;
  },

  async getWorkerProfile(
    workerId: string,
    signal?: AbortSignal,
  ): Promise<PublicWorkerProfileResponse["data"]> {
    const { payload } = await http.get<PublicWorkerProfileResponse>(
      `public/workers/${encodeURIComponent(workerId)}`,
      { ...publicRequestOptions, signal },
    );

    return payload.data;
  },

  async getWorkerReviews(
    workerId: string,
    params: PublicWorkerReviewsQueryParams,
    signal?: AbortSignal,
  ): Promise<PublicWorkerReviewsResponse> {
    const cleanQuery: Record<string, string | number | boolean> = {
      sortBy: params.sortBy ?? "newest",
      page: params.page ?? 1,
      limit: params.limit ?? 10,
    };

    if (typeof params.rating === "number" && Number.isFinite(params.rating)) {
      cleanQuery.rating = params.rating;
    }
    if (params.serviceId?.trim()) {
      cleanQuery.serviceId = params.serviceId.trim();
    }
    if (typeof params.hasMedia === "boolean") {
      cleanQuery.hasMedia = params.hasMedia;
    }

    const { payload } = await http.get<PublicWorkerReviewsResponse>(
      `public/workers/${encodeURIComponent(workerId)}/reviews?${queryString.stringify(cleanQuery)}`,
      { ...publicRequestOptions, signal },
    );

    return payload;
  },
};

export default publicWorkersApi;
