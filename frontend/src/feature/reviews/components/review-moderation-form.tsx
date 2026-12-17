import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { useReviewModeration } from "../hooks/use-reviews";
import { getReviewError, MODERATION_REASONS, reviewRevision } from "../review-utils";
import type { ModerationReason, ReviewItem, ReviewModerationDraft, ReviewStatus } from "../types";
import { primaryButtonClass, ReviewSelect } from "./review-ui";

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
  const { verification, checking, reloading } = moderation;
  const draftSource = verification && verification.result !== "verified" ? verification : null;
  const unverified = !moderation.pending ? draftSource : null;
  const draft = draftSource?.draft ?? localDraft;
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
  const disabled = unavailable || moderation.pending || reloading || Boolean(unverified);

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

  async function handleRetry() {
    const request = moderation.retry();
    if (!request) return;

    try {
      const result = await request;
      if (result === "saved") {
        setDraft(emptyDraft);
        setBaseline(null);
      }
    } catch {
      // Retry error is surfaced via moderation.error.
    }
  }

  function handleAcknowledgeDifferent() {
    moderation.acknowledgeDifferent();
    setDraft(emptyDraft);
    setBaseline(null);
  }

  async function handleRefreshExpired() {
    const request = moderation.refreshExpired();
    if (!request) return;

    try {
      await request;
      setDraft(emptyDraft);
      setBaseline(null);
    } catch {
      // Refresh error is surfaced via toast in useReviewModeration.
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <h3 className="text-[14px] font-semibold text-slate-900">Kiểm duyệt đánh giá</h3>
      {unverified ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <p role="status" className="font-semibold">Chưa xác minh được kết quả kiểm duyệt.</p>
          {unverified.result === "waiting" && <p>Đang đối chiếu kết quả yêu cầu trước với máy chủ.</p>}
          {unverified.result === "failed" && <p>Không thể kiểm tra kết quả. Hãy thử lại khi kết nối ổn định.</p>}
          {unverified.result === "unchanged" && <p>Yêu cầu trước vẫn có thể đang xử lý. Hãy kiểm tra lại sau.</p>}
          {unverified.result === "different" && <p>Dữ liệu hiện tại chưa khớp với yêu cầu đã gửi.</p>}
          {unverified.result === "expired" && (
            <p>Thời hạn gửi lại an toàn đã hết. Hãy tải lại trạng thái mới nhất để xác nhận trước khi tạo thao tác mới.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={checking || reloading || moderation.pending}
              onClick={moderation.verify}
              className="cursor-pointer font-semibold underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checking ? "Đang kiểm tra kết quả…" : "Kiểm tra lại kết quả"}
            </button>
            {(unverified.result === "unchanged" || unverified.result === "failed") && (
              <button
                type="button"
                disabled={checking || reloading || moderation.pending}
                onClick={() => void handleRetry()}
                className="cursor-pointer font-semibold text-[#FF5E14] underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                {moderation.pending ? "Đang gửi lại…" : "Thử gửi lại yêu cầu này"}
              </button>
            )}
            {unverified.result === "different" && (
              <button
                type="button"
                disabled={checking || reloading || moderation.pending}
                onClick={handleAcknowledgeDifferent}
                className="cursor-pointer font-semibold underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                Tôi đã kiểm tra đánh giá mới
              </button>
            )}
            {unverified.result === "expired" && (
              <button
                type="button"
                disabled={checking || reloading || moderation.pending}
                onClick={() => void handleRefreshExpired()}
                className="cursor-pointer font-semibold text-[#FF5E14] underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                {reloading ? "Đang tải lại…" : "Tải lại trạng thái mới nhất"}
              </button>
            )}
          </div>
        </div>
      ) : changed ? (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <p role="status">Đánh giá đã thay đổi trong lúc bạn nhập. Hãy xem lại chi tiết trước khi xác nhận.</p>
          <button type="button" disabled={disabled} onClick={() => setBaseline(revision)} className="cursor-pointer font-semibold underline disabled:opacity-50">
            Tôi đã kiểm tra đánh giá mới
          </button>
        </div>
      ) : verification?.result === "verified" && (
        <p role="status" className="text-[13px] text-emerald-700">Trạng thái yêu cầu đã được ghi nhận.</p>
      )}
      {unavailable && !unverified && <p role="status" className="text-[13px] text-slate-500">Cần tải chi tiết mới nhất để kiểm duyệt.</p>}
      <fieldset disabled={disabled} className="space-y-2">
        <legend className="text-[12px] font-medium text-slate-600">Trạng thái mới</legend>
        <div role="radiogroup" aria-label="Trạng thái mới" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(Object.keys(statusOptions) as ReviewStatus[]).map((value) => {
            const selected = status === value;
            return (
              <label
                key={value}
                className={`flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2 text-[13px] transition-colors ${
                  disabled
                    ? "cursor-not-allowed border-slate-200 text-slate-400 opacity-60"
                    : selected
                      ? "cursor-pointer border-[#FF5E14] bg-orange-50/40 font-medium text-slate-900"
                      : "cursor-pointer border-slate-200 text-slate-700 hover:border-slate-300"
                }`}
              >
                <input
                  type="radio"
                  name="review-status"
                  value={value}
                  checked={selected}
                  onChange={() => {
                    moderation.resetError();
                    setBaseline((previous) => previous ?? revision);
                    setDraft((previous) => ({ ...previous, status: value }));
                  }}
                  className="size-4 shrink-0 cursor-pointer accent-[#FF5E14] disabled:cursor-not-allowed"
                />
                <span>
                  {statusOptions[value]}
                  {value === review?.status ? " (hiện tại)" : ""}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {status && (
        <>
          <ReviewSelect
            label="Phân loại lý do (tùy chọn)"
            value={reasonType}
            disabled={disabled}
            onChange={(event) => {
              const selected = event.target.value as ModerationReason | "";
              setDraft((previous) => ({ ...previous, reasonType: selected }));
            }}
          >
            <option value="">Chọn lý do</option>
            {Object.entries(MODERATION_REASONS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </ReviewSelect>
          <div>
            <label htmlFor="review-moderation-note" className="mb-1 block text-[12px] font-medium text-slate-600">
              Ghi chú kiểm duyệt
            </label>
            <Textarea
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
              className="min-h-20 resize-y rounded-xl border-slate-200 bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-slate-400 focus-visible:border-[#FF5E14] focus-visible:ring-1 focus-visible:ring-[#FF5E14] md:text-[13px]"
            />
            <div className="mt-1 flex justify-between gap-2 text-[12px]">
              {noteError && <p id="review-note-error" className="text-red-600">{noteError}</p>}
              <p id="review-note-count" className="ml-auto shrink-0 text-slate-500">
                {note.length.toLocaleString("vi-VN")} / 1.000
              </p>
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
          {moderation.pending ? "Đang kiểm duyệt…" : "Lưu kiểm duyệt"}
        </button>
      </div>
    </form>
  );
}
