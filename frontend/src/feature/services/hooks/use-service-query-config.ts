"use client";

import { useSearchParams } from "next/navigation";
import { normalizeFilterValues } from "@/shared/api/filter-values";
import { ServiceListConfig } from "../types/service-list-config.types";

export const useServiceQueryConfig = (): Omit<ServiceListConfig, "categoryId"> & {
  categoryId?: string[];
} => {
  const searchParams = useSearchParams();

  return {
    page: searchParams.get("page") ?? "1",
    limit: searchParams.get("limit") ?? "5",
    search: searchParams.get("search") ?? "",
    isActive: searchParams.get("isActive") ?? undefined,
    categoryId: normalizeFilterValues(
      searchParams.getAll("categoryId").flatMap((value) => value.split(","))
        .map((value) => value.trim()).filter(Boolean),
    ),
  };
};
