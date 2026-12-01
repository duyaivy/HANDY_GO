"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileImage,
  X,
} from "lucide-react";

import {
  PAYMENT_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
} from "@/lib/order-utils";
import DisputeActionTab from "@/feature/dispute/components/dispute-action-tab";
import {
  createIdempotencyKey,
  isCompletedOrderDispute,
  MAX_RESOLUTION_NOTE_LENGTH,
  MIN_RESOLUTION_NOTE_LENGTH,
  REFUND_AMOUNT_VND_PATTERN,
} from "@/feature/dispute/dispute-utils";
import {
  useDisputeListQuery,
  useDisputeResolutionQuery,
} from "@/feature/dispute/hooks/use-disputes";
import type { DisputeResolutionSummary } from "@/feature/dispute/types";

import OrderOverviewTab from "./order-overview-tab";
import OrderHistoryTab from "./order-history-tab";
import OrderEvidenceTab from "./order-evidence-tab";

import type {
  AdminDisputeDecisionResponse,
  DisputeAction,
  Order,
  OrderDetail,
  OrderEvidence,
  OrderStatusHistoryItem,
  ResolveDisputePayload,
} from "../types";

type Tab = "overview" | "history" | "evidence" | "dispute";

interface OrderDetailModalProps {
  order: Order | null;
  detail: OrderDetail | null;
  history: OrderStatusHistoryItem[];
  evidences: OrderEvidence[];
  isLoading: boolean;
  error: string | null;
  isSubmitting: boolean;
  onRetry: () => void;
  hasNestedModalOpen?: boolean;
  onClose: () => void;
  onViewUser: (id: string, role: "customer" | "worker") => void;
  onCancelOrder: (orderId: string, reason: string) => Promise<void>;
  onResolveDispute: (
    orderId: string,
    payload: ResolveDisputePayload,
  ) => Promise<AdminDisputeDecisionResponse>;
}

const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Tổng quan" },
  { value: "history", label: "Lịch sử" },
  { value: "evidence", label: "Bằng chứng" },
  { value: "dispute", label: "Tranh chấp" },
];

const COMPLETED_ACTIONS = new Set<DisputeAction>([
  "dismiss",
  "rework",
  "refund",
]);

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]";

