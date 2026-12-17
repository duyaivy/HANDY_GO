"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  LocateFixed,
  MapPin,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Star,
  Users,
  X,
} from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { usePublicServiceWorkersQuery } from "../hooks/use-public-workers";
import type {
  PublicServiceWorkerItem,
  PublicSortOrder,
  PublicWorkerSortBy,
} from "../types/public-workers.types";
import {
  formatPublicWorkerAreas,
  formatWorkerAverageRating,
} from "../utils/public-worker-utils";
import { PublicWorkerAvatar } from "./PublicWorkerAvatar";

const WORKERS_PAGE_SIZE = 6;

type WorkerSortOption =
  | "rating:desc"
  | "experience:desc"
  | "completedOrders:desc";

const SORT_OPTION_LABELS: Record<WorkerSortOption, string> = {
  "rating:desc": "Điểm đánh giá cao nhất",
  "experience:desc": "Kinh nghiệm nhiều nhất",
  "completedOrders:desc": "Đơn hoàn thành nhiều nhất",
};

interface ServiceWorkersSectionProps {
  serviceId: string;
  onSelectWorker: (workerId: string) => void;
}

function parseSortOption(option: WorkerSortOption): {
  sortBy: PublicWorkerSortBy;
  sortOrder: PublicSortOrder;
} {
  const [sortBy, sortOrder] = option.split(":") as [
    PublicWorkerSortBy,
    PublicSortOrder,
  ];
  return { sortBy, sortOrder };
}

function HorizontalWorkerCard({
  worker,
  onSelectWorker,
}: {
  worker: PublicServiceWorkerItem;
  onSelectWorker: (workerId: string) => void;
}) {
  const areasText = formatPublicWorkerAreas(worker.serviceAreas);
  const hasRatings = worker.ratingCount > 0;
  const ratingText = formatWorkerAverageRating(
    worker.averageRating,
    worker.ratingCount,
  );

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center sm:gap-4">
        {/* LEFT: CIRCULAR AVATAR */}
        <PublicWorkerAvatar
          src={worker.avatarUrl}
          displayName={worker.displayName}
          sizeClassName="h-14 w-14 sm:h-16 sm:w-16"
        />

        {/* CENTER: WORKER INFO */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-base font-bold text-slate-900">
              {worker.displayName}
            </h3>

            {worker.isVerified && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                <ShieldCheck size={13} aria-hidden="true" />
                Đã xác minh
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 sm:text-[13px]">
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              <Star
                size={14}
                aria-hidden="true"
                className={
                  hasRatings
                    ? "fill-amber-400 text-amber-500"
                    : "fill-slate-100 text-slate-300"
                }
              />
              {hasRatings ? (
                <>
                  <span className="tabular-nums font-semibold">
                    {ratingText}
                  </span>
                  <span className="font-normal text-slate-500">
                    ({worker.ratingCount} đánh giá)
                  </span>
                </>
              ) : (
                <span className="font-normal text-slate-500">
                  Chưa có đánh giá
                </span>
              )}
            </span>

            <span className="inline-flex items-center gap-1.5">
              <MapPin size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
              <span className="break-words">{areasText}</span>
            </span>

            <span className="inline-flex items-center gap-1.5">
              <Briefcase size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
              <span>{worker.experienceYears} năm kinh nghiệm</span>
            </span>

            <span className="inline-flex items-center gap-1.5">
              <PackageCheck size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
              <span>{worker.completedOrderCount} đơn hoàn thành</span>
            </span>
          </div>
        </div>
      </div>

      {/* RIGHT: ACTION */}
      <div className="flex shrink-0 sm:pl-4">
        <button
          type="button"
          onClick={() => onSelectWorker(worker.id)}
          className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] sm:w-auto"
        >
          Xem hồ sơ
        </button>
      </div>
    </article>
  );
}

function WorkerCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex flex-1 items-start gap-4 sm:items-center">
        <Skeleton className="h-14 w-14 shrink-0 rounded-full sm:h-16 sm:w-16" />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-36 rounded-md" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-4 w-28 rounded-md" />
          </div>
        </div>
      </div>
      <Skeleton className="h-10 w-full rounded-xl sm:w-28" />
    </div>
  );
}

