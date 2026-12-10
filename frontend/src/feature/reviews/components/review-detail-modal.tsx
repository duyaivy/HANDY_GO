
import { X } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useReviewDetailQuery, useReviewModeration } from "../hooks/use-reviews";
import { describeReviewCriterion, formatReviewDate, getReviewError } from "../review-utils";
import type { ReviewPerson } from "../types";
import ReviewAnalysis from "./review-analysis";
import ReviewHistory from "./review-history";
import ReviewMediaList from "./review-media";
import ReviewModerationForm from "./review-moderation-form";
import { ReviewError, ReviewRating, ReviewStatusBadge } from "./review-ui";

const criterionFields = [
  ["attitudeRating", "Thái độ phục vụ"],
  ["qualityRating", "Chất lượng dịch vụ"],
  ["speedRating", "Tốc độ thực hiện"],
] as const;

function PersonField({ label, person, id }: { label: string; person: ReviewPerson | null; id: string }) {
  return (
    <div>
      <dt className="font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 wrap-anywhere font-medium text-slate-900">{person?.fullName || "Chưa cập nhật tên"}</dd>
      <dd className="wrap-anywhere text-[12px] text-slate-500">{id}</dd>
    </div>
  );
}

export default function ReviewDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useReviewDetailQuery(id);
  const moderation = useReviewModeration(id);
  const review = detail.data;
  const unavailable = !detail.isFetchedAfterMount || !detail.isSuccess;
  const awaitingVerification = moderation.verification && moderation.verification.result !== "verified";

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
        className="z-[101] flex h-[100dvh] max-h-[100dvh] w-full max-w-full min-w-0 flex-col gap-0 overflow-hidden rounded-none bg-white p-0 font-['Inter',sans-serif] text-slate-900 shadow-2xl ring-0 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:max-w-[720px] sm:rounded-2xl"
      >
        <DialogHeader className="shrink-0 flex-row items-start justify-between gap-4 border-b border-slate-100 px-4 py-4 sm:px-7">
          <div>
            <DialogTitle className="text-[16px] leading-normal font-semibold sm:text-[18px]">Chi tiết đánh giá</DialogTitle>
            <DialogDescription className="mt-1 text-[13px] text-slate-500">Thông tin và kiểm duyệt đánh giá của khách hàng</DialogDescription>
          </div>
          <button type="button" aria-label="Đóng chi tiết" onClick={close} disabled={moderation.pending} className="cursor-pointer rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-50">
            <X aria-hidden="true" className="size-5" />
          </button>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin] sm:px-7 sm:py-5">
          {detail.isPending && <div role="status" aria-label="Đang tải chi tiết" className="space-y-3">
            <Skeleton className="h-24 w-full rounded-xl" /><Skeleton className="h-24 w-full rounded-xl" />
          </div>}
          {detail.error && !awaitingVerification && (
            <ReviewError message={getReviewError(detail.error, "Không thể tải chi tiết đánh giá.")} onRetry={() => void detail.refetch()} />
          )}
          {review && (
            <>
              <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-slate-900">Thông tin chung</h3>
                  <ReviewStatusBadge status={review.status} />
                </div>
                <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
                  <div><dt className="font-medium text-slate-500">Mã đánh giá</dt><dd className="mt-0.5 wrap-anywhere">{review.id}</dd></div>
                  <div><dt className="font-medium text-slate-500">Mã đơn hàng</dt><dd className="mt-0.5 wrap-anywhere">{review.orderId}</dd></div>
                  <PersonField label="Khách hàng" person={review.customer} id={review.customerUserId} />
                  <PersonField label="Thợ" person={review.worker} id={review.workerUserId} />
                  <div><dt className="font-medium text-slate-500">Ngày đánh giá</dt><dd className="mt-0.5"><time dateTime={review.createdAt}>{formatReviewDate(review.createdAt)}</time></dd></div>
                  {(review.isEdited || review.editedAt) && (
                    <div>
                      <dt className="font-medium text-slate-500">{review.isEdited ? "Đã chỉnh sửa" : "Ngày chỉnh sửa"}</dt>
                      {review.editedAt && <dd className="mt-0.5"><time dateTime={review.editedAt}>{formatReviewDate(review.editedAt)}</time></dd>}
                    </div>
                  )}
                </dl>
              </section>
              <section className="space-y-2 rounded-xl border border-slate-200 p-4">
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
                <p className="wrap-anywhere whitespace-pre-wrap text-[13px] text-slate-700">{review.comment || "Không có nhận xét"}</p>
                <ReviewMediaList media={review.media} />
              </section>
              <ReviewAnalysis key={JSON.stringify([review.rating, review.comment])} rating={review.rating} comment={review.comment} disabled={unavailable || moderation.pending} />
              <ReviewHistory review={review} />
            </>
          )}
          {(review || awaitingVerification) && (
            <ReviewModerationForm review={review} moderation={moderation} unavailable={unavailable} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
