"use client";

import React from "react";
import { ChevronRight, Users } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import type { ServiceResType } from "@/feature/services/schema/service.schema";
import {
  formatPublicServicePriceRange,
  PUBLIC_PRICE_CONTACT_LABEL,
} from "../utils/public-service-utils";
import { SafeServiceImage } from "./SafeServiceImage";

interface PublicServiceCardProps {
  service: ServiceResType;
  fallbackCategoryName?: string | null;
  workerCount?: number | null;
  workerCountLoading?: boolean;
  onSelect: (id: string) => void;
}

export function PublicServiceCard({
  service,
  fallbackCategoryName,
  workerCount,
  workerCountLoading = false,
  onSelect,
}: PublicServiceCardProps) {
  const categoryName =
    service.category?.name?.trim() ||
    fallbackCategoryName?.trim() ||
    null;

  const priceRange = formatPublicServicePriceRange(service);
  const hasWorkerCount =
    typeof workerCount === "number" && Number.isFinite(workerCount);

  return (
    <button
      type="button"
      onClick={() => onSelect(service.id)}
      className="group flex h-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]"
    >
      {/* IMAGE */}
      <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-white">
        <SafeServiceImage
          src={service.iconUrl}
          alt={service.name}
          fallbackText="Chưa có hình ảnh"
          iconSize={28}
          className="h-full w-full scale-[1.2] object-contain transition-transform duration-300 group-hover:scale-[1.25]"
        />
      </div>

      {/* SERVICE INFORMATION */}
      <div className="flex min-w-0 flex-1 flex-col px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
        {categoryName && (
          <p className="mb-1 truncate text-xs font-medium text-slate-500">
            {categoryName}
          </p>
        )}

        <h3 className="mb-2 line-clamp-2 break-words text-sm font-semibold leading-snug text-slate-900 transition-colors group-hover:text-[#FF5E14] sm:text-base">
          {service.name}
        </h3>

        {/* WORKER COUNT */}
        {workerCountLoading && !hasWorkerCount ? (
          <div className="mb-3 flex items-center gap-1.5">
            <Skeleton className="h-3.5 w-28 rounded-md" />
          </div>
        ) : hasWorkerCount ? (
          <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Users size={13} aria-hidden="true" className="shrink-0 text-slate-400" />
            <span>
              {workerCount > 0
                ? `${workerCount} thợ cung cấp`
                : "Chưa có thợ cung cấp"}
            </span>
          </p>
        ) : null}

        {/* PRICE & DETAIL */}
        <div className="mt-auto rounded-xl bg-[#FFF4EB] px-3 py-2.5">
          <p className="mb-1 text-[11px] font-medium text-slate-500">
            Giá tham khảo
          </p>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {priceRange ? (
              <p className="min-w-0 break-words text-sm font-bold tabular-nums text-[#FF5E14]">
                {priceRange}
              </p>
            ) : (
              <p className="min-w-0 break-words text-xs font-medium text-slate-500">
                {PUBLIC_PRICE_CONTACT_LABEL}
              </p>
            )}

            <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-medium text-[#FF5E14]">
              Chi tiết
              <ChevronRight
                size={13}
                aria-hidden="true"
                className="transition-transform duration-200 group-hover:translate-x-0.5"
              />
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

export function PublicServiceCardSkeleton() {
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* IMAGE SKELETON */}
      <Skeleton className="aspect-[4/3] w-full rounded-none" />

      {/* CONTENT SKELETON */}
      <div className="flex flex-1 flex-col px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
        <Skeleton className="mb-1.5 h-3 w-24 rounded-md" />

        <Skeleton className="mb-2 h-5 w-4/5 rounded-md" />

        <Skeleton className="mb-3 h-3.5 w-28 rounded-md" />

        {/* PRICE SKELETON */}
        <div className="mt-auto rounded-xl bg-slate-50 px-3 py-2.5">
          <Skeleton className="mb-1.5 h-3 w-20 rounded-md" />

          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-32 max-w-full rounded-md" />

            <Skeleton className="h-3 w-10 rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}
