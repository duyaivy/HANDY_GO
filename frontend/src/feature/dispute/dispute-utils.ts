import {
  formatCurrency,
  STATUS_COLORS,
  STATUS_LABELS,
} from "@/lib/order-utils";
import type {
  DisputeAction,
  DisputeCategory,
  DisputePreviousStatus,
  DisputeReconciliationItem,
  DisputeReconciliationStatus,
  DisputeResolutionState,
  DisputeSortBy,
  OrderPaymentState,
  OrderStatus,
} from "./types";

export { formatCurrency, STATUS_COLORS, STATUS_LABELS };

export const MIN_RESOLUTION_NOTE_LENGTH = 5;
export const MAX_RESOLUTION_NOTE_LENGTH = 2000;
export const REFUND_AMOUNT_VND_PATTERN = /^[1-9]\d{0,18}$/;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DISPUTE_PAYMENT_LABELS: Record<OrderPaymentState, string> = {
  unpaid: "Chưa thanh toán",
  pending: "Đang xử lý",
  paid: "Đã thanh toán",
  partially_refunded: "Hoàn tiền một phần",
  refunded: "Đã hoàn tiền",
  failed: "Thất bại",
};

export const DISPUTE_CATEGORY_LABELS: Record<DisputeCategory, string> = {
  service_quality: "Chất lượng dịch vụ",
  incomplete_work: "Làm chưa hoàn chỉnh",
  property_damage: "Hư hỏng tài sản",
  price_fraud: "Gian lận giá cả",
  attitude: "Thái độ phục vụ",
  other: "Khác",
};

export const DISPUTE_CATEGORY_COLORS: Record<DisputeCategory, string> = {
  service_quality: "bg-amber-50 text-amber-700",
  incomplete_work: "bg-orange-50 text-orange-700",
  property_damage: "bg-rose-50 text-rose-700",
  price_fraud: "bg-red-50 text-red-700",
  attitude: "bg-violet-50 text-violet-700",
  other: "bg-slate-100 text-slate-600",
};

export const DISPUTE_PREVIOUS_STATUS_OPTIONS: {
  value: DisputePreviousStatus;
  label: string;
}[] = [
  { value: "in_progress", label: "Đang thực hiện" },
  { value: "awaiting_customer_confirmation", label: "Chờ khách xác nhận" },
  { value: "completed", label: "Hoàn thành" },
];

export const DISPUTE_SORT_BY_OPTIONS: {
  value: DisputeSortBy;
  label: string;
}[] = [
  { value: "disputedAt", label: "Ngày khiếu nại" },
  { value: "agreedPrice", label: "Giá trị đơn hàng" },
  { value: "completedAt", label: "Ngày hoàn thành" },
  { value: "createdAt", label: "Ngày tạo đơn" },
];

export const DISPUTE_ACTION_LABELS: Record<DisputeAction, string> = {
  resume_previous_state: "Khôi phục trạng thái trước tranh chấp",
  cancel: "Hủy đơn hàng",
  complete: "Hoàn thành đơn hàng",
  dismiss: "Bác bỏ khiếu nại",
  rework: "Yêu cầu thợ làm lại",
  refund: "Hoàn tiền cho khách hàng",
};

export const DISPUTE_RESOLUTION_STATE_LABELS: Record<
  DisputeResolutionState,
  string
> = {
  refund_pending: "Chờ xác nhận hoàn tiền",
  needs_review: "Cần kiểm tra thêm",
  completed: "Đã hoàn tất xử lý",
};

export const DISPUTE_RESOLUTION_STATE_COLORS: Record<
  DisputeResolutionState,
  string
> = {
  refund_pending: "bg-amber-50 text-amber-700",
  needs_review: "bg-rose-50 text-rose-700",
  completed: "bg-emerald-50 text-emerald-700",
};

export const RECONCILIATION_STATUS_LABELS: Record<
  DisputeReconciliationStatus,
  string
> = {
  pending_reconciliation: "Chờ đối soát",
  quarantined: "Cách ly (không thể tự khôi phục)",
  replayed: "Đã chạy lại",
  reconciled_late: "Đã đối soát trễ",
};

export const RECONCILIATION_STATUS_COLORS: Record<
  DisputeReconciliationStatus,
  string
> = {
  pending_reconciliation: "bg-amber-50 text-amber-700",
  quarantined: "bg-red-50 text-red-700",
  replayed: "bg-blue-50 text-blue-700",
  reconciled_late: "bg-emerald-50 text-emerald-700",
};

export const RECONCILIATION_CLASSIFICATION_LABELS: Record<string, string> = {
  recoverable: "Có thể chạy lại",
  unrecoverable: "Không thể chạy lại",
};

export function isReconciliationReplayable(
  item: Pick<DisputeReconciliationItem, "eventId" | "status" | "classification">,
): boolean {
  return (
    Boolean(item.eventId) &&
    item.status === "pending_reconciliation" &&
    item.classification === "recoverable"
  );
}

export function getDisputeCategoryLabel(category?: string | null): string {
  if (!category) return "Chưa phân loại";
  return (
    DISPUTE_CATEGORY_LABELS[category as DisputeCategory] ?? category
  );
}

export function getDisputeCategoryColor(category?: string | null): string {
  if (!category) return "bg-slate-100 text-slate-600";
  return (
    DISPUTE_CATEGORY_COLORS[category as DisputeCategory] ??
    "bg-slate-100 text-slate-600"
  );
}

export function getOrderStatusLabel(status?: OrderStatus | string | null): string {
  if (!status) return "Chưa xác định";
  return STATUS_LABELS[status as OrderStatus] ?? status;
}

export function getOrderStatusColor(status?: OrderStatus | string | null): string {
  if (!status) return "bg-slate-100 text-slate-600";
  return STATUS_COLORS[status as OrderStatus] ?? "bg-slate-100 text-slate-600";
}

export function isCompletedOrderDispute(
  previousStatus?: OrderStatus | string | null,
): boolean {
  return previousStatus === "completed";
}

export function formatDisputeDateTime(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function getVisiblePages(
  page: number,
  totalPages: number,
): (number | "ellipsis-left" | "ellipsis-right")[] {
  const visiblePages: (number | "ellipsis-left" | "ellipsis-right")[] = [];
  const safeCurrentPage = Math.min(Math.max(1, page), totalPages);
  const windowSize = 5;

  const start = Math.max(
    1,
    Math.min(
      safeCurrentPage - Math.floor(windowSize / 2),
      totalPages - windowSize + 1,
    ),
  );
  const end = Math.min(totalPages, start + windowSize - 1);

  const pageNumbers = new Set<number>([1, totalPages]);
  for (let pageNumber = start; pageNumber <= end; pageNumber++) {
    pageNumbers.add(pageNumber);
  }

  const sortedPages = [...pageNumbers].sort((a, b) => a - b);

  for (let index = 0; index < sortedPages.length; index++) {
    const pageNumber = sortedPages[index];
    const previous = sortedPages[index - 1];

    if (previous !== undefined && pageNumber - previous === 2) {
      visiblePages.push(previous + 1);
    } else if (previous !== undefined && pageNumber - previous > 2) {
      visiblePages.push(previous === 1 ? "ellipsis-left" : "ellipsis-right");
    }

    visiblePages.push(pageNumber);
  }

  return visiblePages;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `dispute-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
