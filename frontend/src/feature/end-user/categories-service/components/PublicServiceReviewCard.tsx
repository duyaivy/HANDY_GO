import { BadgeCheck, CircleUserRound, Star } from "lucide-react";
import type { ServiceReview } from "../types/public-service-reviews";
import { formatCriterionValue, formatPublicReviewDate } from "../utils/public-worker-utils";

export function ReviewStars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} trên 5 sao`} className="inline-flex gap-0.5">
      {[0, 1, 2, 3, 4].map((index) => (
        <span key={index} className="relative" aria-hidden="true">
          <Star size={16} className="fill-slate-200 text-slate-200" />
          <span
            className="absolute inset-0 overflow-hidden"
            style={{ width: `${Math.max(0, Math.min(1, rating - index)) * 100}%` }}
          >
            <Star size={16} className="fill-amber-400 text-amber-400" />
          </span>
        </span>
      ))}
    </span>
  );
}

export function PublicServiceReviewCard({ review }: { review: ServiceReview }) {
  const criteria = [
    ["Thái độ", review.attitudeRating],
    ["Chất lượng", review.qualityRating],
    ["Tốc độ", review.speedRating],
  ] as const;

  return (
    <article className="flex gap-3 py-4 text-sm text-slate-700 sm:gap-4">
      <CircleUserRound aria-hidden="true" className="size-9 shrink-0 rounded-full bg-slate-100 p-1.5 text-slate-500" />
      <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="font-semibold text-slate-900">{review.reviewer.displayName}</h3>
          <time className="text-xs text-slate-500" dateTime={review.createdAt}>
            {formatPublicReviewDate(review.createdAt)}
          </time>
        </div>
        <div className="flex items-center gap-2">
          <ReviewStars rating={review.rating} />
          {review.isEdited && <span className="text-xs text-slate-500">Đã chỉnh sửa</span>}
        </div>
        <p>
          Thợ thực hiện: <strong>{review.worker.displayName}</strong>
          {review.worker.isVerified && (
            <BadgeCheck aria-label="Đã xác minh" role="img" size={16} className="ml-1 inline text-blue-600" />
          )}
        </p>
        {review.comment?.trim() && <p className="whitespace-pre-wrap leading-relaxed">{review.comment}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 empty:hidden">
          {criteria.map(([label, value]) => value && (
            <span key={label}>{label}: {formatCriterionValue(value)}</span>
          ))}
        </div>
      </div>
    </article>
  );
}
