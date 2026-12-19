"use client";

import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Inbox,
  ArrowRight,
  X,
} from "lucide-react";
import { motion } from "motion/react";

import { Skeleton } from "@/components/ui/skeleton";
import type { CategoryResType } from "@/feature/catagories/schema/category.schema";
import type { ServiceResType } from "@/feature/services/schema/service.schema";
import { DownloadAppSection } from "./DownloadAppSection";
import { Footer } from "@/feature/landing-page/components/Footer";
import {
  PublicServiceCard,
  PublicServiceCardSkeleton,
} from "./PublicServiceCard";
import { SafeServiceImage } from "./SafeServiceImage";

export interface ServiceDiscoveryProps {
  categories: CategoryResType[];
  categoriesLoading: boolean;
  categoriesError: boolean;
  requireCategory: boolean;

  services: ServiceResType[];
  servicesLoading: boolean;
  servicesError: boolean;
  workerCounts?: Record<string, number>;
  workerCountsLoading?: boolean;

  suggestions?: ServiceResType[];
  suggestionsLoading?: boolean;
  suggestionsError?: boolean;

  total: number;
  totalPages: number;
  page: number;
  onPageChange: (page: number, pendingSearch?: string) => void;

  search: string;
  onSearchChange: (value: string) => void;

  categoryId: string | null;
  onCategoryChange: (id: string | null, pendingSearch?: string) => void;
  onResetFilters?: () => void;

  onSelectService: (id: string) => void;
}

const CATEGORY_ANIMATION = {
  type: "tween" as const,
  duration: 0.55,
  ease: [0.22, 1, 0.36, 1] as const,
};

const subscribeToViewport = (callback: () => void) => {
  const mediaQueries = [
    window.matchMedia("(max-width: 639px)"),
    window.matchMedia("(min-width: 640px) and (max-width: 1023px)"),
    window.matchMedia("(min-width: 1024px)"),
  ];

  mediaQueries.forEach((query) => query.addEventListener("change", callback));

  return () => {
    mediaQueries.forEach((query) =>
      query.removeEventListener("change", callback),
    );
  };
};

const CATEGORY_ITEM_WIDTH = 128;
const CATEGORY_GAP = 20;

const getCategoriesPerPage = () => {
  const width = window.innerWidth;
  const containerWidth = Math.min(
    width - (width < 640 ? 32 : width < 1024 ? 48 : 64),
    1280,
  );

  return Math.max(
    1,
    Math.floor(
      (containerWidth + CATEGORY_GAP) / (CATEGORY_ITEM_WIDTH + CATEGORY_GAP),
    ),
  );
};

const getServerCategoriesPerPage = () => 8;

const useCategoriesPerPage = () =>
  useSyncExternalStore(
    subscribeToViewport,
    getCategoriesPerPage,
    getServerCategoriesPerPage,
  );

function CategoryAvatar({
  imageUrl,
  name,
}: {
  imageUrl?: string | null;
  name: string;
}) {
  const normalizedUrl = imageUrl?.trim() || null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!normalizedUrl || failedSrc === normalizedUrl) {
    return (
      <span className="text-3xl font-bold text-[#FF5E14]">
        {name.charAt(0)}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={normalizedUrl}
      alt={name}
      onError={() => setFailedSrc(normalizedUrl)}
      className="h-full w-full object-contain"
    />
  );
}

