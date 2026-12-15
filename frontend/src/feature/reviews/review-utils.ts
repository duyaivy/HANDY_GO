
import { HttpError } from "@/shared/api/http";
import type { ModerateReviewInput, ModerationReason, ReviewCriterionRating, ReviewItem, ReviewStatus } from "./types";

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

const criterionLabels = {
  good: { label: "Tốt", color: "text-emerald-700" },
  neutral: { label: "Bình thường", color: "text-slate-600" },
  bad: { label: "Không tốt", color: "text-red-700" },
} satisfies Record<ReviewCriterionRating, { label: string; color: string }>;

export function describeReviewCriterion(value: string | null) {
  return value && Object.hasOwn(criterionLabels, value)
    ? criterionLabels[value as ReviewCriterionRating]
    : { label: "Chưa có đánh giá", color: "text-slate-500" };
}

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

export const SORT_OPTIONS = {
  newest: { label: "Mới nhất", trigger: "↓ Mới nhất" },
  oldest: { label: "Cũ nhất", trigger: "↑ Cũ nhất" },
  highest_rating: { label: "Sao cao nhất", trigger: "↓ Sao cao nhất" },
  lowest_rating: { label: "Sao thấp nhất", trigger: "↑ Sao thấp nhất" },
} as const;

export function shortUuid(value: string) {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}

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

export function reviewRevision(review: ReviewItem) {
  return JSON.stringify([
    review.serviceId, review.serviceName, review.customerUserId, review.workerUserId,
    review.updatedAt, review.status, review.rating, review.comment, review.isEdited, review.editedAt,
    review.attitudeRating, review.qualityRating, review.speedRating,
    review.moderatedByUserId, review.moderationNote,
    review.media.map(({ id, mediaType, mediaUrl, thumbnailUrl }) => [id, mediaType, mediaUrl, thumbnailUrl]),
  ]);
}

export function moderationFields(review: ReviewItem) {
  return {
    status: review.status,
    moderatorId: review.moderatedByUserId,
    note: review.moderationNote,
    updatedAt: review.updatedAt,
  };
}

export function expectedModerationNote({ reasonType, moderationNote }: ModerateReviewInput) {
  const note = moderationNote?.trim();
  if (!reasonType) return note || null;
  const prefix = `[${reasonType}]`;
  if (!note) return prefix;
  return note.startsWith(prefix) ? note : `${prefix} ${note}`;
}
