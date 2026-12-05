"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCategoryDetailQuery } from "@/feature/catagories/hooks/use-categories";
import { ServiceCategory, ServiceItem } from "../types";
import {
  ResolvedParentCategorySuggestions,
  resolveParentCategorySuggestions,
} from "../utils/category-suggestions";

export interface UseResolvedParentCategorySuggestionsParams {
  targetCategoryId: string;
  enabled: boolean;
  serviceDetail?: ServiceItem | null;
  serviceDetailUpdatedAt?: number;
  service?: ServiceItem | null;
  serviceUpdatedAt?: number;
  categories: ServiceCategory[];
  categoriesUpdatedAt?: number;
}

export interface UseResolvedParentCategorySuggestionsResult
  extends ResolvedParentCategorySuggestions {
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

/**
 * Shared hook ensuring AddServiceModal, DetailServiceModal, and EditServiceModal
 * resolve parent category suggestionGroups consistently across category detail,
 * service detail, and categories list caches.
 */
export function useResolvedParentCategorySuggestions({
  targetCategoryId,
  enabled,
  serviceDetail,
  serviceDetailUpdatedAt = 0,
  service,
  serviceUpdatedAt = 0,
  categories,
  categoriesUpdatedAt,
}: UseResolvedParentCategorySuggestionsParams): UseResolvedParentCategorySuggestionsResult {
  const queryClient = useQueryClient();

  const categoryDetailQuery = useCategoryDetailQuery(
    targetCategoryId || undefined,
    enabled && Boolean(targetCategoryId),
  );

  // Derive latest categories list timestamp from QueryClient if caller omitted it.
  let effectiveCategoriesUpdatedAt = categoriesUpdatedAt ?? 0;
  if (categoriesUpdatedAt === undefined) {
    const listQueries = queryClient.getQueryCache().findAll({
      queryKey: ["categories"],
    });
    for (const query of listQueries) {
      if (query.queryKey[1] !== "detail") {
        effectiveCategoriesUpdatedAt = Math.max(
          effectiveCategoriesUpdatedAt,
          query.state.dataUpdatedAt ?? 0,
        );
      }
    }
  }

  const resolved = resolveParentCategorySuggestions({
    targetCategoryId,
    categoryDetail: categoryDetailQuery?.data,
    categoryDetailUpdatedAt: categoryDetailQuery?.dataUpdatedAt ?? 0,
    serviceDetail,
    serviceDetailUpdatedAt,
    service,
    serviceUpdatedAt,
    categories,
    categoriesUpdatedAt: effectiveCategoriesUpdatedAt,
  });

  const hasResolvedGroups = resolved.suggestionGroups !== undefined;

  return {
    ...resolved,
    isLoading: Boolean(
      enabled &&
        targetCategoryId &&
        !hasResolvedGroups &&
        categoryDetailQuery?.isPending,
    ),
    isError: Boolean(
      enabled &&
        targetCategoryId &&
        !hasResolvedGroups &&
        categoryDetailQuery?.isError,
    ),
    refetch: () => {
      void categoryDetailQuery?.refetch?.();
    },
  };
}
