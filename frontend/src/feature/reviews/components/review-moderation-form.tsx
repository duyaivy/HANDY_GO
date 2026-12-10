
import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { useReviewModeration } from "../hooks/use-reviews";
import { getReviewError, MODERATION_REASONS, reviewRevision } from "../review-utils";
import type { ModerationReason, ReviewItem, ReviewModerationDraft, ReviewStatus } from "../types";
import { fieldClass, primaryButtonClass, ReviewSelect } from "./review-ui";

const statusOptions = {
  published: "Công khai / Khôi phục",
  flagged: "Đánh dấu nghi vấn",
  hidden: "Ẩn đánh giá",
  removed: "Gỡ bỏ đánh giá",
} satisfies Record<ReviewStatus, string>;

const noteLimit = 1000;
const emptyDraft: ReviewModerationDraft = { status: "", reasonType: "", note: "" };

export default function ReviewModerationForm({ review, moderation, unavailable }: {
  review: ReviewItem | undefined;
  moderation: ReturnType<typeof useReviewModeration>;
  unavailable: boolean;
}) {
  const [localDraft, setDraft] = useState(emptyDraft);
  const [baseline, setBaseline] = useState<string | null>(null);
  const { verification, checking } = moderation;
  const unverified = verification && verification.result !== "verified" ? verification : null;
  const draft = unverified?.draft ?? localDraft;
  const { status, reasonType, note } = draft;
  const revision = review ? reviewRevision(review) : null;
  const changed = baseline !== null && revision !== baseline;
  const trimmed = note.trim();
  const noteRequired = Boolean(status && status !== "published");
  const noteError = note.length > noteLimit
    ? "Ghi chú tối đa 1.000 ký tự."
    : (noteRequired || note.length > 0) && !trimmed
      ? noteRequired ? "Vui lòng nhập ghi chú kiểm duyệt." : "Ghi chú phải có nội dung."
      : "";
  const disabled = unavailable || moderation.pending || Boolean(unverified);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !status || noteError || !baseline || changed) return;
    const request = moderation.submit({
      status,
      reasonType: reasonType || undefined,
      moderationNote: trimmed || undefined,
    }, draft, baseline);
    if (!request) return;

    try {
      const result = await request;
      if (result !== "changed") {
        setDraft(emptyDraft);
        setBaseline(null);
      }
    } catch {
      // The mutation exposes the error and the draft stays available for retry.
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="text-[14px] font-semibold text-slate-900">Kiểm duyệt đánh giá</h3>
      {unverified ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <p role="status" className="font-semibold">Chưa xác minh được kết quả kiểm duyệt.</p>
          {unverified.result === "failed" && <p>Không thể kiểm tra kết quả. Hãy thử lại khi kết nối ổn định.</p>}
          {unverified.result === "unchanged" && <p>Yêu cầu trước vẫn có thể đang xử lý. Hãy kiểm tra lại sau.</p>}
          {unverified.result === "different" && <p>Dữ liệu hiện tại chưa khớp với yêu cầu đã gửi.</p>}
          <button type="button" disabled={checking} onClick={moderation.verify} className="font-semibold underline disabled:opacity-50">
            {checking ? "Đang kiểm tra kết quả…" : "Kiểm tra lại kết quả"}
          </button>
        </div>
      ) : changed ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <p role="status">Đánh giá đã thay đổi trong lúc bạn nhập. Hãy xem lại chi tiết trước khi xác nhận.</p>
          <button type="button" disabled={disabled} onClick={() => setBaseline(revision)} className="font-semibold underline disabled:opacity-50">
            Tôi đã kiểm tra đánh giá mới
          </button>
        </div>
      ) : verification?.result === "verified" && (
        <p role="status" className="text-[13px] text-emerald-700">Trạng thái yêu cầu đã được ghi nhận.</p>
      )}
      {unavailable && !unverified && <p role="status" className="text-[13px] text-slate-500">Cần tải chi tiết mới nhất để kiểm duyệt.</p>}
      <ReviewSelect label="Trạng thái mới" value={status} disabled={disabled} onChange={(event) => {
        const selected = event.target.value as ReviewStatus | "";
        moderation.resetError();
        setBaseline((previous) => previous ?? revision);
        setDraft((previous) => ({ ...previous, status: selected }));
      }}>
        <option value="">Chọn trạng thái</option>
        {(Object.keys(statusOptions) as ReviewStatus[]).map((value) => (
          <option key={value} value={value}>
            {statusOptions[value]}{value === review?.status ? " (hiện tại)" : ""}
          </option>
        ))}
      </ReviewSelect>
      {status && (
        <>
          <ReviewSelect label="Phân loại lý do (tùy chọn)" value={reasonType} disabled={disabled} onChange={(event) => {
            const selected = event.target.value as ModerationReason | "";
            setDraft((previous) => ({ ...previous, reasonType: selected }));
          }}>
            <option value="">Chọn lý do</option>
            {Object.entries(MODERATION_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </ReviewSelect>
          <div>
            <label htmlFor="review-moderation-note" className="mb-1 block text-[12px] font-medium text-slate-600">Ghi chú kiểm duyệt</label>
            <textarea
              id="review-moderation-note"
              rows={3}
              maxLength={noteLimit}
              required={noteRequired}
              aria-invalid={Boolean(noteError)}
              aria-describedby={noteError ? "review-note-count review-note-error" : "review-note-count"}
              value={note}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.value;
                setDraft((previous) => ({ ...previous, note: value }));
              }}
              placeholder={noteRequired ? "Nhập ghi chú bắt buộc" : "Ghi chú (tùy chọn)"}
              className={`${fieldClass} block min-h-20 resize-y py-2`}
            />
            <div className="mt-1 flex justify-between gap-2 text-[12px]">
              {noteError && <p id="review-note-error" className="text-red-600">{noteError}</p>}
              <p id="review-note-count" className="ml-auto shrink-0 text-slate-500">{note.length.toLocaleString("vi-VN")} / 1.000</p>
            </div>
          </div>
          {status === "removed" && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              Đánh giá sẽ được gỡ khỏi hiển thị công khai. Hệ thống vẫn lưu dữ liệu đánh giá.
            </p>
          )}
        </>
      )}
      {moderation.error && (
        <p role="alert" className="text-[13px] text-red-600">{getReviewError(moderation.error, "Không thể kiểm duyệt đánh giá.")}</p>
      )}
      <div className="flex justify-end">
        <button type="submit" className={primaryButtonClass} disabled={disabled || changed || !status || Boolean(noteError)}>
          {moderation.pending ? "Đang kiểm duyệt…" : "Xác nhận"}
        </button>
      </div>
    </form>
  );
}
