import { ChevronDown } from "lucide-react";
import { splitModerationNote } from "../review-utils";
import type { ReviewDetail } from "../types";
import { ReviewStatusBadge } from "./review-ui";

export default function ReviewHistory({ review }: { review: ReviewDetail }) {
  const { reason, note } = splitModerationNote(review.moderationNote);

  return (
    <details className="group rounded-xl border border-slate-200 bg-white p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
        <span>Kiểm duyệt gần nhất</span>
        <ChevronDown aria-hidden="true" className="size-4 text-slate-400 transition-transform group-open:rotate-180" />
      </summary>
      {review.moderatedByUserId ? (
        <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-[13px] text-slate-600">
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-700">Trạng thái:</span>
            <ReviewStatusBadge status={review.status} />
          </div>
          <dl className="space-y-2">
            <div>
              <dt className="font-medium text-slate-700">Người kiểm duyệt</dt>
              <dd className="wrap-anywhere">{review.moderator?.fullName || review.moderatedByUserId}</dd>
            </div>
            {reason && (
              <div>
                <dt className="font-medium text-slate-700">Phân loại lý do</dt>
                <dd>{reason}</dd>
              </div>
            )}
            {note && (
              <div>
                <dt className="font-medium text-slate-700">Ghi chú gần nhất</dt>
                <dd className="wrap-anywhere whitespace-pre-wrap">{note}</dd>
              </div>
            )}
          </dl>
        </div>
      ) : (
        <p className="mt-3 border-t border-slate-100 pt-3 text-[13px] text-slate-500">
          Đánh giá chưa từng được kiểm duyệt.
        </p>
      )}
    </details>
  );
}
