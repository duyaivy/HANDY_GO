"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Briefcase,
  ChevronDown,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Star,
  Wrench,
  X,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  usePublicWorkerProfileQuery,
  usePublicWorkerReviewsQuery,
} from "../hooks/use-public-workers";
import type {
  PublicReviewMedia,
  PublicReviewSortBy,
  PublicWorkerReviewItem,
} from "../types/public-workers.types";
import {
  formatCriterionValue,
  formatPublicReviewDate,
  formatPublicWorkerAreas,
  formatWorkerAverageRating,
  safePublicMediaUrl,
} from "../utils/public-worker-utils";
import { PublicWorkerAvatar } from "./PublicWorkerAvatar";

const REVIEWS_PAGE_SIZE = 5;

const REVIEW_SORT_LABELS: Record<PublicReviewSortBy, string> = {
  newest: "Mới nhất",
  oldest: "Cũ nhất",
  highest_rating: "Sao cao nhất",
  lowest_rating: "Sao thấp nhất",
};

const STAR_FILTER_OPTIONS = [
  { label: "Tất cả", value: undefined },
  { label: "5 sao", value: 5 },
  { label: "4 sao", value: 4 },
  { label: "3 sao", value: 3 },
  { label: "2 sao", value: 2 },
  { label: "1 sao", value: 1 },
] as const;

interface WorkerProfileModalProps {
  workerId: string | null;
  currentServiceId: string;
  currentServiceName?: string;
  open: boolean;
  onClose: () => void;
}

function ReviewStars({ rating }: { rating: number }) {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} trên 5 sao`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={13}
          aria-hidden="true"
          className={
            star <= clamped
              ? "fill-amber-400 text-amber-500"
              : "fill-slate-100 text-slate-300"
          }
        />
      ))}
    </span>
  );
}

function PublicReviewMediaAttachment({
  item,
  index,
}: {
  item: PublicReviewMedia;
  index: number;
}) {
  const [failed, setFailed] = useState(false);
  const url = safePublicMediaUrl(item.mediaUrl);
  const isVideo = item.mediaType.toLowerCase() === "video";

  if (!url || failed) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        Không thể tải {isVideo ? "video" : "hình ảnh"} đính kèm.
      </p>
    );
  }

  if (isVideo) {
    return (
      <video
        src={url}
        poster={safePublicMediaUrl(item.thumbnailUrl) ?? undefined}
        controls
        playsInline
        preload="metadata"
        aria-label={`Video đánh giá ${index + 1}`}
        onError={() => setFailed(true)}
        className="h-28 w-full rounded-lg bg-slate-900 object-cover sm:w-44"
      />
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Xem hình ảnh đánh giá ${index + 1}`}
      className="block h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={`Hình ảnh đánh giá ${index + 1}`}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </a>
  );
}

