import { keepPreviousData, useQuery } from "@tanstack/react-query";
import publicWorkersApi from "../api/public-workers.api";
import type { ServiceReviewParams } from "../types/public-service-reviews";
import type {
  PublicServiceWorkersQueryParams,
  PublicWorkerReviewsQueryParams,
} from "../types/public-workers.types";

export function usePublicServiceReviewsQuery(serviceId: string, params: ServiceReviewParams) {
  return useQuery({
    queryKey: ["public-service-reviews", serviceId, params],
    queryFn: ({ signal }) => publicWorkersApi.getServiceReviews(serviceId, params, signal),
    enabled: Boolean(serviceId),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function usePublicServiceWorkerCountsQuery(
  serviceIds: readonly string[],
  enabled = true,
) {
  const normalizedIds = [
    ...new Set(serviceIds.map((id) => id.trim()).filter(Boolean)),
  ].sort();

  return useQuery({
    queryKey: ["public-services", "worker-counts", normalizedIds],
    queryFn: ({ signal }) =>
      publicWorkersApi.getServiceWorkerCounts(normalizedIds, signal),
    enabled: enabled && normalizedIds.length > 0,
    staleTime: 60_000,
    retry: false,
  });
}

export function usePublicServiceWorkersQuery(
  serviceId: string,
  params: PublicServiceWorkersQueryParams,
  enabled = true,
) {
  const normalizedParams: PublicServiceWorkersQueryParams = {
    sortBy: params.sortBy ?? "rating",
    sortOrder: params.sortOrder ?? "desc",
    page: params.page ?? 1,
    limit: params.limit ?? 10,
    ...(typeof params.minRating === "number"
      ? { minRating: params.minRating }
      : {}),
    ...(typeof params.latitude === "number" &&
    typeof params.longitude === "number"
      ? { latitude: params.latitude, longitude: params.longitude }
      : {}),
  };

  return useQuery({
    queryKey: ["public-service-workers", serviceId, normalizedParams],
    queryFn: ({ signal }) =>
      publicWorkersApi.listWorkersByService(serviceId, normalizedParams, signal),
    enabled: enabled && Boolean(serviceId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function usePublicWorkerProfileQuery(
  workerId: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ["public-worker-profile", workerId],
    queryFn: ({ signal }) =>
      publicWorkersApi.getWorkerProfile(workerId as string, signal),
    enabled: enabled && Boolean(workerId),
    retry: false,
  });
}

export function usePublicWorkerReviewsQuery(
  workerId: string | null,
  params: PublicWorkerReviewsQueryParams,
  enabled = true,
) {
  const normalizedParams: PublicWorkerReviewsQueryParams = {
    sortBy: params.sortBy ?? "newest",
    page: params.page ?? 1,
    limit: params.limit ?? 5,
    ...(typeof params.rating === "number" ? { rating: params.rating } : {}),
    ...(params.serviceId?.trim() ? { serviceId: params.serviceId.trim() } : {}),
    ...(typeof params.hasMedia === "boolean"
      ? { hasMedia: params.hasMedia }
      : {}),
  };

  return useQuery({
    queryKey: ["public-worker-reviews", workerId, normalizedParams],
    queryFn: ({ signal }) =>
      publicWorkersApi.getWorkerReviews(
        workerId as string,
        normalizedParams,
        signal,
      ),
    enabled: enabled && Boolean(workerId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}
