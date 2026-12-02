"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileImage,
  X,
} from "lucide-react";

import { HttpError } from "@/shared/api/http";

import {
  createIdempotencyKey,
  DISPUTE_PAYMENT_LABELS,
  DISPUTE_RESOLUTION_STATE_COLORS,
  DISPUTE_RESOLUTION_STATE_LABELS,
  getDisputeCategoryLabel,
  getOrderStatusColor,
  getOrderStatusLabel,
  isCompletedOrderDispute,
  MAX_RESOLUTION_NOTE_LENGTH,
  MIN_RESOLUTION_NOTE_LENGTH,
  REFUND_AMOUNT_VND_PATTERN,
} from "../dispute-utils";
import { useDisputeResolutionQuery } from "../hooks/use-disputes";
import type {
  AdminDisputeDecisionResponse,
  AdminDisputeItem,
  DisputeAction,
  DisputeOrderDetail,
  DisputeResolutionState,
  DisputeResolutionSummary,
  OrderPaymentState,
  ResolveDisputePayload,
} from "../types";

import DisputeActionTab from "./dispute-action-tab";
import DisputeEvidenceTab, {
  type UnifiedDisputeEvidence,
} from "./dispute-evidence-tab";
import DisputeHistoryTab from "./dispute-history-tab";
import DisputeOverviewTab from "./dispute-overview-tab";

type Tab = "dispute" | "overview" | "history" | "evidence";

// Giữ yêu cầu chưa rõ kết quả khi đóng/mở lại modal trong cùng phiên SPA.
type PendingDecision = {
  disputedAtMs: number | null;
  baseResolutionId: string | null;
  fingerprint: string;
  payload: ResolveDisputePayload;
};

type SubmittedResolutionFallback = DisputeResolutionSummary & {
  disputedAtMs: number | null;
  replacesResolutionId: string | null;
};
const pendingDecisions = new Map<string, PendingDecision>();

function toDisputedAtMs(disputedAt?: string | null): number | null {
  const parsed = Date.parse(disputedAt ?? "");
  return Number.isFinite(parsed) ? parsed : null;
}

function getPendingDecision(
  orderId: string,
  disputedAt?: string | null,
): PendingDecision | null {
  const saved = pendingDecisions.get(orderId);
  if (!saved) return null;

  const currentMs = toDisputedAtMs(disputedAt);
  if (
    saved.disputedAtMs !== null &&
    currentMs !== null &&
    saved.disputedAtMs !== currentMs
  ) {
    pendingDecisions.delete(orderId);
    return null;
  }

  return saved;
}

function isDeterministicRejection(error: unknown): boolean {
  return (
    error instanceof HttpError &&
    (error.status === 400 || error.status === 404 || error.status === 422)
  );
}

export function clearPendingDisputeDecisions() {
  pendingDecisions.clear();
}

interface DisputeDetailModalProps {
  dispute: AdminDisputeItem | null;
  detail: DisputeOrderDetail | null;
  isLoading: boolean;
  error: string | null;
  isSubmitting: boolean;
  isCurrentDisputeReady: boolean;
  onRetry: () => void;
  hasNestedModalOpen?: boolean;
  onClose: () => void;
  onViewUser: (id: string, role: "customer" | "worker") => void;
  onResolveDispute: (
    orderId: string,
    payload: ResolveDisputePayload,
  ) => Promise<AdminDisputeDecisionResponse>;
}

const TABS: { value: Tab; label: string }[] = [
  { value: "dispute", label: "Xử lý khiếu nại" },
  { value: "overview", label: "Tổng quan" },
  { value: "history", label: "Lịch sử" },
  { value: "evidence", label: "Bằng chứng" },
];

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]";

