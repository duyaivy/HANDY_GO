"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useQuery } from "@tanstack/react-query";
import categoryApiRequest from "@/feature/catagories/api/category.api";
import type { CategoryResType } from "@/feature/catagories/schema/category.schema";
import { useServiceListQuery } from "@/feature/services/hooks/use-services";
import { usePublicServiceWorkerCountsQuery } from "../hooks/use-public-workers";

import {
  buildServicesListHref,
  buildServicesListQueryString,
  parseServicesListStateFromSearchParams,
  saveServicesListReturnQuery,
  type PublicServicesListState,
} from "../utils/public-service-utils";
import { CategoryServiceNavbar } from "./CategoryServiceNavbar";
import { ServiceDiscovery } from "./ServiceDiscovery";

const PAGE_SIZE = 8;
const SUGGESTIONS_LIMIT = 6;
const MAX_SERVICE_CATEGORY_IDS = 50;

async function loadActiveCategories() {
  const categories = new Map<string, CategoryResType>();
  for (let page = 1; ; page++) {
    const { payload } = await categoryApiRequest.list({
      page: String(page),
      limit: "100",
      isActive: "true",
    });
    const { data, meta } = payload.data;
    if (
      meta.page !== page ||
      !Number.isInteger(meta.totalPages) ||
      meta.totalPages < 0
    ) {
      throw new Error("Phân trang danh mục không hợp lệ");
    }
    for (const category of data) {
      if (category.isActive && category.id?.trim()) {
        categories.set(category.id, category);
      }
    }
    if (page >= meta.totalPages) return Array.from(categories.values());
  }
}

export interface CategoryServiceProps {
  onNavigateHome?: () => void;
}

export const CategoryService: React.FC<CategoryServiceProps> = ({
  onNavigateHome,
}) => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const listState = parseServicesListStateFromSearchParams(searchParams);
  const { page, search, categoryId } = listState;
  const trimmedSearch = search.trim();
  const listStateRef = useRef(listState);

  useEffect(() => {
    listStateRef.current = listState;
  }, [listState]);

  const updateListState = useCallback(
    (nextState: PublicServicesListState) => {
      listStateRef.current = nextState;
      const nextQueryString = buildServicesListQueryString(nextState);
      saveServicesListReturnQuery(nextQueryString);
      router.replace(buildServicesListHref(nextState), { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    saveServicesListReturnQuery(
      buildServicesListQueryString({ search, categoryId, page }),
    );
  }, [search, categoryId, page]);

  const categoriesQuery = useQuery({
    queryKey: ["categories", "public-active"],
    queryFn: loadActiveCategories,
    retry: false,
  });

  const categoriesLoading = categoriesQuery.isPending || categoriesQuery.isFetching;
  const categoriesReady = categoriesQuery.isSuccess && !categoriesLoading;
  const categories = categoriesReady ? categoriesQuery.data : [];
  const matchingCategories = categoryId
    ? categories.filter(({ id }) => id === categoryId)
    : categories;
  const invalidCategory =
    categoriesReady && categoryId !== null && matchingCategories.length === 0;
  const requireCategory = matchingCategories.length > MAX_SERVICE_CATEGORY_IDS;

  useEffect(() => {
    if (invalidCategory) {
      updateListState({ search, categoryId: null, page: 1 });
    }
  }, [invalidCategory, search, updateListState]);

  // Never fall back to an unfiltered request while resolving the URL or category pages.
  const canLoadServices = matchingCategories.length > 0 && !requireCategory;
  const filters = {
    isActive: "true",
    categoryId: canLoadServices ? matchingCategories.map(({ id }) => id) : [],
    ...(trimmedSearch ? { search: trimmedSearch } : {}),
  };
  const servicesQuery = useServiceListQuery(
    { ...filters, page: String(page), limit: String(PAGE_SIZE) },
    canLoadServices,
  );
  const suggestionsQuery = useServiceListQuery(
    { ...filters, page: "1", limit: String(SUGGESTIONS_LIMIT) },
    canLoadServices && Boolean(trimmedSearch),
  );

  const displayedServices = useMemo(
    () => servicesQuery.data?.data ?? [],
    [servicesQuery.data?.data],
  );
  const displayedServiceIds = useMemo(
    () => displayedServices.map((item) => item.id),
    [displayedServices],
  );

  const workerCountsQuery = usePublicServiceWorkerCountsQuery(
    displayedServiceIds,
    !servicesQuery.isPending && displayedServiceIds.length > 0,
  );

  const totalPages = servicesQuery.data?.meta?.totalPages ?? 0;

  useEffect(() => {
    if (
      servicesQuery.isSuccess &&
      !servicesQuery.isFetching &&
      totalPages > 0 &&
      page > totalPages
    ) {
      updateListState({ search, categoryId, page: totalPages });
    }
  }, [
    servicesQuery.isSuccess,
    servicesQuery.isFetching,
    totalPages,
    page,
    search,
    categoryId,
    updateListState,
  ]);

  const handleSearchChange = useCallback(
    (value: string) => {
      updateListState({
        search: value,
        categoryId: listStateRef.current.categoryId,
        page: 1,
      });
    },
    [updateListState],
  );

  const handleCategoryChange = useCallback(
    (id: string | null, pendingSearch?: string) => {
      updateListState({
        search: pendingSearch ?? listStateRef.current.search,
        categoryId: id,
        page: 1,
      });
    },
    [updateListState],
  );

  const handlePageChange = useCallback(
    (nextPage: number, pendingSearch?: string) => {
      updateListState({
        search: pendingSearch ?? listStateRef.current.search,
        categoryId: listStateRef.current.categoryId,
        page: Math.max(1, nextPage),
      });
    },
    [updateListState],
  );

  const handleResetFilters = useCallback(() => {
    updateListState({ search: "", categoryId: null, page: 1 });
  }, [updateListState]);

  const handleNavigateHome = () => {
    if (onNavigateHome) {
      onNavigateHome();
    } else {
      router.push("/");
    }
  };

  const handleSelectService = (id: string) => {
    saveServicesListReturnQuery(buildServicesListQueryString(listState));
    router.push(`/services/${id}`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-white font-sans text-slate-900">
      <CategoryServiceNavbar
        currentView="discovery"
        onSelectView={() => {
          window.scrollTo({
            top: 0,
            behavior: "smooth",
          });
        }}
        onNavigateHome={handleNavigateHome}
      />

      <main className="flex-1">
        <ServiceDiscovery
          categories={categories}
          categoriesLoading={categoriesLoading}
          categoriesError={categoriesQuery.isError}
          requireCategory={requireCategory}
          services={displayedServices}
          servicesLoading={
            categoriesLoading || invalidCategory || servicesQuery.isFetching
          }
          servicesError={categoriesQuery.isError || servicesQuery.isError}
          workerCounts={workerCountsQuery.data}
          workerCountsLoading={
            workerCountsQuery.isPending && displayedServices.length > 0
          }
          suggestions={suggestionsQuery.data?.data ?? []}
          suggestionsLoading={
            Boolean(trimmedSearch) &&
            (categoriesLoading || invalidCategory || suggestionsQuery.isFetching)
          }
          suggestionsError={categoriesQuery.isError || suggestionsQuery.isError}
          total={servicesQuery.data?.meta?.total ?? 0}
          totalPages={totalPages}
          page={page}
          onPageChange={handlePageChange}
          search={search}
          onSearchChange={handleSearchChange}
          categoryId={categoryId}
          onCategoryChange={handleCategoryChange}
          onResetFilters={handleResetFilters}
          onSelectService={handleSelectService}
        />
      </main>
    </div>
  );
};

export default CategoryService;