const getPaginationItems = (
  currentPage: number,
  totalPages: number,
): (number | string)[] => {
  const visiblePages = Array.from(
    { length: totalPages },
    (_, index) => index + 1,
  ).filter(
    (p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 2,
  );

  const items: (number | string)[] = [];

  visiblePages.forEach((p, index) => {
    const previousPage = visiblePages[index - 1];

    if (previousPage !== undefined) {
      const gap = p - previousPage;

      if (gap === 2) {
        items.push(previousPage + 1);
      } else if (gap > 2) {
        items.push("...");
      }
    }

    items.push(p);
  });

  return items;
};

export const ServiceDiscovery: React.FC<ServiceDiscoveryProps> = ({
  categories,
  categoriesLoading,
  categoriesError,
  requireCategory,
  services,
  servicesLoading,
  servicesError,
  workerCounts,
  workerCountsLoading = false,
  suggestions = [],
  suggestionsLoading = false,
  suggestionsError = false,
  total,
  totalPages,
  page,
  onPageChange,
  search,
  onSearchChange,
  categoryId,
  onCategoryChange,
  onResetFilters,
  onSelectService,
}) => {
  const [prevPropSearch, setPrevPropSearch] = useState(search);
  const [draftSearch, setDraftSearch] = useState(search);
  const [isDebouncing, setIsDebouncing] = useState(false);
  const [isSuggestionOpen, setIsSuggestionOpen] = useState(false);
  const [categoryPage, setCategoryPage] = useState(0);
  const categoriesPerPage = useCategoriesPerPage();

  if (prevPropSearch !== search) {
    setPrevPropSearch(search);
    setDraftSearch(search);
    setIsDebouncing(false);
  }

  const touchStartX = useRef<number | null>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const onSearchChangeRef = useRef(onSearchChange);
  const searchRef = useRef(search);

  useEffect(() => {
    onSearchChangeRef.current = onSearchChange;
    searchRef.current = search;
  }, [onSearchChange, search]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        searchBoxRef.current &&
        event.target instanceof Node &&
        !searchBoxRef.current.contains(event.target)
      ) {
        setIsSuggestionOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsSuggestionOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const scheduleSearchSync = (nextValue: string) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    const willTriggerChange = nextValue !== searchRef.current;
    setIsDebouncing(willTriggerChange);

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      setIsDebouncing(false);
      if (nextValue !== searchRef.current) {
        onSearchChangeRef.current(nextValue);
      }
    }, 400);
  };

  const handleDraftSearchChange = (nextValue: string) => {
    setDraftSearch(nextValue);
    setIsSuggestionOpen(Boolean(nextValue.trim()));
    scheduleSearchSync(nextValue);
  };

  const handleClearSearch = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setDraftSearch("");
    setIsDebouncing(false);
    setIsSuggestionOpen(false);
    if (search) {
      onSearchChange("");
    }
  };

  const totalCategoryPages = Math.ceil(categories.length / categoriesPerPage);

  const currentCategoryPage = Math.min(
    categoryPage,
    Math.max(totalCategoryPages - 1, 0),
  );

  const handlePreviousCategory = () => {
    setCategoryPage(Math.max(currentCategoryPage - 1, 0));
  };

  const handleNextCategory = () => {
    setCategoryPage(Math.min(currentCategoryPage + 1, totalCategoryPages - 1));
  };

  const handleCategoryTouchStart = (
    event: React.TouchEvent<HTMLDivElement>,
  ) => {
    touchStartX.current = event.touches[0].clientX;
  };

  const handleCategoryTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;

    const touchEndX = event.changedTouches[0].clientX;
    const distance = touchStartX.current - touchEndX;

    if (Math.abs(distance) > 50) {
      if (distance > 0) {
        handleNextCategory();
      } else {
        handlePreviousCategory();
      }
    }

    touchStartX.current = null;
  };

  const scrollToServices = () => {
    document.getElementById("services-list")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleCategoryChange = (id: string | null) => {
    let pendingSearch: string | undefined;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
      setIsDebouncing(false);
      if (draftSearch !== searchRef.current) {
        pendingSearch = draftSearch;
      }
    }
    onCategoryChange(id, pendingSearch);
    scrollToServices();
  };

  const handlePageSelect = (nextPage: number) => {
    let pendingSearch: string | undefined;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
      setIsDebouncing(false);
      if (draftSearch !== searchRef.current) {
        pendingSearch = draftSearch;
      }
    }
    onPageChange(nextPage, pendingSearch);
    scrollToServices();
  };

  const handleResetFilters = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setDraftSearch("");
    setIsDebouncing(false);
    setIsSuggestionOpen(false);
    if (onResetFilters) {
      onResetFilters();
    } else {
      onSearchChange("");
      onCategoryChange(null);
    }
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setIsDebouncing(false);
    setIsSuggestionOpen(false);
    onSearchChange(draftSearch);
    scrollToServices();
  };

  const handleSelectSuggestion = (serviceId: string) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setIsSuggestionOpen(false);
    onSelectService(serviceId);
  };

  const trimmedDraft = draftSearch.trim();
  const showSuggestionDropdown = isSuggestionOpen && trimmedDraft.length > 0;
  const isFetchingSuggestions = isDebouncing || suggestionsLoading;
  const paginationItems = getPaginationItems(page, totalPages);

  return (
    <div>
      {/* TÌM KIẾM */}
      <section className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-5">
            <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-5xl">
              Khám phá <span className="text-[#FF5E14]">dịch vụ HandyGo</span>
            </h1>

            <p className="text-sm text-slate-500 sm:text-base">
              Tìm kiếm dịch vụ phù hợp với nhu cầu của bạn.
            </p>

            <div ref={searchBoxRef} className="relative">
              <form
                onSubmit={handleSearchSubmit}
                className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm transition-colors focus-within:border-[#FF5E14]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 px-2 sm:px-3">
                  <Search className="h-5 w-5 shrink-0 text-slate-400" />

                  <input
                    type="text"
                    role="combobox"
                    value={draftSearch}
                    onChange={(event) =>
                      handleDraftSearchChange(event.target.value)
                    }
                    onFocus={() => {
                      if (draftSearch.trim()) {
                        setIsSuggestionOpen(true);
                      }
                    }}
                    placeholder="Tìm kiếm dịch vụ..."
                    aria-label="Tìm kiếm dịch vụ"
                    aria-expanded={showSuggestionDropdown}
                    aria-controls="service-search-suggestions"
                    aria-autocomplete="list"
                    className="min-w-0 w-full bg-transparent py-2 text-sm outline-none"
                  />

                  {draftSearch && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#FF5E14] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#E04F0E] sm:px-4 sm:text-sm"
                >
                  Tìm kiếm
                  <ArrowRight size={17} />
                </button>
              </form>

              {showSuggestionDropdown && (
                <div
                  id="service-search-suggestions"
                  role="listbox"
                  aria-label="Gợi ý dịch vụ"
                  className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
                >
                  {isFetchingSuggestions ? (
                    <div className="space-y-1 p-2" role="status">
                      <span className="sr-only">Đang tìm kiếm dịch vụ</span>
                      {Array.from({ length: 3 }).map((_, index) => (
                        <div
                          key={index}
                          className="flex items-center gap-3 rounded-xl px-3 py-2"
                        >
                          <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <Skeleton className="h-4 w-48 max-w-full rounded-md" />
                            <Skeleton className="h-3 w-24 rounded-md" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : requireCategory ? (
                    <p className="px-4 py-4 text-center text-sm text-slate-500">
                      Vui lòng chọn một danh mục để xem gợi ý.
                    </p>
                  ) : suggestionsError ? (
                    <p className="px-4 py-4 text-center text-sm text-rose-600">
                      Không thể tải gợi ý tìm kiếm. Vui lòng thử lại.
                    </p>
                  ) : suggestions.length === 0 ? (
                    <p className="px-4 py-4 text-center text-sm text-slate-500">
                      Không tìm thấy dịch vụ phù hợp với &ldquo;{trimmedDraft}
                      &rdquo;.
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto p-1.5">
                      {suggestions.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={false}
                            onClick={() => handleSelectSuggestion(item.id)}
                            className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-orange-50/70 focus-visible:bg-orange-50/70 focus-visible:outline-none"
                          >
                            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
                              <SafeServiceImage
                                src={item.iconUrl}
                                alt={item.name}
                                iconSize={16}
                                className="h-full w-full object-cover"
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-slate-900">
                                {item.name}
                              </p>
                              {item.category?.name && (
                                <p className="truncate text-xs font-medium text-[#FF5E14]">
                                  {item.category.name}
                                </p>
                              )}
                            </div>

                            <ArrowRight
                              size={15}
                              aria-hidden="true"
                              className="shrink-0 text-slate-400"
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* DANH MỤC DỊCH VỤ */}
      <section className="overflow-hidden bg-white py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex items-center justify-between gap-4">
            <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
              Danh mục dịch vụ
            </h2>

            {!categoriesLoading &&
              !categoriesError &&
              totalCategoryPages > 1 && (
                <div className="flex items-center gap-3">
                  <span className="hidden text-xs font-medium text-slate-400 sm:block">
                    {currentCategoryPage + 1}/{totalCategoryPages}
                  </span>

                  <button
                    type="button"
                    onClick={handlePreviousCategory}
                    disabled={currentCategoryPage === 0}
                    aria-label="Danh mục trước"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition-all hover:border-orange-200 hover:bg-orange-50 hover:text-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ChevronLeft size={21} />
                  </button>

                  <button
                    type="button"
                    onClick={handleNextCategory}
                    disabled={currentCategoryPage >= totalCategoryPages - 1}
                    aria-label="Danh mục tiếp theo"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition-all hover:border-orange-200 hover:bg-orange-50 hover:text-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ChevronRight size={21} />
                  </button>
                </div>
              )}
          </div>

          {categoriesLoading ? (
            <div className="grid grid-cols-[repeat(auto-fit,128px)] justify-center gap-x-5 gap-y-6">
              {Array.from({
                length: categoriesPerPage,
              }).map((_, index) => (
                <div key={index} className="flex flex-col items-center gap-3">
                  <Skeleton className="h-24 w-24 rounded-full sm:h-28 sm:w-28" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-16" />
                </div>
              ))}
            </div>
          ) : categoriesError ? (
            <p className="text-sm text-red-600">Không tải được danh mục.</p>
          ) : categories.length === 0 ? (
            <p className="text-sm text-slate-500">Chưa có danh mục.</p>
          ) : (
            <>
              <div
                className="overflow-hidden touch-pan-y"
                onTouchStart={handleCategoryTouchStart}
                onTouchEnd={handleCategoryTouchEnd}
              >
                <motion.div
                  className="flex"
                  animate={{
                    x: `-${currentCategoryPage * 100}%`,
                  }}
                  transition={CATEGORY_ANIMATION}
                >
                  {Array.from({
                    length: totalCategoryPages,
                  }).map((_, pageIndex) => {
                    const pageCategories = categories.slice(
                      pageIndex * categoriesPerPage,
                      (pageIndex + 1) * categoriesPerPage,
                    );

                    return (
                      <div
                        key={pageIndex}
                        className="grid w-full shrink-0 grid-cols-[repeat(auto-fit,128px)] justify-center gap-x-5 gap-y-6"
                      >
                        {pageCategories.map((category) => {
                          const isSelected = categoryId === category.id;

                          return (
                            <button
                              key={category.id}
                              type="button"
                              onClick={() =>
                                handleCategoryChange(
                                  isSelected ? null : category.id,
                                )
                              }
                              className="group flex min-w-0 flex-col items-center gap-3 text-center"
                            >
                              <div
                                className={`flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 transition-all duration-300 group-hover:scale-105 sm:h-28 sm:w-28 ${
                                  isSelected
                                    ? "border-[#FF5E14] bg-orange-50 ring-4 ring-orange-100"
                                    : "border-slate-200 bg-[#FFF4EC] group-hover:border-[#FF5E14]"
                                }`}
                              >
                                <CategoryAvatar
                                  imageUrl={category.imageUrl}
                                  name={category.name}
                                />
                              </div>

                              <span
                                className={`max-w-28 text-sm font-bold transition-colors ${
                                  isSelected
                                    ? "text-[#FF5E14]"
                                    : "text-slate-900 group-hover:text-[#FF5E14]"
                                }`}
                              >
                                {category.name}
                              </span>

                              <span className="text-xs text-slate-400">
                                {category._count.services} dịch vụ
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </motion.div>
              </div>

              {totalCategoryPages > 1 && (
                <div className="mt-7 flex items-center justify-center gap-2">
                  {Array.from({
                    length: totalCategoryPages,
                  }).map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setCategoryPage(index)}
                      aria-label={`Đến nhóm danh mục ${index + 1}`}
                      aria-current={
                        currentCategoryPage === index ? "true" : undefined
                      }
                      className={`h-2 rounded-full transition-all duration-300 ${
                        currentCategoryPage === index
                          ? "w-7 bg-[#FF5E14]"
                          : "w-2 bg-slate-200 hover:bg-orange-200"
                      }`}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* DANH SÁCH DỊCH VỤ */}
      <section id="services-list" className="scroll-mt-24 bg-slate-50/70 py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
                Danh sách dịch vụ
              </h2>

              {!servicesLoading && !servicesError && !requireCategory && (
                <p className="mt-1 text-sm text-slate-500">
                  Tìm thấy {total} dịch vụ
                </p>
              )}
            </div>

            {/* BỘ LỌC DANH MỤC */}
            <div className="relative w-full sm:w-[220px]">
              <select
                value={categoryId ?? ""}
                aria-label="Lọc theo danh mục"
                onChange={(event) =>
                  handleCategoryChange(event.target.value || null)
                }
                className="h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white py-2 pl-4 pr-10 text-sm text-slate-700 outline-none transition-colors hover:border-orange-300 focus:border-[#FF5E14]"
              >
                <option value="">Tất cả danh mục</option>

                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>

              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>
          </div>

          {/* GRID DỊCH VỤ */}
          {servicesLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
              {Array.from({ length: 8 }).map((_, index) => (
                <PublicServiceCardSkeleton key={index} />
              ))}
            </div>
          ) : requireCategory ? (
            <p role="status" className="rounded-2xl bg-white p-10 text-center text-sm text-slate-700">
              Vui lòng chọn một danh mục để xem dịch vụ.
            </p>
          ) : servicesError ? (
            <p className="rounded-2xl bg-white p-10 text-center text-sm text-red-600">
              Không tải được dịch vụ.
            </p>
          ) : services.length === 0 ? (
            <div className="rounded-2xl border border-slate-100 bg-white p-10 text-center shadow-xs">
              <Inbox className="mx-auto mb-3 h-8 w-8 text-[#FF5E14]" />

              <p className="font-bold text-slate-900">Không tìm thấy dịch vụ</p>

              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#FF5E14] hover:underline"
              >
                <RotateCcw size={14} />
                Xóa bộ lọc
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
              {services.map((service) => (
                <PublicServiceCard
                  key={service.id}
                  service={service}
                  workerCount={workerCounts?.[service.id]}
                  workerCountLoading={workerCountsLoading}
                  onSelect={onSelectService}
                />
              ))}
            </div>
          )}

          {/* PHÂN TRANG */}
          {!servicesLoading && !servicesError && totalPages > 1 && (
            <nav
              aria-label="Phân trang dịch vụ"
              className="mt-8 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2"
            >
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => handlePageSelect(page - 1)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Trước
              </button>

              {paginationItems.map((item, index) =>
                item === "..." ? (
                  <span
                    key={`ellipsis-${index}`}
                    className="flex h-9 min-w-9 items-center justify-center text-sm font-bold text-slate-400"
                  >
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => handlePageSelect(Number(item))}
                    aria-current={page === item ? "page" : undefined}
                    className={`h-8 min-w-8 rounded-lg px-1.5 text-xs font-bold transition-colors sm:h-9 sm:min-w-9 sm:text-sm ${
                      page === item
                        ? "bg-[#FF5E14] text-white"
                        : "bg-white text-slate-700 hover:bg-orange-50"
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => handlePageSelect(page + 1)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Sau
              </button>
            </nav>
          )}
        </div>
      </section>

      <DownloadAppSection />
      <Footer
        onOpenDownload={() => {
          const section = document.getElementById("download-app");

          if (section) {
            section.scrollIntoView({
              behavior: "smooth",
              block: "start",
            });
          } else {
            window.location.href = "/services#download-app";
          }
        }}
      />
    </div>
  );
};

export default ServiceDiscovery;