export default function DisputeDetailModal({
  dispute,
  detail,
  isLoading,
  error,
  isSubmitting,
  isCurrentDisputeReady,
  onRetry,
  hasNestedModalOpen = false,
  onClose,
  onViewUser,
  onResolveDispute,
}: DisputeDetailModalProps) {
  const initialCompleted = isCompletedOrderDispute(
    dispute?.disputePreviousStatus,
  );

  const [pendingDecisionState, setPendingDecision] =
    useState<PendingDecision | null>(() =>
      dispute ? getPendingDecision(dispute.orderId, dispute.disputedAt) : null,
    );
  const inFlightRef = useRef(false);
  const [tab, setTab] = useState<Tab>("dispute");
  const [action, setAction] = useState<DisputeAction>(
    pendingDecisionState?.payload.action ??
      (initialCompleted ? "dismiss" : "resume_previous_state"),
  );
  const [refundAmountVnd, setRefundAmountVnd] = useState(
    pendingDecisionState?.payload.refundAmountVnd ?? "",
  );
  const [note, setNote] = useState(
    pendingDecisionState?.payload.resolutionNote ?? "",
  );
  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState("");
  const [actionError, setActionError] = useState("");
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [submittedResolution, setSubmittedResolution] =
    useState<SubmittedResolutionFallback | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const previewDialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const autoRefetchedSupersededIdRef = useRef<string | null>(null);

  const currentStatus = detail?.status ?? dispute?.status;
  const disputedAt = detail?.disputedAt ?? dispute?.disputedAt;
  const isDisputed = currentStatus === "disputed";
  const isDetailReady = Boolean(
    dispute && detail?.id === dispute.orderId && !isLoading && !error,
  );
  const currentDisputedAtMs = toDisputedAtMs(disputedAt);
  const serverResolution = dispute?.resolution ?? null;
  const serverResolutionId = serverResolution?.resolutionId ?? null;
  const isSubmittedFallbackValid = Boolean(
    submittedResolution &&
      !(isDetailReady && !isDisputed) &&
      submittedResolution.disputedAtMs === currentDisputedAtMs &&
      serverResolutionId === submittedResolution.replacesResolutionId &&
      submittedResolution.resolutionId !== serverResolutionId,
  );

  // Nguồn chính là current resolution của BE; local state chỉ fallback tạm khi chờ refetch.
  const activeResolutionBase = isSubmittedFallbackValid
    ? submittedResolution
    : serverResolution;
  const activeResolutionId = activeResolutionBase?.resolutionId;

  const resolutionQuery = useDisputeResolutionQuery(activeResolutionId);
  const activeResolution = useMemo<DisputeResolutionSummary | null>(
    () =>
      resolutionQuery.data &&
      resolutionQuery.data.resolutionId === activeResolutionId
        ? {
            ...activeResolutionBase,
            ...resolutionQuery.data,
          }
        : activeResolutionBase,
    [activeResolutionBase, activeResolutionId, resolutionQuery.data],
  );

  const evidences = useMemo<UnifiedDisputeEvidence[]>(() => {
    const merged = new Map<string, UnifiedDisputeEvidence>();

    for (const item of dispute?.evidences ?? []) {
      merged.set(item.id, {
        id: item.id,
        mediaType: item.mediaType,
        mediaUrl: item.mediaUrl,
        description: item.description ?? null,
        submittedByUserId: item.submittedByUserId ?? null,
        createdAt: item.createdAt,
      });
    }

    for (const item of detail?.evidences ?? []) {
      const existing = merged.get(item.id);
      merged.set(item.id, {
        id: item.id,
        mediaType: item.mediaType,
        mediaUrl: item.mediaUrl,
        description: item.description ?? existing?.description ?? null,
        submittedByUserId:
          item.submittedByUserId ?? existing?.submittedByUserId ?? null,
        createdAt: item.createdAt || existing?.createdAt || "",
      });
    }

    return [...merged.values()];
  }, [dispute?.evidences, detail?.evidences]);

  const evidenceCount = evidences.length;
  const history = detail?.statusHistory ?? [];
  const disputeOrderId = dispute?.orderId;

  useEffect(() => {
    if (!disputeOrderId) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [disputeOrderId]);

  useEffect(() => {
    if (!disputeOrderId) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusFrame = window.requestAnimationFrame(() => {
      dialogRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      const previousFocus = previousFocusRef.current;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [disputeOrderId]);

  useEffect(() => {
    if (!disputeOrderId || hasNestedModalOpen) return;

    const activeDialog =
      previewIndex !== null
        ? previewDialogRef.current
        : confirming
          ? confirmDialogRef.current
          : dialogRef.current;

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
  }, [disputeOrderId, hasNestedModalOpen, confirming, previewIndex]);

  useEffect(() => {
    if (!dispute) return;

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
    dispute,
    onClose,
    previewIndex,
    confirming,
    isSubmitting,
    hasNestedModalOpen,
  ]);

  const isSupersededResolution =
    serverResolution?.state === "superseded" ||
    Boolean(
      activeResolutionId &&
        resolutionQuery.data?.resolutionId === activeResolutionId &&
        resolutionQuery.data?.state === "superseded",
    );

  // null chỉ hợp lệ khi bản ghi khiếu nại hiện hành đã được xác minh.
  const isResolutionReady = activeResolutionBase === null
    ? dispute?.resolution === null
    : Boolean(
      dispute &&
      activeResolutionId &&
      !isSupersededResolution &&
      resolutionQuery.isSuccess &&
      !resolutionQuery.isFetching &&
      resolutionQuery.data?.resolutionId === activeResolutionId &&
      resolutionQuery.data?.orderId === dispute.orderId &&
      resolutionQuery.data?.state &&
      resolutionQuery.data.state !== "superseded"
    );

  const isNewPendingCycle = Boolean(
    pendingDecisionState &&
      pendingDecisionState.disputedAtMs !== null &&
      currentDisputedAtMs !== null &&
      pendingDecisionState.disputedAtMs !== currentDisputedAtMs,
  );
  const isCommittedOrderTransition = Boolean(
    pendingDecisionState && isDetailReady && !isDisputed,
  );
  const activeResolutionState = activeResolution?.state;
  const resolvedActiveResolutionId = activeResolution?.resolutionId ?? null;
  const isCommittedResolution = Boolean(
    pendingDecisionState &&
      isCurrentDisputeReady &&
      isResolutionReady &&
      activeResolution &&
      (activeResolutionState === "refund_pending" ||
        resolvedActiveResolutionId !== pendingDecisionState.baseResolutionId),
  );
  const isPendingDecisionStale =
    isNewPendingCycle || isCommittedOrderTransition || isCommittedResolution;
  const pendingDecision = isPendingDecisionStale ? null : pendingDecisionState;

  // Tự refetch khi phát hiện bản ghi resolution đã bị superseded ở phiên khác.
  useEffect(() => {
    if (!disputeOrderId) return;

    if (
      activeResolutionId &&
      isSupersededResolution &&
      !isSubmitting &&
      autoRefetchedSupersededIdRef.current !== activeResolutionId
    ) {
      autoRefetchedSupersededIdRef.current = activeResolutionId;
      onRetry();
    } else if (!isSupersededResolution) {
      autoRefetchedSupersededIdRef.current = null;
    }
  }, [
    disputeOrderId,
    activeResolutionId,
    isSupersededResolution,
    isSubmitting,
    onRetry,
  ]);

  // Đồng bộ xóa entry trong Map ngoài React khi pendingDecision hết hiệu lực.
  useEffect(() => {
    if (disputeOrderId && isPendingDecisionStale && !isSubmitting) {
      pendingDecisions.delete(disputeOrderId);
    }
  }, [disputeOrderId, isPendingDecisionStale, isSubmitting]);

  if (!dispute) return null;

  const previousStatus =
    detail?.disputePreviousStatus ?? dispute.disputePreviousStatus;
  const paymentState = detail?.paymentState;
  const disputeReason = detail?.disputeReason ?? dispute.disputeReason;
  const disputeCategory = detail?.disputeCategory ?? dispute.disputeCategory;
  const completedAt = detail?.completedAt ?? dispute.completedAt;

  // Identify the initiator of the current dispute from the order history.
  // History timestamps can be slightly later than disputedAt.
  const openedAtMs = Date.parse(disputedAt ?? "");
  const disputeHistory = detail?.id === dispute.orderId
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
  const customerUserId = detail?.customerUserId ?? dispute.customerUserId;
  const workerUserId = detail?.workerUserId ?? dispute.workerUserId;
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
      name: dispute.customer?.fullName?.trim(),
    },
    {
      role: "worker" as const,
      id: workerUserId,
      label: "Thợ thực hiện",
      name: dispute.worker?.fullName?.trim(),
    },
  ];
  const orderedDisputeParties = disputedByRole === "worker"
    ? [disputeParties[1], disputeParties[0]]
    : disputeParties;

  const isWarrantyCycle = Boolean(detail?.firstCompletedAt);
  const resolutionNote =
    detail?.disputeResolutionNote ?? activeResolution?.resolutionNote;
  const agreedPrice = Number(detail?.agreedPrice ?? dispute.agreedPrice);

  const isCompletedDispute = isCompletedOrderDispute(previousStatus);

  const canResolve =
    isDisputed &&
    isDetailReady &&
    isCurrentDisputeReady &&
    isResolutionReady &&
    dispute.resolution?.state !== "refund_pending" &&
    activeResolution?.state !== "refund_pending";

  const trimmedRefund = refundAmountVnd.trim();
  const parsedRefundAmount = Number(trimmedRefund);
  const refundAmountError =
    action === "refund" && trimmedRefund.length > 0
      ? !REFUND_AMOUNT_VND_PATTERN.test(trimmedRefund)
        ? "Số tiền hoàn phải là số nguyên dương (không bắt đầu bằng 0)."
        : Number.isFinite(agreedPrice) &&
          agreedPrice > 0 &&
          parsedRefundAmount > agreedPrice
          ? "Số tiền hoàn không được vượt quá giá trị đơn hàng."
          : null
      : null;

  const isRefundValid =
    action !== "refund" ||
    (trimmedRefund.length > 0 &&
      REFUND_AMOUNT_VND_PATTERN.test(trimmedRefund) &&
      (!Number.isFinite(agreedPrice) ||
        agreedPrice <= 0 ||
        parsedRefundAmount <= agreedPrice));

  const trimmedNoteLength = note.trim().length;
  const isNoteValid =
    trimmedNoteLength >= MIN_RESOLUTION_NOTE_LENGTH &&
    trimmedNoteLength <= MAX_RESOLUTION_NOTE_LENGTH;

  const decisionFingerprint = JSON.stringify({
    orderId: dispute.orderId,
    disputedAt: Date.parse(disputedAt ?? ""),
    action,
    resolutionNote: note.trim(),
    refundAmountVnd: action === "refund" ? trimmedRefund : null,
  });
  const hasChangedPendingDecision = Boolean(
    pendingDecision && pendingDecision.fingerprint !== decisionFingerprint,
  );
  const canDiscardPendingDecision = Boolean(
    pendingDecision &&
      canResolve &&
      !isSubmitting &&
      (activeResolution?.resolutionId ?? null) ===
        pendingDecision.baseResolutionId,
  );

  const canSubmit =
    !hasChangedPendingDecision &&
    canResolve &&
    isNoteValid &&
    !isSubmitting &&
    isRefundValid &&
    !(action === "cancel" && isWarrantyCycle) &&
    (isCompletedDispute ||
      action !== "resume_previous_state" ||
      Boolean(previousStatus));

  const showFooter = tab === "dispute" && canResolve;

  const resetAction = () => {
    setConfirming(false);
    setActionError("");
    if (pendingDecision) {
      setAction(pendingDecision.payload.action);
      setNote(pendingDecision.payload.resolutionNote);
      setRefundAmountVnd(pendingDecision.payload.refundAmountVnd ?? "");
      return;
    }
    setNote("");
    setRefundAmountVnd("");
    setAction(isCompletedDispute ? "dismiss" : "resume_previous_state");
  };

  const discardPendingDecision = () => {
    if (!canDiscardPendingDecision) return;
    pendingDecisions.delete(dispute.orderId);
    setPendingDecision(null);
    setConfirming(false);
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
    setConfirming(false);
    setActionError("");
  };

  const handleConfirm = async () => {
    if (!canSubmit || !confirming || inFlightRef.current) return;
    const existing = getPendingDecision(dispute.orderId, disputedAt);
    if (existing && existing.fingerprint !== decisionFingerprint) {
      setActionError("Yêu cầu trước chưa được xác minh. Không thể thay đổi nội dung.");
      return;
    }
    setActionError("");
    const payload: ResolveDisputePayload = existing?.payload ?? {
      action,
      resolutionNote: note.trim(),
      ...(action === "refund" ? { refundAmountVnd: trimmedRefund } : {}),
      ...(isCompletedDispute ? { idempotencyKey: createIdempotencyKey() } : {}),
    };
    if (isCompletedDispute) {
      const saved: PendingDecision = {
        disputedAtMs: toDisputedAtMs(disputedAt),
        baseResolutionId: activeResolutionId ?? null,
        fingerprint: decisionFingerprint,
        payload,
      };
      pendingDecisions.set(dispute.orderId, saved);
      setPendingDecision(saved);
    }
    inFlightRef.current = true;

    try {
      const response = await onResolveDispute(dispute.orderId, payload);

      if (response.resolutionId) {
        setSubmittedResolution({
          resolutionId: response.resolutionId,
          orderId: response.id,
          action,
          state: response.state,
          resolutionNote: payload.resolutionNote,
          refundAmountVnd: response.refundAmountVnd ?? payload.refundAmountVnd,
          disputedAtMs: currentDisputedAtMs,
          replacesResolutionId: serverResolutionId,
        });
      }

      if (response.state === "refund_pending") {
        setSuccess(
          "Đã ghi nhận quyết định hoàn tiền. Đang chờ dịch vụ Thanh toán xác nhận.",
        );
      } else {
        setSuccess("Khiếu nại đã được giải quyết.");
      }

      setConfirming(false);
      setNote("");
      setRefundAmountVnd("");
      pendingDecisions.delete(dispute.orderId);
      setPendingDecision(null);
    } catch (submitError) {
      setConfirming(false);
      if (isDeterministicRejection(submitError)) {
        pendingDecisions.delete(dispute.orderId);
        setPendingDecision(null);
      }
      setActionError(
        submitError instanceof Error
          ? submitError.message
          : "Không thể giải quyết khiếu nại. Vui lòng thử lại.",
      );
      // Parent đã refetch khiếu nại và chi tiết sau lỗi.
      if (activeResolutionId) void resolutionQuery.refetch();
    } finally {
      inFlightRef.current = false;
    }
  };

  const inputClass =
    "w-full min-w-0 rounded-xl border border-slate-200 bg-white " +
    "px-3.5 py-3 text-[16px] text-slate-900 sm:text-[13px] " +
    "placeholder:text-slate-400 outline-none " +
    "transition-[border-color,box-shadow] duration-150 " +
    "focus:border-[#FF5E14] focus:ring-4 focus:ring-orange-50";

  const actionForm = (
    <>
      <label
        htmlFor="dispute-action-note"
        className="mt-5 block text-[13px] font-medium text-slate-900"
      >
        Lý do đưa ra quyết định <span className="text-rose-500">*</span>
      </label>

      <p className="mt-1 text-[12px] leading-5 text-slate-500">
        Giải thích ngắn gọn căn cứ đưa ra quyết định sau khi xem xét nội dung
        khiếu nại và bằng chứng hai bên.
      </p>

      <textarea
        id="dispute-action-note"
        value={note}
        maxLength={MAX_RESOLUTION_NOTE_LENGTH}
        onChange={(event) => {
          setNote(event.target.value);
          setActionError("");
        }}
        rows={3}
        placeholder="Nhập lý do lựa chọn phương án giải quyết khiếu nại này..."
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

  const resolutionState = activeResolution?.state as
    | DisputeResolutionState
    | undefined;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-950/40 p-0 font-['Inter',sans-serif] text-slate-900 antialiased backdrop-blur-[3px] sm:p-4 lg:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeModal();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dispute-detail-title"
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
              id="dispute-detail-title"
              className="break-all font-mono text-[16px] font-semibold tracking-tight text-slate-900 sm:text-[19px]"
            >
              {dispute.orderCode}
            </h2>

            <p className="mt-1 line-clamp-2 break-words text-[12px] text-slate-500 sm:text-[13px]">
              {detail?.agreedScope || getDisputeCategoryLabel(disputeCategory)}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:text-[12px] ${getOrderStatusColor(
                  currentStatus,
                )}`}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70"
                />
                {getOrderStatusLabel(currentStatus)}
              </span>

              {previousStatus && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:text-[12px]">
                  Trước đó: {getOrderStatusLabel(previousStatus)}
                </span>
              )}

              {paymentState && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:text-[12px]">
                  {DISPUTE_PAYMENT_LABELS[paymentState as OrderPaymentState] ??
                    paymentState}
                </span>
              )}

              {resolutionState && (
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium sm:text-[12px] ${DISPUTE_RESOLUTION_STATE_COLORS[resolutionState] ??
                    "bg-slate-100 text-slate-600"
                    }`}
                >
                  {DISPUTE_RESOLUTION_STATE_LABELS[resolutionState] ??
                    resolutionState}
                </span>
              )}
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
        <div
          role="tablist"
          aria-label="Thông tin khiếu nại"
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

        {/* BODY */}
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
                Đang tải chi tiết đơn hàng, lịch sử và bằng chứng...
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

            {isDisputed && !isLoading && !error &&
              (!isCurrentDisputeReady || !isResolutionReady) && (
                <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800">
                  {resolutionQuery.isFetching
                    ? "Đang kiểm tra quyết định hiện hành..."
                    : isSupersededResolution
                      ? "Quyết định trước đã bị thay thế ở phiên xử lý khác. Đang đồng bộ quyết định mới nhất."
                      : resolutionQuery.isError
                        ? "Không thể tải quyết định hiện hành. Vui lòng thử lại."
                        : "Chưa xác minh được thông tin khiếu nại hiện hành. Chưa thể gửi quyết định."}
                  {!resolutionQuery.isFetching && (
                    <button type="button" className="ml-2 font-semibold underline" onClick={() => {
                      onRetry();
                      if (activeResolutionId) void resolutionQuery.refetch();
                    }}>
                      Thử lại
                    </button>
                  )}
                </div>
              )}

            {pendingDecision &&
              !isSubmitting &&
              isDisputed &&
              !isSubmittedFallbackValid &&
              activeResolution?.state !== "refund_pending" && (
                <div role="status" className="mb-5 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800">
                  <p>Yêu cầu trước chưa nhận được kết quả xác nhận. Hệ thống giữ nguyên mã yêu cầu; chỉ có thể gửi lại đúng nội dung cũ khi dữ liệu đã được xác minh và trạng thái cho phép.</p>
                  {hasChangedPendingDecision && (
                    <p>Không thể gửi nội dung khác khi yêu cầu trước chưa được xác nhận.</p>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="font-semibold underline" onClick={() => {
                      setAction(pendingDecision.payload.action);
                      setNote(pendingDecision.payload.resolutionNote);
                      setRefundAmountVnd(pendingDecision.payload.refundAmountVnd ?? "");
                      setConfirming(false);
                    }}>Khôi phục nội dung đã gửi</button>
                    <button type="button" className="font-semibold underline" onClick={() => {
                      onRetry();
                      if (activeResolutionId) void resolutionQuery.refetch();
                    }}>Kiểm tra lại quyết định</button>
                    {canDiscardPendingDecision && (
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={discardPendingDecision}
                      >
                        Hủy yêu cầu cũ, nhập quyết định mới
                      </button>
                    )}
                  </div>
                </div>
              )}

            <div role="tabpanel" className="min-w-0">
              {tab === "dispute" && (
                <>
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
                      onRetry();
                      if (activeResolutionId) void resolutionQuery.refetch();
                    }}
                    isDisputed={isDisputed}
                    canResolve={canResolve}
                    action={action}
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

              {tab === "overview" && (
                <DisputeOverviewTab
                  dispute={dispute}
                  detail={detail}
                  onViewUser={onViewUser}
                />
              )}

              {tab === "history" && (
                <DisputeHistoryTab
                  history={history}
                  customer={dispute.customer}
                  worker={dispute.worker}
                  customerUserId={detail?.customerUserId ?? dispute.customerUserId}
                  workerUserId={detail?.workerUserId ?? dispute.workerUserId}
                  onViewUser={onViewUser}
                />
              )}

              {tab === "evidence" && (
                <DisputeEvidenceTab
                  evidences={evidences}
                  customerUserId={detail?.customerUserId ?? dispute.customerUserId}
                  workerUserId={detail?.workerUserId ?? dispute.workerUserId}
                  onPreview={setPreviewIndex}
                />
              )}
            </div>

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
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!canSubmit}
              className={`inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-[#FF5E14] px-5 text-[13px] font-medium text-white transition-colors hover:bg-[#E65310] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 sm:h-10 sm:w-auto ${FOCUS_RING}`}
            >
              Xác nhận giải quyết
            </button>
          </div>
        )}
      </div>

      {/* CONFIRMATION DIALOG */}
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
            aria-labelledby="dispute-confirm-title"
            aria-describedby="dispute-confirm-description"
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
              id="dispute-confirm-title"
              className="mt-4 text-[16px] font-semibold text-slate-900"
            >
              Xác nhận giải quyết khiếu nại
            </h3>

            <p
              id="dispute-confirm-description"
              className="mt-2 text-[13px] leading-6 text-slate-500"
            >
              {action === "refund"
                ? "Bạn có chắc chắn muốn gửi quyết định hoàn tiền này? Hệ thống sẽ ghi nhận quyết định và chờ dịch vụ Thanh toán xác nhận."
                : "Bạn có chắc chắn muốn giải quyết khiếu nại này không? Hành động sẽ cập nhật trạng thái đơn hàng."}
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
