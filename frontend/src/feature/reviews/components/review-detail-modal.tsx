import { useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useReviewDetailQuery, useReviewModeration } from "../hooks/use-reviews";
import { describeReviewCriterion, formatReviewDate, getReviewError } from "../review-utils";
import type { ReviewPerson } from "../types";
import ReviewAnalysis from "./review-analysis";
import ReviewHistory from "./review-history";
import ReviewList from "./review-list";
import ReviewMediaList from "./review-media";
import ReviewModerationForm from "./review-moderation-form";
import { CopyUuidValue, ReviewAvatar, ReviewError, ReviewRating, ReviewStatusBadge } from "./review-ui";

const criterionFields = [
  ["attitudeRating", "Thái độ phục vụ"],
  ["qualityRating", "Chất lượng dịch vụ"],
  ["speedRating", "Tốc độ thực hiện"],
] as const;

function PersonField({ label, person, action, onOpen, disabled }: {
  label: string;
  person: ReviewPerson | null;
  action: string;
  onOpen: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ReviewAvatar person={person} />
      <div className="min-w-0">
        <p className="text-[12px] text-slate-500">{label}</p>
        <p className="wrap-anywhere text-[13px] font-semibold text-slate-900">{person?.fullName || "Chưa cập nhật tên"}</p>
        <button
          type="button"
          disabled={disabled}
          onClick={onOpen}
          className="mt-0.5 cursor-pointer text-left text-[12px] font-medium text-[#FF5E14] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          {action}
        </button>
      </div>
    </div>
  );
}

