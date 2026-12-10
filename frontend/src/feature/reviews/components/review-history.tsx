
import { splitModerationNote } from "../review-utils";
import type { ReviewDetail } from "../types";
import { ReviewStatusBadge } from "./review-ui";

export default function ReviewHistory({ review }: { review: ReviewDetail }) {
  const { reason, note } = splitModerationNote(review.moderationNote);

  return (
    <details open className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer text-[13px] font-semibold text-slate-900">Kiểm duyệt gần nhất</summary>
      {review.moderatedByUserId ? (
        <div className="mt-3 space-y-2 text-[13px] text-slate-600">
          <ReviewStatusBadge status={review.status} />
          <dl className="space-y-2">
            <div><dt className="font-medium text-slate-700">Người thực hiện</dt><dd className="wrap-anywhere">{review.moderator?.fullName || review.moderatedByUserId}</dd></div>
            {reason && <div><dt className="font-medium text-slate-700">Phân loại lý do</dt><dd>{reason}</dd></div>}
            {note && <div><dt className="font-medium text-slate-700">Ghi chú</dt><dd className="wrap-anywhere whitespace-pre-wrap">{note}</dd></div>}
          </dl>
        </div>
      ) : <p className="mt-2 text-[13px] text-slate-500">Đánh giá chưa được kiểm duyệt.</p>}
    </details>
  );
}
