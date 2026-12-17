"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { useCategoryListQuery } from "@/feature/catagories/hooks/use-categories";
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

  const categoriesQuery = useCategoryListQuery({
    page: "1",
    limit: "100",
    search: "",
    isActive: "true",
  });

  const servicesQuery = useServiceListQuery({
    page: String(page),
    limit: String(PAGE_SIZE),
    isActive: "true",
    ...(trimmedSearch ? { search: trimmedSearch } : {}),
    ...(categoryId ? { categoryId } : {}),
  });

  const suggestionsQuery = useServiceListQuery(
    {
      page: "1",
      limit: String(SUGGESTIONS_LIMIT),
      isActive: "true",
      search: trimmedSearch,
    },
    Boolean(trimmedSearch),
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
          categories={categoriesQuery.data?.data ?? []}
          categoriesLoading={categoriesQuery.isPending}
          categoriesError={categoriesQuery.isError}
          categoriesHasMore={
            (categoriesQuery.data?.meta?.totalPages ?? 0) > 1
          }
          services={displayedServices}
          servicesLoading={
            servicesQuery.isPending || servicesQuery.isFetching
          }
          servicesError={servicesQuery.isError}
          workerCounts={workerCountsQuery.data}
          workerCountsLoading={
            workerCountsQuery.isPending && displayedServices.length > 0
          }
          suggestions={suggestionsQuery.data?.data ?? []}
          suggestionsLoading={
            Boolean(trimmedSearch) &&
            (suggestionsQuery.isPending || suggestionsQuery.isFetching)
          }
          suggestionsError={suggestionsQuery.isError}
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
