
import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { useReviewModeration } from "../hooks/use-reviews";
import { getReviewError, MODERATION_REASONS } from "../review-utils";
import type { ModerationReason, ReviewStatus } from "../types";
import { fieldClass, primaryButtonClass, ReviewSelect } from "./review-ui";

const statusOptions = {
  published: "Công khai / Khôi phục",
  flagged: "Đánh dấu nghi vấn",
  hidden: "Ẩn đánh giá",
  removed: "Gỡ bỏ đánh giá",
} satisfies Record<ReviewStatus, string>;

const noteLimit = 1000;

export default function ReviewModerationForm({ currentStatus, moderation, unavailable }: {
  currentStatus: ReviewStatus;
  moderation: ReturnType<typeof useReviewModeration>;
  unavailable: boolean;
}) {
  const [status, setStatus] = useState<ReviewStatus | "">("");
  const [reason, setReason] = useState<ModerationReason | "">("");
  const [note, setNote] = useState("");
  const trimmed = note.trim();
  const noteRequired = Boolean(status && status !== "published");
  const noteError = note.length > noteLimit
    ? "Ghi chú tối đa 1.000 ký tự."
    : (noteRequired || note.length > 0) && !trimmed
      ? noteRequired ? "Vui lòng nhập ghi chú kiểm duyệt." : "Ghi chú phải có nội dung."
      : "";
  const disabled = unavailable || moderation.pending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !status || noteError) return;
    const request = moderation.submit({
      status,
      reasonType: reason || undefined,
      moderationNote: trimmed || undefined,
    });
    if (!request) return;

    try {
      await request;
      setStatus("");
      setReason("");
      setNote("");
    } catch {
      // The mutation exposes the error and the draft stays available for retry.
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="text-[14px] font-semibold text-slate-900">Kiểm duyệt đánh giá</h3>
      <ReviewSelect label="Trạng thái mới" value={status} disabled={disabled} onChange={(event) => {
        moderation.resetError();
        setStatus(event.target.value as ReviewStatus | "");
      }}>
        <option value="">Chọn trạng thái</option>
        {(Object.keys(statusOptions) as ReviewStatus[]).map((value) => (
          <option key={value} value={value}>
            {statusOptions[value]}{value === currentStatus ? " (hiện tại)" : ""}
          </option>
        ))}
      </ReviewSelect>
      {status && (
        <>
          <ReviewSelect label="Phân loại lý do (tùy chọn)" value={reason} disabled={disabled} onChange={(event) => setReason(event.target.value as ModerationReason | "")}>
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
              onChange={(event) => setNote(event.target.value)}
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
        <button type="submit" className={primaryButtonClass} disabled={disabled || !status || Boolean(noteError)}>
          {moderation.pending ? "Đang kiểm duyệt…" : "Xác nhận"}
        </button>
      </div>
    </form>
  );
}
