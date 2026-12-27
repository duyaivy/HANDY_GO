"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useAuthUser } from "@/feature/auth/component/auth-session";
import { HttpError } from "@/shared/api/http";

import {
  clearAllPendingDisputeStorage,
  type DisputeSyncMessage,
  getDisputePendingStorageKey,
  getDisputeSyncChannelName,
  isWebLocksAvailable,
  parsePendingDecision,
  type PendingDecision,
  postDisputeSyncMessage,
  readInitialPendingDecision,
  readPendingDecision,
  requiresIdempotencyKey,
  STORAGE_READ_ERROR_MESSAGE,
  toDisputedAtMs,
  WEB_LOCKS_UNAVAILABLE_MESSAGE,
  withDisputeSubmitLock,
} from "../dispute-pending-storage";
import {
  buildDecisionFingerprint,
  compareDecimalAmounts,
  createIdempotencyKey,
  getDefaultDisputeAction,
  isAllowedDisputeAction,
  isCompletedOrderDispute,
  isPositiveDecimalAmount,
  MAX_IDEMPOTENCY_KEY_LENGTH,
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
  InspectionDisposition,
} from "../types";

import { useDisputeResolutionQuery } from "./use-disputes";

export { clearAllPendingDisputeStorage as clearPendingDisputeDecisions };
export type { PendingDecision };

export type ResolutionFeedback = {
  tone: "success" | "info" | "warning";
  message: string;
};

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

