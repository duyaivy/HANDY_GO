import {
  hasValidConfiguredPricePair,
  parseStoredPriceNumber,
} from "@/feature/services/utils/service-price";
import type { ServiceResType } from "@/feature/services/schema/service.schema";

export const SERVICES_RETURN_QUERY_STORAGE_KEY =
  "handygo:public-services:list-query";

export const PUBLIC_PRICE_CONTACT_LABEL = "Liên hệ báo giá trên ứng dụng";

const vndFormatter = new Intl.NumberFormat("vi-VN");

export interface PublicServicesListState {
  search: string;
  categoryId: string | null;
  page: number;
}

/**
 * Formats a valid configured price pair (`basePriceMin < basePriceMax`)
 * into `150.000 – 350.000đ`, returning `null` when missing or invalid.
 */
export function formatPublicServicePriceRange(
  service: Pick<ServiceResType, "basePriceMin" | "basePriceMax">,
): string | null {
  if (!hasValidConfiguredPricePair(service)) {
    return null;
  }

  const min = parseStoredPriceNumber(service.basePriceMin);
  const max = parseStoredPriceNumber(service.basePriceMax);
  if (min === null || max === null || min >= max) {
    return null;
  }

  return `${vndFormatter.format(min)} – ${vndFormatter.format(max)}đ`;
}

/**
 * Parses URL search parameters into normalized public services list state.
 */
export function parseServicesListStateFromSearchParams(params: {
  get: (key: string) => string | null;
}): PublicServicesListState {
  const rawSearch = params.get("search") ?? "";
  const rawCategoryId = params.get("categoryId")?.trim() || null;
  const rawPage = Number(params.get("page"));
  const page =
    Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  return {
    search: rawSearch,
    categoryId: rawCategoryId,
    page,
  };
}

/**
 * Serializes list state to a clean query string (omitting empty/default params).
 */
export function buildServicesListQueryString(
  state: PublicServicesListState,
): string {
  const params = new URLSearchParams();
  const trimmedSearch = state.search.trim();

  if (trimmedSearch) {
    params.set("search", trimmedSearch);
  }
  if (state.categoryId) {
    params.set("categoryId", state.categoryId);
  }
  if (state.page > 1) {
    params.set("page", String(state.page));
  }

  return params.toString();
}

export function buildServicesListHref(state: PublicServicesListState): string {
  const queryString = buildServicesListQueryString(state);
  return queryString ? `/services?${queryString}` : "/services";
}

export function saveServicesListReturnQuery(queryString: string): void {
  if (typeof window === "undefined") return;
  try {
    if (queryString) {
      window.sessionStorage.setItem(
        SERVICES_RETURN_QUERY_STORAGE_KEY,
        queryString,
      );
    } else {
      window.sessionStorage.removeItem(SERVICES_RETURN_QUERY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures (private mode / restricted storage)
  }
}

export function readServicesListReturnHref(): string {
  if (typeof window === "undefined") return "/services";
  try {
    const saved = window.sessionStorage.getItem(
      SERVICES_RETURN_QUERY_STORAGE_KEY,
    );
    return saved ? `/services?${saved}` : "/services";
  } catch {
    return "/services";
  }
}
