"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useAuthUser } from "@/feature/auth/component/auth-session";
import { HttpError } from "@/shared/api/http";

import {
  clearAllPendingDisputeStorage,
  type DisputeSyncMessage,
  getDisputePendingStorageKey,
  getDisputeSyncChannelName,
  parsePendingDecision,
  type PendingDecision,
  postDisputeSyncMessage,
  readInitialPendingDecision,
  readPendingDecision,
  removePendingDecision,
  STORAGE_READ_ERROR_MESSAGE,
  toDisputedAtMs,
  withDisputeSubmitLock,
  writePendingDecision,
} from "../dispute-pending-storage";
import {
  compareDecimalAmounts,
  createIdempotencyKey,
  getDefaultDisputeAction,
  isAllowedDisputeAction,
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

export { clearAllPendingDisputeStorage as clearPendingDisputeDecisions };
export type { PendingDecision };

type SubmittedResolutionFallback = DisputeResolutionSummary & {
  disputedAtMs: number | null;
  replacesResolutionId: string | null;
};

function isDeterministicValidationRejection(error: unknown): boolean {
  return (
    error instanceof HttpError &&
    (error.status === 400 || error.status === 422)
  );
}

function buildCycleKey(
  orderId: string | undefined,
  disputedAtMs: number | null,
  isCompleted: boolean,
): string {
  if (!orderId) return "closed";
  return `${orderId}:${disputedAtMs ?? "none"}:${isCompleted ? "completed" : "pre"}`;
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
  const user = useAuthUser();
  const userId = user?.id?.trim() ?? "";

  const disputeOrderId = dispute?.orderId;
  const currentStatus = detail?.status ?? dispute?.status;
  const previousStatus =
    detail?.disputePreviousStatus ?? dispute?.disputePreviousStatus;
  const disputedAt = detail?.disputedAt ?? dispute?.disputedAt;
  const currentDisputedAtMs = toDisputedAtMs(disputedAt);
  const isCompletedDispute = isCompletedOrderDispute(previousStatus);
  const isDisputed = currentStatus === "disputed";
  const isDetailReady = Boolean(
    dispute && detail?.id === dispute.orderId && !isLoading && !error,
  );
  const cycleKey = buildCycleKey(
    disputeOrderId,
    currentDisputedAtMs,
    isCompletedDispute,
  );

  const [initialRead] = useState(() =>
    readInitialPendingDecision({
      hasDispute: Boolean(dispute),
      userId,
      orderId: disputeOrderId,
      disputedAtMs: currentDisputedAtMs,
    }),
  );

  const [trackedCycleKey, setTrackedCycleKey] = useState(cycleKey);
  const [trackedUserId, setTrackedUserId] = useState(userId);
  const [pendingDecisionState, setPendingDecisionState] =
    useState<PendingDecision | null>(initialRead.pending);
  const [storageError, setStorageError] = useState(initialRead.storageError);
  const [action, setAction] = useState<DisputeAction>(
    initialRead.pending?.payload.action ??
      getDefaultDisputeAction(previousStatus),
  );
  const [refundAmountVnd, setRefundAmountVnd] = useState(
    initialRead.pending?.payload.refundAmountVnd ?? "",
  );
  const [note, setNote] = useState(
    initialRead.pending?.payload.resolutionNote ?? "",
  );
  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState("");
  const [actionError, setActionError] = useState("");
  const [externalNotice, setExternalNotice] = useState("");
  const [submittedResolution, setSubmittedResolution] =
    useState<SubmittedResolutionFallback | null>(null);
  const [isLocalSubmitting, setIsLocalSubmitting] = useState(false);

  // Đồng bộ reset form & state khi chuyển dispute cycle hoặc userId ngay trong render.
  if (trackedCycleKey !== cycleKey || trackedUserId !== userId) {
    setTrackedCycleKey(cycleKey);
    setTrackedUserId(userId);
    const nextRead = readInitialPendingDecision({
      hasDispute: Boolean(dispute),
      userId,
      orderId: disputeOrderId,
      disputedAtMs: currentDisputedAtMs,
    });
    setPendingDecisionState(nextRead.pending);
    setStorageError(nextRead.storageError);
    setAction(
      nextRead.pending?.payload.action ??
        getDefaultDisputeAction(previousStatus),
    );
    setRefundAmountVnd(nextRead.pending?.payload.refundAmountVnd ?? "");
    setNote(nextRead.pending?.payload.resolutionNote ?? "");
    setConfirming(false);
    setSuccess("");
    setActionError("");
    setExternalNotice("");
    setSubmittedResolution(null);
  }

  const activeCycleKeyRef = useRef(cycleKey);
  const [tabId] = useState(() => createIdempotencyKey());

  const autoRefetchedSupersededIdRef = useRef<string | null>(null);
  const previousResolutionStateRef = useRef<{
    resolutionId?: string;
    state?: string;
  }>({});
  const onRetryRef = useRef(onRetry);

  useEffect(() => {
    activeCycleKeyRef.current = cycleKey;
    onRetryRef.current = onRetry;
  }, [cycleKey, onRetry]);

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

  const isCommittedOrderTransition = Boolean(
    pendingDecisionState && isDetailReady && !isDisputed,
  );
  const activeResolutionState = activeResolution?.state as
    | DisputeResolutionState
    | string
    | undefined;
  const resolvedActiveResolutionId = activeResolution?.resolutionId ?? null;
  // BE GET không trả idempotencyKey hay adminUserId nên chỉ đánh dấu đã phát hiện thay đổi hệ thống.
  const hasServerResolutionChanged = Boolean(
    pendingDecisionState &&
      isCurrentDisputeReady &&
      isResolutionReady &&
      activeResolution &&
      (activeResolutionState === "refund_pending" ||
        resolvedActiveResolutionId !== pendingDecisionState.baseResolutionId),
  );
  const isPendingDecisionSupersededOnServer =
    isCommittedOrderTransition || hasServerResolutionChanged;
  const pendingDecision = isPendingDecisionSupersededOnServer
    ? null
    : pendingDecisionState;
  const serverUpdateNotice = isPendingDecisionSupersededOnServer
    ? "Hệ thống đã ghi nhận quyết định hoặc thay đổi trạng thái mới cho khiếu nại này (có thể từ yêu cầu trước hoặc quản trị viên khác). Vui lòng kiểm tra trạng thái hiện hành."
    : externalNotice;

  // Đồng bộ pending state qua storage event và BroadcastChannel giữa nhiều tab.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !disputeOrderId ||
      !userId ||
      currentDisputedAtMs === null
    ) {
      return;
    }

    const storageKey = getDisputePendingStorageKey(
      userId,
      disputeOrderId,
      currentDisputedAtMs,
    );
    const senderTabId = tabId;

    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || event.key !== storageKey) {
        return;
      }

      if (event.newValue === null) {
        setPendingDecisionState(null);
        setStorageError("");
        if (event.oldValue !== null) {
          setExternalNotice(
            "Yêu cầu đang chờ ở tab khác đã hoàn tất hoặc được xử lý. Đang làm mới trạng thái hiện hành.",
          );
          onRetryRef.current();
        }
        return;
      }

      try {
        const parsed = parsePendingDecision(event.newValue, {
          userId,
          orderId: disputeOrderId,
          disputedAtMs: currentDisputedAtMs,
        });
        setPendingDecisionState(parsed);
        setAction(parsed.payload.action);
        setNote(parsed.payload.resolutionNote);
        setRefundAmountVnd(parsed.payload.refundAmountVnd ?? "");
        setStorageError("");
        setActionError("");
      } catch {
        setPendingDecisionState(null);
        setStorageError(STORAGE_READ_ERROR_MESSAGE);
      }
    };

    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(
          getDisputeSyncChannelName(userId, disputeOrderId, currentDisputedAtMs),
        );
        channel.onmessage = (event: MessageEvent<DisputeSyncMessage>) => {
          if (!event.data || event.data.senderTabId === senderTabId) return;

          if (event.data.type === "pending-updated") {
            try {
              const latest = readPendingDecision(
                userId,
                disputeOrderId,
                currentDisputedAtMs,
              );
              setPendingDecisionState(latest);
              if (latest) {
                setAction(latest.payload.action);
                setNote(latest.payload.resolutionNote);
                setRefundAmountVnd(latest.payload.refundAmountVnd ?? "");
              }
              setStorageError("");
            } catch {
              setPendingDecisionState(null);
              setStorageError(STORAGE_READ_ERROR_MESSAGE);
            }
          } else if (
            event.data.type === "decision-recorded" ||
            event.data.type === "pending-cleared"
          ) {
            setPendingDecisionState(null);
            setStorageError("");
            setExternalNotice(
              "Một tab khác vừa xử lý khiếu nại cho đơn hàng này. Đang làm mới trạng thái hiện hành.",
            );
            onRetryRef.current();
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("storage", handleStorage);
      channel?.close();
    };
  }, [userId, disputeOrderId, currentDisputedAtMs, tabId]);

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

  // Dọn pending trên storage khi server xác nhận cycle đã đóng hoặc có resolution mới.
  useEffect(() => {
    if (
      disputeOrderId &&
      userId &&
      currentDisputedAtMs !== null &&
      isPendingDecisionSupersededOnServer &&
      !isSubmitting &&
      !isLocalSubmitting
    ) {
      removePendingDecision(userId, disputeOrderId, currentDisputedAtMs);
      postDisputeSyncMessage(userId, disputeOrderId, currentDisputedAtMs, {
        type: "pending-cleared",
        senderTabId: tabId,
      });
    }
  }, [
    disputeOrderId,
    userId,
    currentDisputedAtMs,
    isPendingDecisionSupersededOnServer,
    isSubmitting,
    isLocalSubmitting,
    tabId,
  ]);

  const isWarrantyCycle = Boolean(detail?.firstCompletedAt);
  const rawAgreedPrice = detail?.agreedPrice ?? dispute?.agreedPrice ?? "0";
  const isPositiveAgreedPrice = isPositiveDecimalAmount(rawAgreedPrice);
  const isBusy = isSubmitting || isLocalSubmitting;
  const hasValidIdentityAndCycle = Boolean(
    userId && disputeOrderId && currentDisputedAtMs !== null,
  );

  const canResolve =
    isDisputed &&
    isDetailReady &&
    isCurrentDisputeReady &&
    isResolutionReady &&
    hasValidIdentityAndCycle &&
    !storageError &&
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
        ? "Số tiền hoàn phải là số nguyên dương (chỉ gồm chữ số, không âm, không thập phân và không bắt đầu bằng 0)."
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

  const isActionAllowed = isAllowedDisputeAction(action, {
    previousStatus,
    isWarrantyCycle,
  });

  const decisionFingerprint = JSON.stringify({
    orderId: dispute?.orderId ?? "",
    disputedAt: currentDisputedAtMs,
    action,
    resolutionNote: note.trim(),
    refundAmountVnd: action === "refund" ? trimmedRefund : null,
  });
  const hasChangedPendingDecision = Boolean(
    pendingDecision && pendingDecision.fingerprint !== decisionFingerprint,
  );

  const canSubmit =
    !hasChangedPendingDecision &&
    canResolve &&
    isActionAllowed &&
    isNoteValid &&
    !isBusy &&
    isRefundValid;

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
    setAction(getDefaultDisputeAction(previousStatus));
  };

  const restorePendingDecision = () => {
    if (!pendingDecision) return;
    setAction(pendingDecision.payload.action);
    setNote(pendingDecision.payload.resolutionNote);
    setRefundAmountVnd(pendingDecision.payload.refundAmountVnd ?? "");
    setConfirming(false);
    setActionError("");
  };

  const refreshDecisionStatus = () => {
    onRetry();
    if (activeResolutionId) void resolutionQuery.refetch();
  };

  const handleConfirm = async () => {
    if (
      !dispute ||
      !userId ||
      currentDisputedAtMs === null ||
      storageError ||
      !canSubmit ||
      !confirming ||
      isLocalSubmitting
    ) {
      return;
    }

    const requestCycleKey = cycleKey;
    const requestUserId = userId;
    const requestOrderId = dispute.orderId;
    const requestDisputedAtMs = currentDisputedAtMs;
    const requestBaseResolutionId = activeResolutionId ?? null;
    const requestServerResolutionId = serverResolutionId;
    const requestAction = action;
    const requestPreviousStatus = previousStatus;
    const requestIsWarrantyCycle = isWarrantyCycle;
    const requestIsCompletedDispute = isCompletedDispute;
    const requestNote = note.trim();
    const requestRefundAmount = trimmedRefund;
    const requestFingerprint = decisionFingerprint;
    const senderTabId = tabId;
    const hadPendingBeforeLock = Boolean(pendingDecision);

    if (
      !isAllowedDisputeAction(requestAction, {
        previousStatus: requestPreviousStatus,
        isWarrantyCycle: requestIsWarrantyCycle,
      })
    ) {
      setActionError("Phương án xử lý không hợp lệ với trạng thái hiện tại.");
      setConfirming(false);
      return;
    }

    setActionError("");
    setIsLocalSubmitting(true);

    try {
      const lockOutcome = await withDisputeSubmitLock(
        requestUserId,
        requestOrderId,
        requestDisputedAtMs,
        async () => {
          let existingOnDisk: PendingDecision | null = null;
          try {
            existingOnDisk = readPendingDecision(
              requestUserId,
              requestOrderId,
              requestDisputedAtMs,
            );
          } catch {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setStorageError(STORAGE_READ_ERROR_MESSAGE);
              setPendingDecisionState(null);
              setConfirming(false);
            }
            return;
          }

          if (existingOnDisk) {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setPendingDecisionState(existingOnDisk);
            }
            if (existingOnDisk.fingerprint !== requestFingerprint) {
              if (activeCycleKeyRef.current === requestCycleKey) {
                setAction(existingOnDisk.payload.action);
                setNote(existingOnDisk.payload.resolutionNote);
                setRefundAmountVnd(
                  existingOnDisk.payload.refundAmountVnd ?? "",
                );
                setConfirming(false);
                setActionError(
                  "Yêu cầu trước chưa được xác minh. Không thể thay đổi nội dung.",
                );
              }
              return;
            }
          } else if (hadPendingBeforeLock) {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setPendingDecisionState(null);
              setConfirming(false);
              setExternalNotice(
                "Yêu cầu đang chờ trước đó đã được xử lý ở tab khác. Vui lòng kiểm tra lại trạng thái hiện hành.",
              );
              onRetryRef.current();
            }
            return;
          }

          const operation: PendingDecision = existingOnDisk ?? {
            userId: requestUserId,
            orderId: requestOrderId,
            disputedAtMs: requestDisputedAtMs,
            baseResolutionId: requestBaseResolutionId,
            fingerprint: requestFingerprint,
            payload: {
              action: requestAction,
              resolutionNote: requestNote,
              ...(requestAction === "refund"
                ? { refundAmountVnd: requestRefundAmount }
                : {}),
              ...(requestIsCompletedDispute
                ? { idempotencyKey: createIdempotencyKey() }
                : {}),
            },
          };

          try {
            writePendingDecision(operation);
            postDisputeSyncMessage(
              requestUserId,
              requestOrderId,
              requestDisputedAtMs,
              { type: "pending-updated", senderTabId },
            );
          } catch {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setConfirming(false);
              setStorageError(
                "Không thể lưu trạng thái yêu cầu vào bộ nhớ trình duyệt. Đã hủy gửi để tránh trùng lặp.",
              );
            }
            return;
          }

          if (activeCycleKeyRef.current === requestCycleKey) {
            setPendingDecisionState(operation);
          }

          try {
            const response = await onResolveDispute(
              requestOrderId,
              operation.payload,
            );

            removePendingDecision(
              requestUserId,
              requestOrderId,
              requestDisputedAtMs,
            );
            postDisputeSyncMessage(
              requestUserId,
              requestOrderId,
              requestDisputedAtMs,
              { type: "decision-recorded", senderTabId },
            );

            // Chống race condition: nếu UI đã chuyển sang dispute cycle khác, không đụng state UI mới.
            if (activeCycleKeyRef.current !== requestCycleKey) {
              return;
            }

            if (response.resolutionId) {
              setSubmittedResolution({
                resolutionId: response.resolutionId,
                orderId: response.id,
                action: requestAction,
                state: response.state,
                resolutionNote: operation.payload.resolutionNote,
                refundAmountVnd:
                  response.refundAmountVnd ?? operation.payload.refundAmountVnd,
                disputedAtMs: requestDisputedAtMs,
                replacesResolutionId: requestServerResolutionId,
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
            setPendingDecisionState(null);
            setExternalNotice("");
          } catch (submitError) {
            if (isDeterministicValidationRejection(submitError)) {
              removePendingDecision(
                requestUserId,
                requestOrderId,
                requestDisputedAtMs,
              );
              postDisputeSyncMessage(
                requestUserId,
                requestOrderId,
                requestDisputedAtMs,
                { type: "pending-cleared", senderTabId },
              );
            }

            if (activeCycleKeyRef.current !== requestCycleKey) {
              return;
            }

            setConfirming(false);
            if (isDeterministicValidationRejection(submitError)) {
              setPendingDecisionState(null);
            }
            setActionError(
              submitError instanceof Error
                ? submitError.message
                : "Không thể giải quyết khiếu nại. Vui lòng thử lại.",
            );
            // Parent đã refetch khiếu nại và chi tiết sau lỗi.
            if (requestBaseResolutionId) void resolutionQuery.refetch();
          }
        },
      );

      if (
        !lockOutcome.acquired &&
        activeCycleKeyRef.current === requestCycleKey
      ) {
        setConfirming(false);
        setActionError(
          "Đang có thao tác xử lý khiếu nại cho đơn hàng này ở tab khác. Vui lòng chờ.",
        );
      }
    } finally {
      setIsLocalSubmitting(false);
    }
  };

  return {
    cycleKey,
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
    storageError,
    serverUpdateNotice,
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
    isCompletedDispute,
    isWarrantyCycle,
    rawAgreedPrice,
    canResolve,
    refundAmountError,
    trimmedNoteLength,
    canSubmit,
    isBusy,
    resetAction,
    restorePendingDecision,
    refreshDecisionStatus,
    handleConfirm,
  };
}
