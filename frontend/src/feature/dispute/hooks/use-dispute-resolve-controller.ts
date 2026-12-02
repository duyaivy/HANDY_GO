"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { HttpError } from "@/shared/api/http";

import {
  compareDecimalAmounts,
  createIdempotencyKey,
  isCompletedOrderDispute,
  isPositiveDecimalAmount,
  MAX_RESOLUTION_NOTE_LENGTH,
  MIN_RESOLUTION_NOTE_LENGTH,
  REFUND_AMOUNT_VND_PATTERN,
} from "../dispute-utils";
import type {
  AdminDisputeDecisionResponse,
  AdminDisputeItem,
  DisputeAction,
  DisputeOrderDetail,
  DisputeResolutionState,
  DisputeResolutionSummary,
  ResolveDisputePayload,
} from "../types";

import { useDisputeResolutionQuery } from "./use-disputes";

// Giữ yêu cầu chưa rõ kết quả khi đóng/mở lại modal trong cùng phiên SPA.
export type PendingDecision = {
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

export interface UseDisputeResolveControllerParams {
  dispute: AdminDisputeItem | null;
  detail: DisputeOrderDetail | null;
  isLoading: boolean;
  error: string | null;
  isSubmitting: boolean;
  isCurrentDisputeReady: boolean;
  onRetry: () => void;
  onResolveDispute: (
    orderId: string,
    payload: ResolveDisputePayload,
  ) => Promise<AdminDisputeDecisionResponse>;
}

export function useDisputeResolveController({
  dispute,
  detail,
  isLoading,
  error,
  isSubmitting,
  isCurrentDisputeReady,
  onRetry,
  onResolveDispute,
}: UseDisputeResolveControllerParams) {
  const initialCompleted = isCompletedOrderDispute(
    dispute?.disputePreviousStatus,
  );

  const [pendingDecisionState, setPendingDecision] =
    useState<PendingDecision | null>(() =>
      dispute ? getPendingDecision(dispute.orderId, dispute.disputedAt) : null,
    );
  const inFlightRef = useRef(false);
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
  const [submittedResolution, setSubmittedResolution] =
    useState<SubmittedResolutionFallback | null>(null);

  const autoRefetchedSupersededIdRef = useRef<string | null>(null);
  const previousResolutionStateRef = useRef<{
    resolutionId?: string;
    state?: string;
  }>({});

  const disputeOrderId = dispute?.orderId;
  const currentStatus = detail?.status ?? dispute?.status;
  const previousStatus =
    detail?.disputePreviousStatus ?? dispute?.disputePreviousStatus;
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
  const pollWhilePending = Boolean(
    dispute && isDisputed && activeResolutionBase?.state === "refund_pending",
  );

  const resolutionQuery = useDisputeResolutionQuery(activeResolutionId, {
    pollWhilePending,
  });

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

  const isSupersededResolution =
    serverResolution?.state === "superseded" ||
    Boolean(
      activeResolutionId &&
        resolutionQuery.data?.resolutionId === activeResolutionId &&
        resolutionQuery.data?.state === "superseded",
    );

  // null chỉ hợp lệ khi bản ghi khiếu nại hiện hành đã được xác minh.
  const isResolutionReady =
    activeResolutionBase === null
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
            resolutionQuery.data.state !== "superseded",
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
  const activeResolutionState = activeResolution?.state as
    | DisputeResolutionState
    | string
    | undefined;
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

  // Khi refund_pending rời trạng thái chờ sang terminal, tự refetch chi tiết và danh sách đơn.
  useEffect(() => {
    const currentResId = resolutionQuery.data?.resolutionId;
    const currentState = resolutionQuery.data?.state;
    const previous = previousResolutionStateRef.current;

    if (
      disputeOrderId &&
      activeResolutionId &&
      currentResId === activeResolutionId &&
      previous.resolutionId === activeResolutionId &&
      previous.state === "refund_pending" &&
      currentState &&
      currentState !== "refund_pending" &&
      currentState !== "superseded" &&
      !isSubmitting
    ) {
      onRetry();
    }

    previousResolutionStateRef.current = {
      resolutionId: currentResId ?? activeResolutionId,
      state: currentState,
    };
  }, [
    disputeOrderId,
    activeResolutionId,
    resolutionQuery.data?.resolutionId,
    resolutionQuery.data?.state,
    isSubmitting,
    onRetry,
  ]);

  // Đồng bộ xóa entry trong Map ngoài React khi pendingDecision hết hiệu lực.
  useEffect(() => {
    if (disputeOrderId && isPendingDecisionStale && !isSubmitting) {
      pendingDecisions.delete(disputeOrderId);
    }
  }, [disputeOrderId, isPendingDecisionStale, isSubmitting]);

  const isCompletedDispute = isCompletedOrderDispute(previousStatus);
  const isWarrantyCycle = Boolean(detail?.firstCompletedAt);
  const rawAgreedPrice = detail?.agreedPrice ?? dispute?.agreedPrice ?? "0";
  const isPositiveAgreedPrice = isPositiveDecimalAmount(rawAgreedPrice);

  const canResolve =
    isDisputed &&
    isDetailReady &&
    isCurrentDisputeReady &&
    isResolutionReady &&
    dispute?.resolution?.state !== "refund_pending" &&
    activeResolution?.state !== "refund_pending";

  const trimmedRefund = refundAmountVnd.trim();
  const isRefundPatternValid = REFUND_AMOUNT_VND_PATTERN.test(trimmedRefund);
  const exceedsAgreedPrice = Boolean(
    isPositiveAgreedPrice &&
      isRefundPatternValid &&
      (compareDecimalAmounts(trimmedRefund, rawAgreedPrice) ?? 0) > 0,
  );
  const refundAmountError =
    action === "refund" && trimmedRefund.length > 0
      ? !isRefundPatternValid
        ? "Số tiền hoàn phải là số nguyên dương (không bắt đầu bằng 0)."
        : exceedsAgreedPrice
          ? "Số tiền hoàn không được vượt quá giá trị đơn hàng."
          : null
      : null;

  const isRefundValid =
    action !== "refund" ||
    (trimmedRefund.length > 0 && isRefundPatternValid && !exceedsAgreedPrice);

  const trimmedNoteLength = note.trim().length;
  const isNoteValid =
    trimmedNoteLength >= MIN_RESOLUTION_NOTE_LENGTH &&
    trimmedNoteLength <= MAX_RESOLUTION_NOTE_LENGTH;

  const decisionFingerprint = JSON.stringify({
    orderId: dispute?.orderId ?? "",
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

  const restorePendingDecision = () => {
    if (!pendingDecision) return;
    setAction(pendingDecision.payload.action);
    setNote(pendingDecision.payload.resolutionNote);
    setRefundAmountVnd(pendingDecision.payload.refundAmountVnd ?? "");
    setConfirming(false);
  };

  const discardPendingDecision = () => {
    if (!disputeOrderId || !canDiscardPendingDecision) return;
    pendingDecisions.delete(disputeOrderId);
    setPendingDecision(null);
    setConfirming(false);
    setActionError("");
  };

  const refreshDecisionStatus = () => {
    onRetry();
    if (activeResolutionId) void resolutionQuery.refetch();
  };

  const handleConfirm = async () => {
    if (!dispute || !canSubmit || !confirming || inFlightRef.current) return;
    const existing = getPendingDecision(dispute.orderId, disputedAt);
    if (existing && existing.fingerprint !== decisionFingerprint) {
      setActionError(
        "Yêu cầu trước chưa được xác minh. Không thể thay đổi nội dung.",
      );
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

  return {
    action,
    setAction,
    refundAmountVnd,
    setRefundAmountVnd,
    note,
    setNote,
    confirming,
    setConfirming,
    success,
    setSuccess,
    actionError,
    setActionError,
    activeResolution,
    activeResolutionId,
    resolutionQuery,
    isDisputed,
    isDetailReady,
    isResolutionReady,
    isSupersededResolution,
    isSubmittedFallbackValid,
    pendingDecision,
    hasChangedPendingDecision,
    canDiscardPendingDecision,
    isCompletedDispute,
    isWarrantyCycle,
    rawAgreedPrice,
    canResolve,
    refundAmountError,
    trimmedNoteLength,
    canSubmit,
    resetAction,
    restorePendingDecision,
    discardPendingDecision,
    refreshDecisionStatus,
    handleConfirm,
  };
}