function buildFeedbackForResponseState(
  state?: DisputeResolutionState | string,
): ResolutionFeedback {
  switch (state) {
    case "refund_pending":
      return {
        tone: "info",
        message:
          "Đã ghi nhận quyết định hoàn tiền. Đang chờ dịch vụ Thanh toán xác nhận.",
      };
    case "needs_review":
      return {
        tone: "warning",
        message:
          "Quyết định hoàn tiền đang ở trạng thái Cần kiểm tra thêm. Vui lòng kiểm tra tiến trình hoặc chọn phương án thay thế.",
      };
    case "superseded":
      return {
        tone: "warning",
        message:
          "Quyết định vừa xử lý đã bị thay thế bởi quyết định khác. Vui lòng kiểm tra quyết định hiện hành.",
      };
    case "completed":
    default:
      return {
        tone: "success",
        message: "Khiếu nại đã được giải quyết.",
      };
  }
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
  const inspectionSource = detail?.id === dispute?.orderId ? detail : dispute;
  const isInspectionDispute = Boolean(inspectionSource?.inspectionPolicyVersion &&
    (previousStatus === "confirmed" || previousStatus === "cancelled"));
  const hasInspectionReport = Boolean(inspectionSource?.inspection?.reportId);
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
  const [pendingDecision, setPendingDecision] =
    useState<PendingDecision | null>(initialRead.pending);
  const [storageError, setStorageError] = useState(initialRead.storageError);
  const [action, setAction] = useState<DisputeAction>(
    initialRead.pending?.payload.action ??
      getDefaultDisputeAction(previousStatus, isInspectionDispute),
  );
  const [inspectionDisposition, setInspectionDisposition] = useState<InspectionDisposition | "">(initialRead.pending?.payload.inspectionDisposition ?? "");
  const [refundAmountVnd, setRefundAmountVnd] = useState(
    initialRead.pending?.payload.refundAmountVnd ?? "",
  );
  const [note, setNote] = useState(
    initialRead.pending?.payload.resolutionNote ?? "",
  );
  const [confirming, setConfirming] = useState(false);
  const [resolutionFeedback, setResolutionFeedback] =
    useState<ResolutionFeedback | null>(null);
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
    setPendingDecision(nextRead.pending);
    setStorageError(nextRead.storageError);
    setAction(
      nextRead.pending?.payload.action ??
        getDefaultDisputeAction(previousStatus, isInspectionDispute),
    );
    setRefundAmountVnd(nextRead.pending?.payload.refundAmountVnd ?? "");
    setInspectionDisposition(nextRead.pending?.payload.inspectionDisposition ?? "");
    setNote(nextRead.pending?.payload.resolutionNote ?? "");
    setConfirming(false);
    setResolutionFeedback(null);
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
    pendingDecision && isDetailReady && !isDisputed,
  );
  const activeResolutionState = activeResolution?.state as
    | DisputeResolutionState
    | string
    | undefined;
  const resolvedActiveResolutionId = activeResolution?.resolutionId ?? null;
  // BE GET không trả idempotencyKey hay adminUserId nên KHÔNG tự xóa pending decision
  // và KHÔNG kết luận đây là request cũ của mình đã commit.
  const hasServerResolutionChanged = Boolean(
    pendingDecision &&
      isCurrentDisputeReady &&
      isResolutionReady &&
      activeResolution &&
      (activeResolutionState === "refund_pending" ||
        resolvedActiveResolutionId !== pendingDecision.baseResolutionId),
  );
  const hasUnverifiedServerChange = Boolean(
    pendingDecision &&
      (isCommittedOrderTransition || hasServerResolutionChanged),
  );
  const serverUpdateNotice = hasUnverifiedServerChange
    ? "Hệ thống đã ghi nhận thay đổi trạng thái hoặc quyết định mới cho khiếu nại này (chưa thể xác minh từ GET đây là kết quả từ yêu cầu trước của bạn hay từ quản trị viên khác). Yêu cầu đang chờ vẫn được giữ nguyên để đối soát; không thể tạo quyết định mới."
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
        setPendingDecision(null);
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
        setPendingDecision(parsed);
        setAction(parsed.payload.action);
        setInspectionDisposition(parsed.payload.inspectionDisposition ?? "");
        setNote(parsed.payload.resolutionNote);
        setRefundAmountVnd(parsed.payload.refundAmountVnd ?? "");
        setStorageError("");
        setActionError("");
      } catch {
        setPendingDecision(null);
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
              setPendingDecision(latest);
              if (latest) {
                setAction(latest.payload.action);
                setInspectionDisposition(latest.payload.inspectionDisposition ?? "");
                setNote(latest.payload.resolutionNote);
                setRefundAmountVnd(latest.payload.refundAmountVnd ?? "");
              }
              setStorageError("");
            } catch {
              setPendingDecision(null);
              setStorageError(STORAGE_READ_ERROR_MESSAGE);
            }
          } else if (
            event.data.type === "decision-recorded" ||
            event.data.type === "pending-cleared"
          ) {
            setPendingDecision(null);
            setStorageError("");
            setExternalNotice(
              "Một tab khác vừa hoàn tất xử lý khiếu nại cho đơn hàng này. Đang làm mới trạng thái hiện hành.",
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

  const isWarrantyCycle = Boolean(detail?.firstCompletedAt);
  const rawAgreedPrice = detail?.agreedPrice ?? dispute?.agreedPrice ?? "0";
  const isPositiveAgreedPrice = isPositiveDecimalAmount(rawAgreedPrice);
  const isBusy = isSubmitting || isLocalSubmitting;
  const webLocksReady = isWebLocksAvailable();
  const hasValidIdentityAndCycle = Boolean(
    userId && disputeOrderId && currentDisputedAtMs !== null,
  );

  // Fail closed khi storage/Web Locks lỗi hoặc có thay đổi server chưa xác minh được với pending cũ.
  const canResolve =
    isDisputed &&
    isDetailReady &&
    isCurrentDisputeReady &&
    isResolutionReady &&
    webLocksReady &&
    hasValidIdentityAndCycle &&
    !storageError &&
    !hasUnverifiedServerChange &&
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
    isInspectionDispute,
  });

  const requiresInspectionDisposition = isInspectionDispute && action === "cancel";
  const isInspectionDispositionValid = !requiresInspectionDisposition ||
    inspectionDisposition === "no_inspection_fee" ||
    (inspectionDisposition === "valid_inspection_fee" && hasInspectionReport);
  const effectiveInspectionDisposition = requiresInspectionDisposition && inspectionDisposition ? inspectionDisposition : undefined;
  const decisionFingerprint = buildDecisionFingerprint({
    orderId: dispute?.orderId ?? "",
    disputedAtMs: currentDisputedAtMs,
    action,
    resolutionNote: note,
    refundAmountVnd: action === "refund" ? trimmedRefund : null,
    inspectionDisposition: effectiveInspectionDisposition,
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
    isRefundValid && isInspectionDispositionValid;

  const resetAction = () => {
    setConfirming(false);
    setActionError("");
    if (pendingDecision) {
      setAction(pendingDecision.payload.action);
      setInspectionDisposition(pendingDecision.payload.inspectionDisposition ?? "");
      setNote(pendingDecision.payload.resolutionNote);
      setRefundAmountVnd(pendingDecision.payload.refundAmountVnd ?? "");
      return;
    }
    setNote("");
    setRefundAmountVnd("");
    setInspectionDisposition("");
    setAction(getDefaultDisputeAction(previousStatus, isInspectionDispute));
  };

  const restorePendingDecision = () => {
    if (!pendingDecision) return;
    setAction(pendingDecision.payload.action);
    setInspectionDisposition(pendingDecision.payload.inspectionDisposition ?? "");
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
      !isWebLocksAvailable() ||
      storageError ||
      hasUnverifiedServerChange ||
      !canSubmit ||
      !confirming ||
      isLocalSubmitting
    ) {
      if (!isWebLocksAvailable() && dispute) {
        setStorageError(WEB_LOCKS_UNAVAILABLE_MESSAGE);
        setConfirming(false);
      }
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
    const requestNeedsIdempotencyKey = requiresIdempotencyKey(
      requestAction,
      requestPreviousStatus,
    );
    const requestNote = note.trim();
    const requestRefundAmount = trimmedRefund;
    const requestFingerprint = decisionFingerprint;
    const requestInspectionDisposition = effectiveInspectionDisposition;
    const senderTabId = tabId;
    const hadPendingInUiBeforeLock = Boolean(pendingDecision);

    if (
      !isAllowedDisputeAction(requestAction, {
        previousStatus: requestPreviousStatus,
        isWarrantyCycle: requestIsWarrantyCycle,
        isInspectionDispute,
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
        async (lockedStorage) => {
          let existingOnDisk: PendingDecision | null = null;
          try {
            existingOnDisk = lockedStorage.read();
          } catch {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setStorageError(STORAGE_READ_ERROR_MESSAGE);
              setPendingDecision(null);
              setConfirming(false);
            }
            return;
          }

          const isNewRequest = existingOnDisk === null;

          if (existingOnDisk) {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setPendingDecision(existingOnDisk);
            }
            if (existingOnDisk.fingerprint !== requestFingerprint) {
              if (activeCycleKeyRef.current === requestCycleKey) {
                setAction(existingOnDisk.payload.action);
                setInspectionDisposition(existingOnDisk.payload.inspectionDisposition ?? "");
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
            if (
              requestNeedsIdempotencyKey &&
              (!existingOnDisk.payload.idempotencyKey?.trim() ||
                existingOnDisk.payload.idempotencyKey.length >
                  MAX_IDEMPOTENCY_KEY_LENGTH)
            ) {
              if (activeCycleKeyRef.current === requestCycleKey) {
                setStorageError(STORAGE_READ_ERROR_MESSAGE);
                setConfirming(false);
              }
              return;
            }
          } else if (hadPendingInUiBeforeLock) {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setPendingDecision(null);
              setConfirming(false);
              setExternalNotice(
                "Yêu cầu đang chờ trước đó đã được xử lý ở tab khác. Vui lòng kiểm tra lại trạng thái hiện hành.",
              );
              onRetryRef.current();
            }
            return;
          }

          const generatedKey = requestNeedsIdempotencyKey
            ? createIdempotencyKey()
            : undefined;

          if (
            requestNeedsIdempotencyKey &&
            !(existingOnDisk?.payload.idempotencyKey ?? generatedKey)?.trim()
          ) {
            if (activeCycleKeyRef.current === requestCycleKey) {
              setConfirming(false);
              setActionError(
                "Không thể tạo mã idempotencyKey hợp lệ. Vui lòng thử lại.",
              );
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
              ...(requestInspectionDisposition ? { inspectionDisposition: requestInspectionDisposition } : {}),
              ...(requestAction === "refund"
                ? { refundAmountVnd: requestRefundAmount }
                : {}),
              ...(requestNeedsIdempotencyKey
                ? { idempotencyKey: generatedKey }
                : {}),
            },
          };

          if (isNewRequest) {
            try {
              lockedStorage.write(operation);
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
              setPendingDecision(operation);
            }
          }

          try {
            const response = await onResolveDispute(
              requestOrderId,
              operation.payload,
            );

            // Chỉ xóa record đúng identity bên trong critical section khi request của chính mình thành công.
            lockedStorage.removeIfMatch(operation);
            postDisputeSyncMessage(
              requestUserId,
              requestOrderId,
              requestDisputedAtMs,
              { type: "decision-recorded", senderTabId },
            );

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

            setResolutionFeedback(requestInspectionDisposition
              ? { tone: "info", message: "Đã ghi nhận kết luận khảo sát. Chờ xác minh hoàn tiền và giải ngân." }
              : buildFeedbackForResponseState(response.state));
            setConfirming(false);
            setNote("");
            setRefundAmountVnd("");
            setInspectionDisposition("");
            setPendingDecision(null);
            setExternalNotice("");
          } catch (submitError) {
            // Chỉ xóa nếu đây là request mới thất bại validation chắc chắn (chưa từng timeout trước đó).
            // Retry từ existingOnDisk tuyệt đối KHÔNG xóa pending decision dù BE trả 400/422.
            const canClearNewValidationFailure =
              isNewRequest && isDeterministicValidationRejection(submitError);

            if (canClearNewValidationFailure) {
              lockedStorage.removeIfMatch(operation);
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
            if (canClearNewValidationFailure) {
              setPendingDecision(null);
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
        if (lockOutcome.reason === "web_locks_unavailable") {
          setStorageError(WEB_LOCKS_UNAVAILABLE_MESSAGE);
        } else {
          setActionError(
            "Đang có thao tác xử lý khiếu nại cho đơn hàng này ở tab khác. Vui lòng chờ.",
          );
        }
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
    isInspectionDispute,
    hasInspectionReport,
    inspectionDisposition,
    setInspectionDisposition,
    note,
    setNote,
    confirming,
    setConfirming,
    resolutionFeedback,
    setResolutionFeedback,
    actionError,
    setActionError,
    storageError,
    serverUpdateNotice,
    hasUnverifiedServerChange,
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