export default function ReviewDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [history, setHistory] = useState<"customer" | "worker" | null>(null);
  const detail = useReviewDetailQuery(id);
  const moderation = useReviewModeration(id);
  const review = detail.data;
  const unavailable = !detail.isFetchedAfterMount || !detail.isSuccess;
  const awaitingVerification = moderation.verification && moderation.verification.result !== "verified";

  function showHistory(role: "customer" | "worker") {
    bodyRef.current?.querySelectorAll("video").forEach((video) => {
      if (!video.paused) video.pause();
    });
    setHistory(role);
  }

  function close() {
    if (!moderation.isPending()) onClose();
  }

  return (
    <Dialog open onOpenChange={(open, event) => {
      if (open) return;
      if (moderation.isPending()) event.cancel();
      else close();
    }}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[100] bg-slate-950/40 backdrop-blur-[3px]"
        className={`z-[101] flex h-[100dvh] max-h-[100dvh] w-full max-w-full min-w-0 flex-col gap-0 overflow-hidden rounded-none bg-white p-0 font-['Inter',sans-serif] text-slate-900 shadow-2xl ring-0 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl ${
          history ? "sm:max-w-[min(980px,95vw)]" : "sm:max-w-[720px]"
        }`}
      >
        <DialogHeader className="shrink-0 flex-row items-start justify-between gap-4 border-b border-slate-100 px-4 py-4 sm:px-7">
          <div>
            <DialogTitle className="text-[16px] leading-normal font-semibold sm:text-[18px]">
              {history === "customer" ? "Đánh giá đã viết" : history === "worker" ? "Đánh giá đã nhận" : "Chi tiết đánh giá"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] text-slate-500">
              {history ? review?.[history]?.fullName || "Chưa cập nhật tên" : "Thông tin và kiểm duyệt đánh giá của khách hàng"}
            </DialogDescription>
          </div>
          <button
            type="button"
            aria-label="Đóng chi tiết"
            onClick={close}
            disabled={moderation.pending}
            className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </DialogHeader>

        {history && review && (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-6 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin]">
            <ReviewList scope={history === "customer" ? { customerUserId: review.customerUserId } : { workerUserId: review.workerUserId }} />
          </div>
        )}

        <div
          ref={bodyRef}
          hidden={!!history}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin] sm:px-7 sm:py-5"
        >
          {detail.isPending && (
            <div role="status" aria-label="Đang tải chi tiết" className="space-y-4">
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-4 w-28 rounded-md" />
                  <Skeleton className="h-6 w-24 rounded-full" />
                </div>
                <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 sm:gap-6">
                  {[0, 1].map((item) => (
                    <div key={item} className="flex items-center gap-3">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-16 rounded-md" />
                        <Skeleton className="h-4 w-28 rounded-md" />
                        <Skeleton className="h-3 w-24 rounded-md" />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((item) => (
                    <div key={item} className="space-y-1.5">
                      <Skeleton className="h-3 w-24 rounded-md" />
                      <Skeleton className="h-4 w-32 rounded-md" />
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <Skeleton className="h-4 w-32 rounded-md" />
                <Skeleton className="h-4 w-28 rounded-md" />
                <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
                  {[0, 1, 2].map((item) => (
                    <div key={item} className="space-y-1.5">
                      <Skeleton className="h-3 w-24 rounded-md" />
                      <Skeleton className="h-4 w-16 rounded-md" />
                    </div>
                  ))}
                </div>
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-4/5 rounded-md" />
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-4 w-32 rounded-md" />
                  <Skeleton className="h-9 w-36 rounded-lg" />
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <Skeleton className="h-4 w-36 rounded-md" />
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((item) => (
                    <Skeleton key={item} className="h-10 w-full rounded-lg" />
                  ))}
                </div>
              </div>
            </div>
          )}
          {detail.error && !awaitingVerification && (
            <ReviewError message={getReviewError(detail.error, "Không thể tải chi tiết đánh giá.")} onRetry={() => void detail.refetch()} />
          )}

          {review && (
            <>
              {/* 1. Thông tin chung */}
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-slate-900">Thông tin chung</h3>
                  <ReviewStatusBadge status={review.status} />
                </div>
                <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 sm:gap-6">
                  <PersonField
                    label="Khách hàng"
                    person={review.customer}
                    action="Xem đánh giá đã viết"
                    disabled={!review.customerUserId || moderation.pending}
                    onOpen={() => showHistory("customer")}
                  />
                  <PersonField
                    label="Thợ"
                    person={review.worker}
                    action="Xem đánh giá đã nhận"
                    disabled={!review.workerUserId || moderation.pending}
                    onOpen={() => showHistory("worker")}
                  />
                </div>
                <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-[13px] sm:grid-cols-2">
                  <div>
                    <dt className="font-medium text-slate-500">Mã đơn hàng</dt>
                    <dd className="mt-0.5"><CopyUuidValue value={review.orderId} label="Sao chép mã đơn hàng" /></dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Dịch vụ</dt>
                    <dd className="mt-0.5 wrap-anywhere text-slate-900">{review.serviceName?.trim() || "Chưa có thông tin dịch vụ"}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Ngày đánh giá</dt>
                    <dd className="mt-0.5 text-slate-900">
                      <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt)}</time>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Tình trạng kiểm duyệt</dt>
                    <dd className="mt-0.5 text-slate-900">
                      {review.moderatedByUserId ? "Đã từng kiểm duyệt" : "Chưa từng kiểm duyệt"}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 2. Nội dung đánh giá */}
              <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-[13px] font-semibold text-slate-900">Nội dung đánh giá</h3>
                <ReviewRating rating={review.rating} />
                <dl className="grid gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] sm:grid-cols-3">
                  {criterionFields.map(([field, title]) => {
                    const { label, color } = describeReviewCriterion(review[field]);
                    return (
                      <div key={field}>
                        <dt className="text-slate-600">{title}</dt>
                        <dd className={`font-medium ${color}`}>{label}</dd>
                      </div>
                    );
                  })}
                </dl>
                <p className="wrap-anywhere whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">
                  {review.comment || "Không có nhận xét"}
                </p>
                <ReviewMediaList media={review.media} />
                {(review.isEdited || review.editedAt) && (
                  <p className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-[12px] text-slate-500">
                    <span>Đã chỉnh sửa</span>
                    {review.editedAt && <time dateTime={review.editedAt}>{formatReviewDate(review.editedAt)}</time>}
                  </p>
                )}
              </section>

              {/* 3. Phân tích nội dung */}
              <ReviewAnalysis
                key={JSON.stringify([review.rating, review.comment])}
                rating={review.rating}
                comment={review.comment}
                disabled={unavailable || moderation.pending}
              />

              {/* 4. Kiểm duyệt gần nhất */}
              <ReviewHistory review={review} />
            </>
          )}

          {/* 5. Kiểm duyệt đánh giá */}
          {(review || awaitingVerification) && (
            <ReviewModerationForm
              review={review}
              moderation={moderation}
              unavailable={unavailable || !!history}
            />
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-100 bg-white px-4 py-3 sm:px-7">
          {history && (
            <button
              type="button"
              className="mr-auto inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-[#FF5E14] hover:underline"
              onClick={() => setHistory(null)}
            >
              <ArrowLeft aria-hidden="true" className="size-4" /> Quay lại chi tiết
            </button>
          )}
          <button
            type="button"
            disabled={moderation.pending}
            onClick={close}
            className="h-10 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Đóng
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
