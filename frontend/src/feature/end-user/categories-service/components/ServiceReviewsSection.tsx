import { useRef, useState } from "react";
import { HttpError } from "@/shared/api/http";
import { usePublicServiceReviewsQuery } from "../hooks/use-public-workers";
import type { ServiceReviewParams } from "../types/public-service-reviews";
import { getPaginationRange } from "../utils/public-worker-utils";
import { PublicServiceReviewCard, ReviewStars } from "./PublicServiceReviewCard";

const defaults: ServiceReviewParams = { page: 1, limit: 10, sortBy: "newest" };
const ratings = [5, 4, 3, 2, 1] as const;
const control = "cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-orange-400 aria-pressed:border-orange-500 aria-pressed:bg-orange-100 aria-pressed:text-orange-800 aria-[current=page]:bg-orange-100 aria-[current=page]:text-orange-800 disabled:cursor-default disabled:opacity-50";
const action = "cursor-pointer rounded-xl bg-[#FF5E14] px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-600";

function LoadingRows() {
  return (
    <div role="status" aria-label="Đang tải đánh giá" className="space-y-4 py-5 motion-safe:animate-pulse">
      {[1, 2].map((i) => (
        <div key={i} className="flex gap-3">
          <div className="size-9 rounded-full bg-slate-100" />
          <div className="flex-1 space-y-3">
            <div className="h-4 w-36 rounded bg-slate-100" />
            <div className="h-3 w-24 rounded bg-slate-100" />
            <div className="h-4 w-2/3 rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ServiceReviewsSection({ serviceId, onOpenDownload }: {
  serviceId: string;
  onOpenDownload: () => void;
}) {
  const [params, setParams] = useState(defaults);
  const sortControl = useRef<HTMLSelectElement>(null);
  const { page, rating, hasComment, sortBy } = params;
  const query = usePublicServiceReviewsQuery(serviceId, params);
  const stats = query.data?.stats;
  // Only the overall summary is independent of the selected filters and page.
  const current = query.isPlaceholderData ? undefined : query.data;
  const totalPages = current?.pagination.totalPages ?? 0;
  if (current && !query.isFetching && !query.isError && page > Math.max(1, totalPages)) {
    setParams({ ...params, page: Math.max(1, totalPages) });
  }

  function filter(changes: Partial<ServiceReviewParams>) {
    setParams({ ...params, ...changes, page: 1 });
  }

  function changePage(nextPage: number) {
    if (page === nextPage || query.isFetching) return;
    // The pager unmounts during loading. Keep keyboard focus above the new rows.
    sortControl.current?.focus();
    setParams({ ...params, page: nextPage });
  }

  function reset() {
    if (page === 1 && !rating && !hasComment && sortBy === "newest") {
      void query.refetch();
    } else {
      setParams(defaults);
    }
  }

  const status = query.error instanceof HttpError ? query.error.status : undefined;
  const errorMessage = status === 400 ? "Bộ lọc đánh giá không hợp lệ."
    : status === 404 ? "Đánh giá hiện không khả dụng."
    : status === 429 ? "Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau."
    : "Không thể tải đánh giá lúc này.";

  return (
    <section aria-labelledby="service-reviews-title" className="border-t border-slate-100 bg-white py-10 sm:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 id="service-reviews-title" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Đánh giá từ khách hàng
        </h2>
        <p className="mb-6 mt-2 text-sm text-slate-600 sm:text-base">
          Nhận xét về những thợ đã thực hiện dịch vụ này.
        </p>
        {query.isError ? (
          <div role="alert" className="space-y-3 py-6 text-center text-slate-600">
            <p>{errorMessage}</p>
            {status !== 404 && status !== 429 && (
              <button type="button" className={control} disabled={query.isFetching}
                onClick={status === 400 ? reset : () => void query.refetch()}>
                {status === 400 ? "Đặt lại bộ lọc" : "Thử lại"}
              </button>
            )}
          </div>
        ) : !stats ? (
          <>
            <div className="h-32 rounded-2xl bg-orange-50 motion-safe:animate-pulse" />
            <LoadingRows />
          </>
        ) : stats.ratingCount === 0 ? (
          <p className="rounded-2xl bg-slate-50 p-6 text-center text-slate-600">Chưa có đánh giá từ khách hàng</p>
        ) : (
          <>
            <div className="flex flex-col items-center gap-5 rounded-2xl border border-orange-100 bg-orange-50/70 p-5 md:flex-row md:gap-8">
              <div className="shrink-0 space-y-1 text-center md:min-w-40 md:border-r md:border-orange-200 md:pr-8">
                <p className="font-semibold text-orange-700">
                  <span className="text-3xl font-bold">{stats.averageRating.toFixed(1)}</span>/5
                </p>
                <ReviewStars rating={stats.averageRating} />
                <p className="text-sm text-slate-600">{stats.ratingCount} đánh giá</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={control} aria-pressed={!rating}
                  onClick={() => filter({ rating: undefined })}>Tất cả ({stats.ratingCount})</button>
                {ratings.map((star) => (
                  <button key={star} type="button" className={control} aria-pressed={rating === star}
                    onClick={() => filter({ rating: star })}>
                    {star} sao ({stats.ratingDistribution[star]})
                  </button>
                ))}
                <button type="button" className={control} aria-pressed={!!hasComment}
                  onClick={() => filter({ hasComment: hasComment ? undefined : true })}>
                  Có bình luận ({stats.commentCount})
                </button>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <p aria-live="polite" className="text-sm font-semibold text-slate-700">
                {current && `${current.pagination.total} đánh giá`}
              </p>
              <select ref={sortControl} aria-label="Sắp xếp đánh giá" className={control} value={sortBy}
                onChange={(event) => filter({ sortBy: event.target.value as ServiceReviewParams["sortBy"] })}>
                <option value="newest">Mới nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="highest_rating">Điểm cao nhất</option>
                <option value="lowest_rating">Điểm thấp nhất</option>
              </select>
            </div>
            {!current ? <LoadingRows /> : current.data.length === 0 ? (
              <div className="space-y-3 py-8 text-center text-slate-600">
                <p>Không có đánh giá phù hợp</p>
                <button type="button" className={control} onClick={reset}>Đặt lại bộ lọc</button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {current.data.map((review) => (
                  <PublicServiceReviewCard key={review.id} review={review} />
                ))}
              </div>
            )}
            {totalPages > 1 && (
              <nav aria-label="Phân trang đánh giá" className="flex flex-wrap items-center justify-center gap-2 py-4">
                <button type="button" className={control} disabled={page <= 1 || query.isFetching}
                  onClick={() => changePage(page - 1)}>Trước</button>
                {getPaginationRange(page, totalPages).map((item) => typeof item === "number" ? (
                  <button key={item} type="button" className={control} disabled={query.isFetching}
                    aria-label={`Trang đánh giá ${item}`} aria-current={page === item ? "page" : undefined}
                    onClick={() => changePage(item)}>{item}</button>
                ) : <span key={item} aria-hidden="true">…</span>)}
                <button type="button" className={control} disabled={page >= totalPages || query.isFetching}
                  onClick={() => changePage(page + 1)}>Sau</button>
              </nav>
            )}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-4 rounded-2xl bg-slate-50 p-5 text-center font-medium text-slate-800">
              Tải ứng dụng HandyGo để xem chi tiết và đặt thợ
              <button type="button" className={action} onClick={onOpenDownload}>
                Tải ứng dụng
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