function ReviewRow({ review }: { review: PublicWorkerReviewItem }) {
  const attitude = formatCriterionValue(review.attitudeRating);
  const quality = formatCriterionValue(review.qualityRating);
  const speed = formatCriterionValue(review.speedRating);
  const criteria = [
    attitude ? { label: "Thái độ", value: attitude } : null,
    quality ? { label: "Chất lượng", value: quality } : null,
    speed ? { label: "Tốc độ", value: speed } : null,
  ].filter((entry): entry is { label: string; value: string } => Boolean(entry));

  return (
    <div className="space-y-2.5 py-4 first:pt-2 last:pb-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">
            {review.reviewer.displayName}
          </span>
          <ReviewStars rating={review.rating} />
          <span className="text-xs font-medium tabular-nums text-slate-600">
            {review.rating}/5
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <time dateTime={review.createdAt}>
            {formatPublicReviewDate(review.createdAt)}
          </time>
          {review.isEdited && <span>(Đã chỉnh sửa)</span>}
        </div>
      </div>

      {review.serviceName && (
        <p className="text-xs font-medium text-slate-500">
          Dịch vụ: <span className="text-slate-700">{review.serviceName}</span>
        </p>
      )}

      {review.comment ? (
        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-700">
          {review.comment}
        </p>
      ) : (
        <p className="text-xs italic text-slate-400">Không có nhận xét</p>
      )}

      {criteria.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {criteria.map((item) => (
            <span
              key={item.label}
              className="rounded-md bg-slate-50 px-2 py-0.5 text-xs text-slate-600"
            >
              {item.label}: <strong className="font-medium text-slate-800">{item.value}</strong>
            </span>
          ))}
        </div>
      )}

      {review.media.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {review.media.map((mediaItem, index) => (
            <PublicReviewMediaAttachment
              key={`${mediaItem.id}:${mediaItem.mediaUrl}`}
              item={mediaItem}
              index={index}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkerProfileModal({
  workerId,
  currentServiceId,
  currentServiceName,
  open,
  onClose,
}: WorkerProfileModalProps) {
  const [ratingFilter, setRatingFilter] = useState<number | undefined>(
    undefined,
  );
  const [serviceFilter, setServiceFilter] = useState<string>(currentServiceId);
  const [reviewSortBy, setReviewSortBy] =
    useState<PublicReviewSortBy>("newest");
  const [reviewPage, setReviewPage] = useState(1);

  const profileQuery = usePublicWorkerProfileQuery(
    workerId,
    open && Boolean(workerId),
  );

  const activeServiceFilter = serviceFilter || undefined;

  const reviewsQuery = usePublicWorkerReviewsQuery(
    workerId,
    {
      rating: ratingFilter,
      serviceId: activeServiceFilter,
      sortBy: reviewSortBy,
      page: reviewPage,
      limit: REVIEWS_PAGE_SIZE,
    },
    open && Boolean(workerId),
  );

  const profile = profileQuery.data;
  const activeServices = (profile?.services ?? []).filter(
    (item) => item.isActive,
  );

  const currentServiceOffering = activeServices.find(
    (item) => item.serviceId === currentServiceId,
  );

  const serviceOptionsMap = new Map<string, string>();
  if (currentServiceId) {
    serviceOptionsMap.set(
      currentServiceId,
      currentServiceOffering?.title?.trim() ||
        currentServiceName?.trim() ||
        "Dịch vụ đang xem",
    );
  }
  for (const offering of activeServices) {
    if (!serviceOptionsMap.has(offering.serviceId)) {
      serviceOptionsMap.set(
        offering.serviceId,
        offering.title?.trim() || "Dịch vụ HandyGo",
      );
    }
  }
  const serviceFilterOptions = Array.from(serviceOptionsMap.entries()).map(
    ([value, label]) => ({ value, label }),
  );

  const reviews = reviewsQuery.data?.data ?? [];
  const reviewsPagination = reviewsQuery.data?.pagination;
  const reviewsTotal = reviewsPagination?.total ?? 0;
  const reviewsTotalPages = Math.max(1, reviewsPagination?.totalPages ?? 1);

  const stats = profile?.stats;
  const ratingCount = stats?.ratingCount ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[100] bg-slate-950/40 backdrop-blur-[2px]"
        className="z-[101] flex max-h-[85dvh] w-full max-w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl ring-0 sm:max-w-[720px]"
      >
        {/* FIXED HEADER */}
        <DialogHeader className="shrink-0 flex-row items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <DialogTitle className="text-lg font-bold text-slate-900">
              Hồ sơ thợ
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-slate-500">
              Thông tin công khai và đánh giá từ khách hàng
            </DialogDescription>
          </div>
          <button
            type="button"
            aria-label="Đóng hồ sơ thợ"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-[#FF5E14]"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </DialogHeader>

        {/* SCROLLABLE BODY */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {profileQuery.isPending ? (
            <div role="status" aria-label="Đang tải hồ sơ thợ" className="space-y-5">
              <div className="flex items-center gap-4">
                <Skeleton className="h-16 w-16 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-44 rounded-md" />
                  <Skeleton className="h-4 w-64 max-w-full rounded-md" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Skeleton className="h-20 rounded-xl" />
                <Skeleton className="h-20 rounded-xl" />
                <Skeleton className="h-20 rounded-xl" />
              </div>
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          ) : profileQuery.isError || !profile ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
              <AlertCircle
                size={28}
                aria-hidden="true"
                className="mx-auto mb-2.5 text-red-500"
              />
              <p className="text-sm font-medium text-slate-700">
                Không thể tải thông tin hồ sơ thợ.
              </p>
              <button
                type="button"
                onClick={() => void profileQuery.refetch()}
                className="mt-3 cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <>
              {/* A. THÔNG TIN CƠ BẢN */}
              <section className="space-y-3">
                <div className="flex items-start gap-4">
                  <PublicWorkerAvatar
                    src={profile.avatarUrl}
                    displayName={profile.displayName}
                    sizeClassName="h-16 w-16 sm:h-[72px] sm:w-[72px]"
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words text-lg font-bold text-slate-900">
                        {profile.displayName}
                      </h3>
                      {profile.isVerified && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          <ShieldCheck size={13} aria-hidden="true" />
                          Đã xác minh danh tính
                        </span>
                      )}
                    </div>

                    {profile.headline && (
                      <p className="text-sm font-medium text-slate-600">
                        {profile.headline}
                      </p>
                    )}

                    <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 sm:text-sm">
                      <MapPin size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
                      <span>{formatPublicWorkerAreas(profile.serviceAreas)}</span>
                    </p>
                  </div>
                </div>

                {profile.bio?.trim() && (
                  <p className="whitespace-pre-line break-words rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
                    {profile.bio}
                  </p>
                )}
              </section>

              {/* B. THỐNG KÊ (3 Ô NẰM NGANG) */}
              <section
                aria-label="Thống kê tổng quan"
                className="grid grid-cols-3 gap-2.5 sm:gap-3"
              >
                <div className="rounded-xl bg-slate-50 p-3 text-center sm:p-4">
                  <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
                    Điểm đánh giá
                  </p>
                  <p className="mt-1 inline-flex items-center justify-center gap-1 text-base font-bold tabular-nums text-slate-900 sm:text-xl">
                    {ratingCount > 0 ? (
                      <>
                        <span>
                          {formatWorkerAverageRating(
                            profile.stats.averageRating,
                            ratingCount,
                          )}
                        </span>
                        <Star
                          size={15}
                          aria-hidden="true"
                          className="fill-amber-400 text-amber-500"
                        />
                      </>
                    ) : (
                      <span className="text-sm font-semibold text-slate-500">
                        Chưa có
                      </span>
                    )}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 p-3 text-center sm:p-4">
                  <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
                    Lượt đánh giá
                  </p>
                  <p className="mt-1 text-base font-bold tabular-nums text-slate-900 sm:text-xl">
                    {ratingCount}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 p-3 text-center sm:p-4">
                  <p className="text-[11px] font-medium text-slate-500 sm:text-xs">
                    Đơn hoàn thành
                  </p>
                  <p className="mt-1 text-base font-bold tabular-nums text-slate-900 sm:text-xl">
                    {profile.stats.completedOrderCount}
                  </p>
                </div>
              </section>

              {/* C. CHUYÊN MÔN */}
              <section className="space-y-3 border-t border-slate-100 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Wrench size={15} aria-hidden="true" className="text-slate-500" />
                    Chuyên môn & Dịch vụ cung cấp
                  </h4>

                  {currentServiceOffering && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                      <Briefcase size={13} aria-hidden="true" className="text-slate-400" />
                      Kinh nghiệm dịch vụ đang xem:{" "}
                      <strong className="font-semibold text-slate-900">
                        {currentServiceOffering.experienceYears} năm
                      </strong>
                    </span>
                  )}
                </div>

                {activeServices.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {activeServices.map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
                      >
                        <span>
                          {item.title?.trim() ||
                            (item.serviceId === currentServiceId &&
                            currentServiceName
                              ? currentServiceName
                              : "Dịch vụ HandyGo")}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">
                          {item.experienceYears} năm
                        </span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Chưa có dịch vụ đang hoạt động.
                  </p>
                )}
              </section>

              {/* D. THỐNG KÊ ĐÁNH GIÁ TỔNG QUAN */}
              <section className="space-y-3 border-t border-slate-100 pt-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    Thống kê đánh giá tổng quan
                  </h4>
                  <span className="text-xs text-slate-500">
                    Tổng hợp tất cả dịch vụ ({ratingCount} đánh giá)
                  </span>
                </div>

                {ratingCount === 0 ? (
                  <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
                    Thợ chưa có đánh giá nào từ khách hàng.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {[5, 4, 3, 2, 1].map((star) => {
                      const count = Number(
                        profile.stats.ratingDistribution?.[String(star)] ?? 0,
                      );
                      const percent =
                        ratingCount > 0 ? Math.round((count / ratingCount) * 100) : 0;

                      return (
                        <div key={star} className="flex items-center gap-3 text-xs">
                          <span className="inline-flex w-11 shrink-0 items-center justify-end gap-1 font-medium text-slate-700">
                            <span>{star}</span>
                            <Star
                              size={12}
                              aria-hidden="true"
                              className="fill-amber-400 text-amber-500"
                            />
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-amber-400 transition-all"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className="w-8 shrink-0 text-right tabular-nums text-slate-600">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* E. DANH SÁCH REVIEW & BỘ LỌC REVIEW */}
              <section className="space-y-4 border-t border-slate-100 pt-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                    <MessageSquare size={15} aria-hidden="true" className="text-slate-500" />
                    Đánh giá từ khách hàng
                  </h4>
                  {!reviewsQuery.isPending && !reviewsQuery.isError && (
                    <span className="text-xs text-slate-500">
                      {activeServiceFilter
                        ? `${reviewsTotal} đánh giá theo dịch vụ đang lọc`
                        : `${reviewsTotal} đánh giá của tất cả dịch vụ`}
                    </span>
                  )}
                </div>

                {/* FILTER PILLS + DROPDOWNS */}
                <div className="space-y-3">
                  <div
                    role="group"
                    aria-label="Lọc đánh giá theo số sao"
                    className="flex flex-wrap gap-1.5"
                  >
                    {STAR_FILTER_OPTIONS.map((option) => {
                      const active = ratingFilter === option.value;
                      return (
                        <button
                          key={option.label}
                          type="button"
                          onClick={() => {
                            setRatingFilter(option.value);
                            setReviewPage(1);
                          }}
                          aria-pressed={active}
                          className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border-[#FF5E14] bg-[#FFF4EB] text-[#FF5E14]"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="relative">
                      <select
                        aria-label="Lọc đánh giá theo dịch vụ"
                        value={serviceFilter}
                        onChange={(event) => {
                          setServiceFilter(event.target.value);
                          setReviewPage(1);
                        }}
                        className="h-9 w-full cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none focus:border-[#FF5E14]"
                      >
                        <option value="">Tất cả dịch vụ</option>
                        {serviceFilterOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                    </div>

                    <div className="relative">
                      <select
                        aria-label="Sắp xếp đánh giá"
                        value={reviewSortBy}
                        onChange={(event) => {
                          setReviewSortBy(
                            event.target.value as PublicReviewSortBy,
                          );
                          setReviewPage(1);
                        }}
                        className="h-9 w-full cursor-pointer appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none focus:border-[#FF5E14]"
                      >
                        {(
                          Object.keys(
                            REVIEW_SORT_LABELS,
                          ) as PublicReviewSortBy[]
                        ).map((key) => (
                          <option key={key} value={key}>
                            {REVIEW_SORT_LABELS[key]}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                    </div>
                  </div>
                </div>

                {/* REVIEWS LIST STATES */}
                {reviewsQuery.isPending ? (
                  <div role="status" aria-label="Đang tải đánh giá" className="space-y-3 py-2">
                    {Array.from({ length: 2 }).map((_, index) => (
                      <div key={index} className="space-y-2 border-b border-slate-100 pb-4">
                        <Skeleton className="h-4 w-36 rounded-md" />
                        <Skeleton className="h-4 w-full rounded-md" />
                        <Skeleton className="h-4 w-2/3 rounded-md" />
                      </div>
                    ))}
                  </div>
                ) : reviewsQuery.isError ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
                    <p className="text-xs text-red-600">
                      Không thể tải danh sách đánh giá.
                    </p>
                    <button
                      type="button"
                      onClick={() => void reviewsQuery.refetch()}
                      className="mt-2 cursor-pointer text-xs font-semibold text-[#FF5E14] hover:underline"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : reviews.length === 0 ? (
                  <div className="rounded-xl bg-slate-50 px-4 py-6 text-center">
                    <p className="text-xs font-medium text-slate-600">
                      Chưa có đánh giá nào phù hợp với bộ lọc hiện tại.
                    </p>
                    {(activeServiceFilter || ratingFilter !== undefined) && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceFilter("");
                          setRatingFilter(undefined);
                          setReviewPage(1);
                        }}
                        className="mt-2 cursor-pointer text-xs font-semibold text-[#FF5E14] hover:underline"
                      >
                        Xem đánh giá của tất cả dịch vụ
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {reviews.map((review) => (
                      <ReviewRow key={review.id} review={review} />
                    ))}
                  </div>
                )}

                {!reviewsQuery.isPending &&
                  !reviewsQuery.isError &&
                  reviewsTotalPages > 1 && (
                    <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <span>
                        Trang {reviewPage} / {reviewsTotalPages}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={reviewPage <= 1 || reviewsQuery.isFetching}
                          onClick={() =>
                            setReviewPage((prev) => Math.max(1, prev - 1))
                          }
                          className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Trước
                        </button>
                        <button
                          type="button"
                          disabled={
                            reviewPage >= reviewsTotalPages ||
                            reviewsQuery.isFetching
                          }
                          onClick={() =>
                            setReviewPage((prev) =>
                              Math.min(reviewsTotalPages, prev + 1),
                            )
                          }
                          className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Sau
                        </button>
                      </div>
                    </div>
                  )}
              </section>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