export default function OrderDetailModal({
  order,
  detail,
  history,
  evidences,
  isLoading,
  error,
  isSubmitting,
  onRetry,
  hasNestedModalOpen = false,
  onClose,
  onCancelOrder,
  onViewUser,
  onResolveDispute,
}: OrderDetailModalProps) {
  const initialCompleted = isCompletedOrderDispute(order?.previousStatus);

  const [tab, setTab] = useState<Tab>(
    order?.status === "disputed" ? "dispute" : "overview",
  );

  const [isCancelling, setIsCancelling] = useState(false);
  const [action, setAction] = useState<DisputeAction>(
    initialCompleted ? "dismiss" : "resume_previous_state",
  );
  const [refundAmountVnd, setRefundAmountVnd] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState("");
  const [actionError, setActionError] = useState("");
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [submittedResolution, setSubmittedResolution] =
    useState<DisputeResolutionSummary | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createIdempotencyKey(),
  );

  const orderDialogRef = useRef<HTMLDivElement>(null);
  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const previewDialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const evidenceCount = evidences.length;
  const currentStatus = detail?.status ?? order?.status ?? "created";
  const isDisputed = currentStatus === "disputed";

  // Khi đơn đang ở trạng thái tranh chấp, đồng bộ thêm trạng thái quyết định hiện tại từ queue dispute
  const disputeQueueItemQuery = useDisputeListQuery(
    { page: 1, limit: 1, search: order?.orderCode },
    Boolean(order && isDisputed && tab === "dispute"),
  );
  const matchedDisputeItem = disputeQueueItemQuery.data?.items.find(
    (item) => item.orderId === order?.id,
  );
  const activeResolutionBase =
    submittedResolution ?? matchedDisputeItem?.resolution ?? null;
  const resolutionQuery = useDisputeResolutionQuery(
    activeResolutionBase?.resolutionId,
  );
  const activeResolution: DisputeResolutionSummary | null = resolutionQuery.data
    ? { ...activeResolutionBase, ...resolutionQuery.data }
    : activeResolutionBase;

  const orderId = order?.id;

  useEffect(() => {
    if (!orderId) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [orderId]);

  // Lưu vị trí focus trước khi mở, khôi phục khi đóng modal đơn hàng.
  useEffect(() => {
    if (!orderId) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusFrame = window.requestAnimationFrame(() => {
      orderDialogRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      const previousFocus = previousFocusRef.current;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [orderId]);

  // Giữ Tab / Shift+Tab trong hộp thoại đang ở trên cùng.
  useEffect(() => {
    if (!orderId || hasNestedModalOpen) return;

    const activeDialog =
      previewIndex !== null
        ? previewDialogRef.current
        : confirming
          ? confirmDialogRef.current
          : orderDialogRef.current;

    if (!activeDialog) return;

    const frame = window.requestAnimationFrame(() => activeDialog.focus());
    const handleFocusKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        activeDialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (element) =>
          element.getClientRects().length > 0 &&
          element.getAttribute("aria-hidden") !== "true",
      );

      if (!focusable.length) {
        event.preventDefault();
        activeDialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (!activeDialog.contains(current)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (
        event.shiftKey &&
        (current === first || current === activeDialog)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // focusin ngăn focus bị đưa ra ngoài bằng chuột hoặc code khi modal mở.
    const handleFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Node &&
        !activeDialog.contains(event.target)
      ) {
        activeDialog.focus();
      }
    };

    document.addEventListener("keydown", handleFocusKey, true);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleFocusKey, true);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [orderId, hasNestedModalOpen, confirming, previewIndex]);

  useEffect(() => {
    if (!order) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || hasNestedModalOpen) return;

      if (previewIndex !== null) {
        setPreviewIndex(null);
        return;
      }

      if (confirming) {
        if (!isSubmitting) setConfirming(false);
        return;
      }

      if (!isSubmitting) onClose();
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [
    order,
    onClose,
    previewIndex,
    confirming,
    isSubmitting,
    hasNestedModalOpen,
  ]);

  if (!order) return null;

  const paymentState = detail?.paymentState ?? order.paymentState;
  const disputeReason =
    detail?.disputeReason ??
    matchedDisputeItem?.disputeReason ??
    order.disputeReason;
  const disputeCategory =
    detail?.disputeCategory ??
    matchedDisputeItem?.disputeCategory ??
    order.disputeCategory;
  const disputedAt =
    detail?.disputedAt ?? matchedDisputeItem?.disputedAt ?? order.disputedAt;
  const completedAt =
    detail?.completedAt ??
    matchedDisputeItem?.completedAt ??
    order.completedAt;
  const previousStatus =
    detail?.disputePreviousStatus ??
    matchedDisputeItem?.disputePreviousStatus ??
    order.previousStatus;
  // Identify the initiator of the current dispute from the order history.
  // History timestamps can be slightly later than disputedAt.
  const openedAtMs = Date.parse(disputedAt ?? "");
  const disputeHistory = detail?.id === order.id
    ? [...history]
      .filter((item) => item.toStatus === "disputed")
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
    : undefined;
  const historyTimeMs = Date.parse(disputeHistory?.createdAt ?? "");
  const isCurrentDisputeHistory =
    Boolean(disputeHistory) &&
    Number.isFinite(historyTimeMs) &&
    (!Number.isFinite(openedAtMs) || historyTimeMs >= openedAtMs) &&
    (!previousStatus || disputeHistory?.fromStatus === previousStatus);

  const disputedByUserId = isCurrentDisputeHistory
    ? disputeHistory?.changedByUserId
    : undefined;
  const customerUserId = detail?.customerUserId ?? order.customer;
  const workerUserId = detail?.workerUserId ?? order.worker;
  const disputedByRole = !disputedByUserId
    ? null
    : disputedByUserId === customerUserId
      ? "customer"
      : disputedByUserId === workerUserId
        ? "worker"
        : null;
  const disputeParties = [
    {
      role: "customer" as const,
      id: customerUserId,
      label: "Khách hàng",
      name: order.customerName?.trim(),
    },
    {
      role: "worker" as const,
      id: workerUserId,
      label: "Thợ thực hiện",
      name: order.workerName?.trim(),
    },
  ];
  const orderedDisputeParties = disputedByRole === "worker"
    ? [disputeParties[1], disputeParties[0]]
    : disputeParties;

  const isWarrantyCycle = Boolean(
    detail?.firstCompletedAt ?? order.firstCompletedAt,
  );
  const resolutionNote =
    detail?.disputeResolutionNote ??
    activeResolution?.resolutionNote ??
    order.resolutionNote;
  const agreedPrice = Number(detail?.agreedPrice ?? order.price);

  const isCompletedDispute = isCompletedOrderDispute(previousStatus);
  const effectiveAction: DisputeAction = isCompletedDispute
    ? COMPLETED_ACTIONS.has(action)
      ? action
      : "dismiss"
    : COMPLETED_ACTIONS.has(action)
      ? "resume_previous_state"
      : action;

  const canCancel =
    currentStatus === "created" || currentStatus === "confirmed";
  const canResolveDispute =
    isDisputed && activeResolution?.state !== "refund_pending";

  const trimmedRefund = refundAmountVnd.trim();
  const parsedRefundAmount = Number(trimmedRefund);
  const refundAmountError =
    !isCancelling &&
      effectiveAction === "refund" &&
      trimmedRefund.length > 0
      ? !REFUND_AMOUNT_VND_PATTERN.test(trimmedRefund)
        ? "Số tiền hoàn phải là số nguyên dương (không bắt đầu bằng 0)."
        : Number.isFinite(agreedPrice) &&
          agreedPrice > 0 &&
          parsedRefundAmount > agreedPrice
          ? "Số tiền hoàn không được vượt quá giá trị đơn hàng."
          : null
      : null;

  const isRefundValid =
    isCancelling ||
    effectiveAction !== "refund" ||
    (trimmedRefund.length > 0 &&
      REFUND_AMOUNT_VND_PATTERN.test(trimmedRefund) &&
      (!Number.isFinite(agreedPrice) ||
        agreedPrice <= 0 ||
        parsedRefundAmount <= agreedPrice));

  const trimmedNoteLength = note.trim().length;
  const isNoteValid =
    trimmedNoteLength >= MIN_RESOLUTION_NOTE_LENGTH &&
    trimmedNoteLength <= MAX_RESOLUTION_NOTE_LENGTH;

  const canSubmit =
    isNoteValid &&
    !isSubmitting &&
    (isCancelling ||
      (canResolveDispute &&
        isRefundValid &&
        !(effectiveAction === "cancel" && isWarrantyCycle) &&
        (isCompletedDispute ||
          effectiveAction !== "resume_previous_state" ||
          Boolean(previousStatus))));

  const showFooter =
    isCancelling || canCancel || (tab === "dispute" && canResolveDispute);

  const resetAction = () => {
    setIsCancelling(false);
    setConfirming(false);
    setNote("");
    setRefundAmountVnd("");
    setAction(isCompletedDispute ? "dismiss" : "resume_previous_state");
    setActionError("");
  };

  const closeModal = () => {
    if (isSubmitting) return;

    resetAction();
    setSuccess("");
    setPreviewIndex(null);
    onClose();
  };

  const handleTabChange = (value: Tab) => {
    setTab(value);
    resetAction();
  };

  const handleConfirm = async () => {
    if (!canSubmit || !confirming) return;

    setActionError("");

    try {
      if (isCancelling) {
        await onCancelOrder(order.id, note.trim());
        setSuccess("Đơn hàng đã được hủy.");
      } else {
        const payload: ResolveDisputePayload = {
          action: effectiveAction,
          resolutionNote: note.trim(),
          ...(effectiveAction === "refund"
            ? { refundAmountVnd: trimmedRefund }
            : {}),
          ...(isCompletedDispute ? { idempotencyKey } : {}),
        };

        const response = await onResolveDispute(order.id, payload);

        if (response.resolutionId || response.state) {
          setSubmittedResolution({
            resolutionId: response.resolutionId ?? "",
            orderId: response.id,
            action: effectiveAction,
            state: response.state,
            resolutionNote: payload.resolutionNote,
            refundAmountVnd:
              response.refundAmountVnd ?? payload.refundAmountVnd,
          });
        }

        if (response.state === "refund_pending") {
          setSuccess(
            "Đã ghi nhận quyết định hoàn tiền. Đang chờ dịch vụ Thanh toán xác nhận.",
          );
        } else {
          setSuccess("Tranh chấp đã được giải quyết.");
        }

        setIdempotencyKey(createIdempotencyKey());
      }

      setConfirming(false);
      setIsCancelling(false);
      setNote("");
      setRefundAmountVnd("");
    } catch (submitError) {
      setConfirming(false);
      setActionError(
        submitError instanceof Error
          ? submitError.message
          : "Không thể cập nhật đơn hàng. Vui lòng thử lại.",
      );
    }
  };

  // Chữ 16px trên mobile để iOS Safari không tự zoom trang khi focus vào ô nhập.
  const inputClass =
    "w-full min-w-0 rounded-xl border border-slate-200 bg-white " +
    "px-3.5 py-3 text-[16px] text-slate-900 sm:text-[13px] " +
    "placeholder:text-slate-400 outline-none " +
    "transition-[border-color,box-shadow] duration-150 " +
    "focus:border-[#FF5E14] focus:ring-4 focus:ring-orange-50";

  const actionForm = (
    <>
      <label
        htmlFor="order-action-note"
        className="mt-5 block text-[13px] font-medium text-slate-900"
      >
        {isCancelling ? "Lý do hủy đơn hàng" : "Lý do đưa ra quyết định"}{" "}
        <span className="text-rose-500">*</span>
      </label>

      {!isCancelling && (
        <p className="mt-1 text-[12px] leading-5 text-slate-500">
          Giải thích ngắn gọn căn cứ đưa ra quyết định sau khi xem xét tranh
          chấp và bằng chứng.
        </p>
      )}

      <textarea
        id="order-action-note"
        value={note}
        maxLength={MAX_RESOLUTION_NOTE_LENGTH}
        onChange={(event) => {
          setNote(event.target.value);
          setActionError("");
        }}
        rows={3}
        placeholder={
          isCancelling
            ? "Nhập lý do hủy đơn hàng..."
            : "Nhập lý do lựa chọn phương án giải quyết tranh chấp này..."
        }
        className={`${inputClass} mt-2 resize-y`}
      />

      {trimmedNoteLength > 0 &&
        trimmedNoteLength < MIN_RESOLUTION_NOTE_LENGTH && (
          <p className="mt-1.5 text-xs text-rose-600">
            Nội dung cần có ít nhất {MIN_RESOLUTION_NOTE_LENGTH} ký tự.
          </p>
        )}

      {actionError && (
        <p role="alert" className="mt-2 break-words text-[13px] text-rose-600">
          {actionError}
        </p>
      )}
    </>
  );

  // Render qua portal ra <body> để không bị ảnh hưởng bởi transform / overflow /
  // z-index của layout cha (nguyên nhân hay gặp khiến modal fixed bị tràn hoặc lệch).
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-950/40 p-0 font-['Inter',sans-serif] text-slate-900 antialiased backdrop-blur-[3px] sm:p-4 lg:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeModal();
        }
      }}
    >
      {/* MAIN MODAL */}
      <div
        ref={orderDialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-detail-title"
        className="
          flex h-full min-h-0 w-full min-w-0 max-w-full flex-col
          overflow-hidden bg-white
          shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28)]
          sm:h-auto sm:max-h-full sm:max-w-[720px]
          sm:rounded-2xl
        "
      >
        {/* HEADER */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] sm:gap-4 sm:border-b-0 sm:px-7 sm:pb-4 sm:pt-6">
          <div className="min-w-0 flex-1">
            <h2
              id="order-detail-title"
              className="break-all font-mono text-[16px] font-semibold tracking-tight text-slate-900 sm:text-[19px]"
            >
              {order.orderCode}
            </h2>

            <p className="mt-1 line-clamp-2 break-words text-[12px] text-slate-500 sm:text-[13px]">
              {order.service}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:text-[12px] ${STATUS_COLORS[currentStatus]
                  }`}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70"
                />

                {STATUS_LABELS[currentStatus]}
              </span>

              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:text-[12px]">
                {PAYMENT_LABELS[paymentState]}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            disabled={isSubmitting}
            aria-label="Đóng"
            className={`-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-9 ${FOCUS_RING}`}
          >
            <X size={20} />
          </button>
        </div>

        {/* TABS */}
        {!isCancelling && (
          <div
            role="tablist"
            aria-label="Thông tin đơn hàng"
            className="
              flex w-full shrink-0 gap-0 overflow-x-auto
              overscroll-x-contain border-b border-slate-100
              px-1 [scrollbar-width:none]
              [&::-webkit-scrollbar]:hidden
              sm:gap-1 sm:px-5
            "
          >
            {TABS.map((item) => {
              const active = tab === item.value;

              return (
                <button
                  key={item.value}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => handleTabChange(item.value)}
                  className={`relative flex-1 shrink-0 cursor-pointer whitespace-nowrap px-2.5 py-3 text-[12px] font-medium transition-colors sm:flex-none sm:px-3 sm:text-[13px] ${FOCUS_RING} ${active
                      ? "text-slate-900"
                      : "text-slate-500 hover:text-slate-900"
                    }`}
                >
                  <span className="inline-flex items-center justify-center gap-1.5">
                    {item.label}

                    {item.value === "evidence" && evidenceCount > 0 && (
                      <span className="rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">
                        {evidenceCount}
                      </span>
                    )}

                    {item.value === "dispute" && isDisputed && (
                      <span
                        aria-label="Đang tranh chấp"
                        className="h-1.5 w-1.5 rounded-full bg-[#FF5E14]"
                      />
                    )}
                  </span>

                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-2.5 -bottom-px h-0.5 rounded-full transition-opacity sm:inset-x-3 ${active ? "bg-[#FF5E14] opacity-100" : "opacity-0"
                      }`}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* BODY - CHỈ MỘT VÙNG CUỘN */}
        <div
          className="
            min-h-0 min-w-0 flex-1
            overflow-x-hidden overflow-y-auto
            overscroll-contain
            [scrollbar-width:thin]
            [scrollbar-color:#CBD5E1_transparent]
          "
        >
          <div
            className={`min-w-0 px-4 pt-5 sm:px-7 sm:pt-6 ${showFooter
                ? "pb-5 sm:pb-6"
                : "pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6"
              }`}
          >
            {isLoading && (
              <p
                role="status"
                className="mb-5 flex items-center gap-2 text-[12px] text-slate-500 sm:text-[13px]"
              >
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-slate-400" />
                Đang tải chi tiết, lịch sử và bằng chứng...
              </p>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/70 px-3.5 py-3 text-[13px] text-rose-700 sm:px-4"
              >
                <span className="min-w-0 flex-1 break-words">{error}</span>

                <button
                  type="button"
                  onClick={onRetry}
                  className={`shrink-0 cursor-pointer rounded-md font-semibold underline underline-offset-2 ${FOCUS_RING}`}
                >
                  Thử lại
                </button>
              </div>
            )}

            {!isCancelling ? (
              <div role="tabpanel" className="min-w-0">
                {tab === "overview" && (
                  <OrderOverviewTab
                    order={order}
                    detail={detail}
                    onViewUser={onViewUser}
                    paymentState={paymentState}
                  />
                )}

                {tab === "history" && (
                  <OrderHistoryTab
                    history={history}
                    customerUserId={detail?.customerUserId ?? order.customer}
                    workerUserId={detail?.workerUserId ?? order.worker}
                    onViewUser={onViewUser}
                  />
                )}

                {tab === "evidence" && (
                  <OrderEvidenceTab
                    evidences={evidences}
                    onPreview={setPreviewIndex}
                  />
                )}

                {tab === "dispute" && (
                  <>
                    {(isDisputed || disputedAt) && (
                      <section className="mb-5 min-w-0 space-y-2.5" aria-label="Các bên khiếu nại">
                        <h3 className="text-[13px] font-semibold text-slate-900">
                          Các bên khiếu nại
                        </h3>
                        {!disputedByRole && (
                          <p role="status" className="text-[12px] text-slate-500">
                            {isLoading
                              ? "Đang xác định người gửi khiếu nại..."
                              : "Chưa xác định được người gửi khiếu nại từ lịch sử đơn hàng."}
                          </p>
                        )}
                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                          {orderedDisputeParties.map((party) => {
                            const isInitiator = party.role === disputedByRole;
                            return (
                              <div
                                key={party.role}
                                className={`min-w-0 rounded-xl border p-3 ${isInitiator
                                    ? "border-orange-200 bg-orange-50/40"
                                    : "border-slate-200 bg-white"
                                  }`}
                              >
                                <p className="text-[12px] font-medium text-slate-500">
                                  {disputedByRole
                                    ? isInitiator
                                      ? "Người gửi khiếu nại"
                                      : "Bên còn lại"
                                    : party.label}
                                </p>
                                <button
                                  type="button"
                                  disabled={!party.id}
                                  onClick={() => onViewUser(party.id, party.role)}
                                  title={party.name || party.id}
                                  className={`mt-1 block max-w-full truncate text-left text-[13px] font-semibold text-slate-900 hover:text-[#FF5E14] hover:underline disabled:cursor-default ${FOCUS_RING}`}
                                >
                                  {party.name || (party.id ? "Xem hồ sơ" : "Chưa cập nhật")}
                                </button>
                                <p className={`mt-1 text-[12px] ${isInitiator ? "font-medium text-orange-700" : "text-slate-500"}`}>
                                  {party.label}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                    <DisputeActionTab
                      disputeReason={disputeReason}
                      disputeCategory={disputeCategory}
                      disputedAt={disputedAt}
                      completedAt={completedAt}
                      previousStatus={previousStatus}
                      isWarrantyCycle={isWarrantyCycle}
                      agreedPrice={agreedPrice}
                      resolutionNote={resolutionNote}
                      resolution={activeResolution}
                      isResolutionRefreshing={resolutionQuery.isFetching}
                      onRefreshResolution={() => {
                        void resolutionQuery.refetch();
                      }}
                      isDisputed={isDisputed}
                      canResolve={canResolveDispute}
                      action={effectiveAction}
                      refundAmountVnd={refundAmountVnd}
                      refundAmountError={refundAmountError}
                      onRefundAmountChange={(value) => {
                        setRefundAmountVnd(value);
                        setActionError("");
                      }}
                      onActionChange={setAction}
                      onResetConfirmation={() => {
                        setConfirming(false);
                        setActionError("");
                      }}
                      actionForm={actionForm}
                    />
                  </>
                )}
              </div>
            ) : (
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={resetAction}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md text-[13px] font-medium text-slate-500 transition-colors hover:text-slate-900 ${FOCUS_RING}`}
                >
                  <ChevronLeft size={15} />
                  Quay lại chi tiết
                </button>

                <div className="mt-5 rounded-xl border border-rose-100 bg-rose-50/60 p-3.5 sm:p-4">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-rose-900">
                    <Ban size={16} className="shrink-0" />
                    Hủy đơn hàng
                  </div>

                  <p className="mt-1.5 text-[13px] leading-6 text-rose-800/90">
                    Đơn hàng sẽ chuyển sang trạng thái Đã hủy sau khi xác nhận.
                  </p>
                </div>

                {actionForm}
              </div>
            )}

            {success && (
              <div
                role="status"
                className="mt-6 flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3.5 py-3 text-[13px] text-emerald-800 sm:px-4"
              >
                <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
                <span className="min-w-0 break-words">{success}</span>
              </div>
            )}
          </div>
        </div>

        {/* FOOTER */}
        {showFooter && (
          <div
            className="
              flex shrink-0 items-center justify-end
              border-t border-slate-100 bg-slate-50/50
              px-4 py-3
              pb-[max(0.75rem,env(safe-area-inset-bottom))]
              sm:px-7 sm:py-3
            "
          >
            {isCancelling ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={!canSubmit}
                className={`inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-rose-600 px-5 text-[13px] font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 sm:h-10 sm:w-auto ${FOCUS_RING}`}
              >
                Xác nhận hủy đơn
              </button>
            ) : canCancel ? (
              <button
                type="button"
                onClick={() => {
                  setIsCancelling(true);
                  setConfirming(false);
                  setNote("");
                  setSuccess("");
                  setActionError("");
                }}
                className={`inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-5 text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-50 sm:h-10 sm:w-auto ${FOCUS_RING}`}
              >
                <Ban size={15} />
                Hủy đơn hàng
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={!canSubmit}
                className={`inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-[#FF5E14] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#E65310] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 sm:h-10 sm:w-auto ${FOCUS_RING}`}
              >
                Xác nhận giải quyết
              </button>
            )}
          </div>
        )}
      </div>

      {/* HỘP THOẠI XÁC NHẬN */}
      {confirming && (
        <div
          role="presentation"
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSubmitting) {
              setConfirming(false);
            }
          }}
        >
          <div
            ref={confirmDialogRef}
            tabIndex={-1}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="order-confirm-title"
            aria-describedby="order-confirm-description"
            className="max-h-full w-full max-w-[420px] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <AlertTriangle size={20} />
              </div>

              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={isSubmitting}
                aria-label="Đóng xác nhận"
                className={`-mr-2 -mt-2 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 ${FOCUS_RING}`}
              >
                <X size={19} />
              </button>
            </div>

            <h3
              id="order-confirm-title"
              className="mt-4 text-[16px] font-semibold text-slate-900"
            >
              {isCancelling
                ? "Xác nhận hủy đơn hàng"
                : "Xác nhận giải quyết tranh chấp"}
            </h3>

            <p
              id="order-confirm-description"
              className="mt-2 text-[13px] leading-6 text-slate-500"
            >
              {isCancelling
                ? "Bạn có chắc chắn muốn hủy đơn hàng này không? Hành động sẽ cập nhật trạng thái đơn hàng."
                : effectiveAction === "refund"
                  ? "Bạn có chắc chắn muốn gửi quyết định hoàn tiền này? Hệ thống sẽ ghi nhận quyết định và chờ dịch vụ Thanh toán xác nhận."
                  : "Bạn có chắc chắn muốn giải quyết tranh chấp này không? Hành động sẽ cập nhật trạng thái đơn hàng."}
            </p>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={!canSubmit}
                className={`inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#FF5E14] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#E65310] disabled:cursor-not-allowed disabled:opacity-60 sm:h-10 sm:w-auto ${FOCUS_RING}`}
              >
                {isSubmitting ? "Đang xử lý..." : "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX */}
      {previewIndex !== null && (
        <div
          ref={previewDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={`Xem bằng chứng ${previewIndex + 1}`}
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-hidden bg-slate-950/90 p-3 backdrop-blur-sm sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setPreviewIndex(null);
            }
          }}
        >
          <div className="relative flex max-h-full w-full max-w-4xl flex-col items-center gap-3 sm:gap-4">
            <div className="flex w-full items-center justify-between gap-3 text-[12px] font-medium text-white/90 sm:text-[13px]">
              <span className="tabular-nums">
                Bằng chứng {previewIndex + 1} / {evidenceCount}
              </span>

              <button
                type="button"
                onClick={() => setPreviewIndex(null)}
                aria-label="Đóng xem ảnh"
                className="cursor-pointer rounded-full p-2 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex min-h-0 w-full items-center justify-center overflow-hidden rounded-xl">
              {evidences[previewIndex]?.mediaType === "video" ? (
                <video
                  src={evidences[previewIndex].mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[70dvh] max-w-full rounded-xl"
                />
              ) : evidences[previewIndex]?.mediaUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={evidences[previewIndex].mediaUrl}
                  alt={`Bằng chứng ${previewIndex + 1}`}
                  className="max-h-[70dvh] max-w-full rounded-xl object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 p-6 text-center text-slate-200 sm:p-8">
                  <FileImage size={40} strokeWidth={1.5} />

                  <p className="text-sm font-medium">
                    Không có bằng chứng để xem trước
                  </p>

                  <p className="text-xs text-slate-400">
                    Thông tin bằng chứng hiện không có URL hợp lệ.
                  </p>
                </div>
              )}
            </div>

            {evidenceCount > 1 && (
              <div className="flex items-center gap-4 text-white">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewIndex(
                      (previewIndex - 1 + evidenceCount) % evidenceCount,
                    )
                  }
                  aria-label="Bằng chứng trước"
                  className="cursor-pointer rounded-full border border-white/25 p-2.5 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <ChevronLeft size={18} />
                </button>

                <span className="text-xs tabular-nums text-white/80">
                  {previewIndex + 1} / {evidenceCount}
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setPreviewIndex((previewIndex + 1) % evidenceCount)
                  }
                  aria-label="Bằng chứng tiếp theo"
                  className="cursor-pointer rounded-full border border-white/25 p-2.5 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
