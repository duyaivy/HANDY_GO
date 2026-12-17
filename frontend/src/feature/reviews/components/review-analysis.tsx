import { AlertTriangle, ScanText } from "lucide-react";
import { useReviewAnalysis } from "../hooks/use-reviews";
import { getReviewError, MODERATION_REASONS, SENTIMENT_LABELS } from "../review-utils";
import type { SuspiciousFlag } from "../types";

const flagLabels = {
  rating_text_mismatch: "Số sao mâu thuẫn với nội dung",
  possible_seeding: "Có dấu hiệu seeding",
  contains_contact_or_link: "Có thông tin liên hệ hoặc liên kết",
  gibberish_or_spam: "Có dấu hiệu spam hoặc nội dung vô nghĩa",
} satisfies Record<SuspiciousFlag, string>;

const confidenceFormat = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const scoreFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

export default function ReviewAnalysis({ rating, comment, disabled }: {
  rating: number;
  comment: string | null;
  disabled: boolean;
}) {
  const { data, error, isPending, mutate } = useReviewAnalysis();

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-slate-900">Phân tích nội dung</h3>
        <button
          type="button"
          disabled={isPending || disabled}
          onClick={() => mutate({ rating, comment })}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ScanText aria-hidden="true" className="size-4" />
          {isPending ? "Đang phân tích…" : "Phân tích đánh giá"}
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] text-red-600">{getReviewError(error, "Không thể phân tích đánh giá.")}</p>}
      {data && (
        <div aria-live="polite" className="space-y-3 border-t border-slate-100 pt-3 text-[13px] text-slate-600">
          <p>Kết quả phân tích hỗ trợ kiểm duyệt. Trạng thái chỉ thay đổi khi bạn xác nhận kiểm duyệt.</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div><dt className="font-medium text-slate-700">Cảm xúc theo nội dung</dt><dd>{SENTIMENT_LABELS[data.textSentiment]}</dd></div>
            <div><dt className="font-medium text-slate-700">Cảm xúc theo số sao</dt><dd>{SENTIMENT_LABELS[data.starSentiment]}</dd></div>
            <div><dt className="font-medium text-slate-700">Điểm cảm xúc</dt><dd>{scoreFormat.format(data.score)}</dd></div>
            <div><dt className="font-medium text-slate-700">Độ tin cậy</dt><dd>{confidenceFormat.format(data.confidence)}</dd></div>
            {data.matchedPositiveTerms.length > 0 && <div><dt className="font-medium text-slate-700">Từ khóa tích cực</dt><dd className="wrap-anywhere">{data.matchedPositiveTerms.join(", ")}</dd></div>}
            {data.matchedNegativeTerms.length > 0 && <div><dt className="font-medium text-slate-700">Từ khóa tiêu cực</dt><dd className="wrap-anywhere">{data.matchedNegativeTerms.join(", ")}</dd></div>}
            {data.negatedTerms.length > 0 && <div><dt className="font-medium text-slate-700">Từ khóa bị phủ định</dt><dd className="wrap-anywhere">{data.negatedTerms.join(", ")}</dd></div>}
          </dl>
          {data.isSuspicious ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <p className="flex items-center gap-2 font-semibold"><AlertTriangle aria-hidden="true" size={16} /> Dấu hiệu nghi vấn</p>
              {data.suspiciousFlags.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {data.suspiciousFlags.map((flag) => <li key={flag}>{flagLabels[flag] ?? flag}</li>)}
                </ul>
              )}
              {data.suggestedReasonType && <p className="mt-1">Lý do đề xuất: {MODERATION_REASONS[data.suggestedReasonType]}</p>}
            </div>
          ) : (
            <p>Chưa phát hiện dấu hiệu nghi vấn.</p>
          )}
        </div>
      )}
    </section>
  );
}