export function ServiceWorkersSection({
  serviceId,
  onSelectWorker,
}: ServiceWorkersSectionProps) {
  const [minRating, setMinRating] = useState<number | undefined>(undefined);
  const [sortOption, setSortOption] = useState<WorkerSortOption>("rating:desc");
  const [page, setPage] = useState(1);
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const { sortBy, sortOrder } = parseSortOption(sortOption);

  const workersQuery = usePublicServiceWorkersQuery(serviceId, {
    page,
    limit: WORKERS_PAGE_SIZE,
    minRating,
    sortBy,
    sortOrder,
    ...(coords ? coords : {}),
  });

  const workers = workersQuery.data?.items ?? [];
  const total = workersQuery.data?.total ?? 0;
  const pagination = workersQuery.data?.pagination;
  const totalPages = Math.max(1, pagination?.totalPages ?? 1);
  const hasActiveFilters =
    minRating !== undefined ||
    sortOption !== "rating:desc" ||
    coords !== null;

  const handleRequestLocation = () => {
    if (
      typeof navigator === "undefined" ||
      !("geolocation" in navigator) ||
      typeof navigator.geolocation?.getCurrentPosition !== "function"
    ) {
      setLocationError("Trình duyệt không hỗ trợ xác định vị trí.");
      return;
    }

    setLocating(true);
    setLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setPage(1);
      },
      () => {
        setLocating(false);
        setLocationError(
          "Không thể truy cập vị trí hiện tại. Bạn có thể kiểm tra quyền vị trí của trình duyệt.",
        );
      },
      { timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const handleClearLocation = () => {
    setCoords(null);
    setLocationError(null);
    setPage(1);
  };

  const handleResetFilters = () => {
    setMinRating(undefined);
    setSortOption("rating:desc");
    setCoords(null);
    setLocationError(null);
    setPage(1);
  };

  return (
    <section
      aria-labelledby="service-workers-heading"
      className="border-t border-slate-100 bg-white py-10 sm:py-14"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* HEADER */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="service-workers-heading"
              className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl lg:text-3xl"
            >
              Thợ cung cấp dịch vụ
            </h2>

            {!workersQuery.isPending && !workersQuery.isError && (
              <p className="mt-1.5 text-sm text-slate-500">
                Tổng cộng{" "}
                <span className="font-semibold text-slate-800 tabular-nums">
                  {total}
                </span>{" "}
                thợ cung cấp dịch vụ
              </p>
            )}
          </div>

          {/* FILTERS & SORT */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* MIN RATING */}
            <div className="relative">
              <select
                aria-label="Lọc theo điểm đánh giá tối thiểu"
                value={minRating !== undefined ? String(minRating) : ""}
                onChange={(event) => {
                  const raw = event.target.value;
                  setMinRating(raw ? Number(raw) : undefined);
                  setPage(1);
                }}
                className="h-10 cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-[#FF5E14]"
              >
                <option value="">Tất cả đánh giá</option>
                <option value="4.5">Từ 4.5 sao</option>
                <option value="4">Từ 4 sao</option>
                <option value="3">Từ 3 sao</option>
              </select>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>

            {/* GEOLOCATION FILTER */}
            {coords ? (
              <div className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-700">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Gần vị trí của bạn</span>
                <button
                  type="button"
                  onClick={handleClearLocation}
                  aria-label="Bỏ lọc theo vị trí"
                  className="ml-0.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full hover:bg-emerald-100"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRequestLocation}
                disabled={locating}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LocateFixed size={15} aria-hidden="true" className="text-slate-500" />
                <span>{locating ? "Đang xác định…" : "Gần vị trí của tôi"}</span>
              </button>
            )}

            {/* SORT */}
            <div className="relative">
              <select
                aria-label="Sắp xếp danh sách thợ"
                value={sortOption}
                onChange={(event) => {
                  setSortOption(event.target.value as WorkerSortOption);
                  setPage(1);
                }}
                className="h-10 cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-[#FF5E14]"
              >
                {(Object.keys(SORT_OPTION_LABELS) as WorkerSortOption[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {SORT_OPTION_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCcw size={14} aria-hidden="true" />
                Đặt lại
              </button>
            )}
          </div>
        </div>

        {locationError && (
          <p role="status" className="mb-4 text-xs text-amber-700">
            {locationError}
          </p>
        )}

        {/* CONTENT STATES */}
        {workersQuery.isPending ? (
          <div role="status" aria-label="Đang tải danh sách thợ" className="space-y-3.5">
            {Array.from({ length: 3 }).map((_, index) => (
              <WorkerCardSkeleton key={index} />
            ))}
          </div>
        ) : workersQuery.isError ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-8 text-center">
            <AlertCircle
              size={28}
              aria-hidden="true"
              className="mx-auto mb-3 text-red-500"
            />
            <p className="text-sm font-medium text-slate-700">
              Không thể tải danh sách thợ cung cấp dịch vụ.
            </p>
            <button
              type="button"
              onClick={() => void workersQuery.refetch()}
              className="mt-3 inline-flex cursor-pointer items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Thử lại
            </button>
          </div>
        ) : workers.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-8 text-center">
            <Users
              size={30}
              aria-hidden="true"
              className="mx-auto mb-3 text-slate-400"
            />
            <p className="text-sm font-semibold text-slate-700">
              {hasActiveFilters
                ? "Không tìm thấy thợ phù hợp với bộ lọc hiện tại."
                : "Hiện chưa có thợ cung cấp dịch vụ này."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-[#FF5E14] hover:underline"
              >
                <RotateCcw size={14} aria-hidden="true" />
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {workers.map((worker) => (
              <HorizontalWorkerCard
                key={worker.id}
                worker={worker}
                onSelectWorker={onSelectWorker}
              />
            ))}
          </div>
        )}

        {/* SERVER PAGINATION */}
        {!workersQuery.isPending && !workersQuery.isError && totalPages > 1 && (
          <nav
            aria-label="Phân trang danh sách thợ"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5 text-sm text-slate-600"
          >
            <span>
              Trang {page} / {totalPages}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || workersQuery.isFetching}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= totalPages || workersQuery.isFetching}
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Sau
              </button>
            </div>
          </nav>
        )}
      </div>
    </section>
  );
}
