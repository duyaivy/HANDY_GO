
import { HttpError } from "@/shared/api/http";
import type { ModerationReason, ReviewStatus } from "./types";

export const STATUS_LABELS = {
  published: "Công khai",
  flagged: "Nghi vấn",
  hidden: "Đã ẩn",
  removed: "Đã gỡ bỏ",
} satisfies Record<ReviewStatus, string>;

export const SENTIMENT_LABELS = {
  positive: "Tích cực",
  neutral: "Trung tính",
  negative: "Tiêu cực",
};

export const MODERATION_REASONS = {
  false_positive: "Đánh giá tích cực sai sự thật",
  false_negative: "Đánh giá tiêu cực sai sự thật",
  spam_seeding: "Spam, seeding, buff sao",
  abusive_content: "Nội dung xúc phạm",
  irrelevant: "Nội dung không liên quan",
  verified_legitimate: "Đã xác minh hợp lệ",
  other: "Lý do khác",
} satisfies Record<ModerationReason, string>;

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatReviewDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateTime.format(date);
}

export function getReviewError(error: unknown, fallback: string): string {
  if (!(error instanceof HttpError)) return fallback;
  switch (error.status) {
    case 401: return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    case 403: return "Bạn không có quyền quản lý đánh giá.";
    case 404: return "Không tìm thấy đánh giá.";
    case 409:
    case 412: return "Đánh giá đã thay đổi. Hãy kiểm tra chi tiết mới nhất trước khi thử lại.";
    default:
      return Array.isArray(error.payload.message)
        ? error.payload.message.join(" · ")
        : error.payload.message || fallback;
  }
}

export function splitModerationNote(note: string | null) {
  const match = note?.match(/^\[([a-z_]+)\]/);
  const reason = match?.[1];
  if (match && reason && Object.hasOwn(MODERATION_REASONS, reason)) {
    return { reason: MODERATION_REASONS[reason as ModerationReason], note: note?.slice(match[0].length).trimStart() };
  }
  return { reason: null, note };
}
