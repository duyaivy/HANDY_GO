import {
  buildDecisionFingerprint,
  isCompletedOrderDispute,
  MAX_IDEMPOTENCY_KEY_LENGTH,
  MAX_RESOLUTION_NOTE_LENGTH,
  MIN_RESOLUTION_NOTE_LENGTH,
  REFUND_AMOUNT_VND_PATTERN,
} from "./dispute-utils";
import type { DisputeAction, InspectionDisposition, ResolveDisputePayload } from "./types";

export type PendingDecision = {
  userId: string;
  orderId: string;
  disputedAtMs: number;
  baseResolutionId: string | null;
  fingerprint: string;
  payload: ResolveDisputePayload;
};

export type PendingReadResult = {
  pending: PendingDecision | null;
  storageError: string;
};

export type DisputeSyncMessage = {
  type: "pending-updated" | "pending-cleared" | "decision-recorded";
  senderTabId: string;
};

export type LockOutcome<T> =
  | { acquired: true; value: T }
  | {
      acquired: false;
      reason: "web_locks_unavailable" | "lock_busy";
    };

const COMPLETED_ACTIONS_REQUIRING_IDEMPOTENCY = new Set<DisputeAction>([
  "dismiss",
  "rework",
  "refund",
]);

const VALID_ACTIONS = new Set<DisputeAction>([
  "dismiss",
  "rework",
  "refund",
  "resume_previous_state",
  "cancel",
  "complete",
]);

const inProcessLocks = new Set<string>();

export const STORAGE_READ_ERROR_MESSAGE =
  "Không thể đọc trạng thái yêu cầu đang chờ từ trình duyệt. Vui lòng kiểm tra lại quyết định trước khi thao tác tiếp.";

export const WEB_LOCKS_UNAVAILABLE_MESSAGE =
  "Trình duyệt không hỗ trợ Web Locks API để khóa xử lý an toàn giữa các tab. Không thể gửi quyết định.";

export function isWebLocksAvailable(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.locks && typeof navigator.locks.request === "function")
  );
}

export function requiresIdempotencyKey(
  action: DisputeAction,
  previousStatus?: string | null,
): boolean {
  return (
    isCompletedOrderDispute(previousStatus) ||
    COMPLETED_ACTIONS_REQUIRING_IDEMPOTENCY.has(action)
  );
}

export function toDisputedAtMs(disputedAt?: string | null): number | null {
  const parsed = Date.parse(disputedAt ?? "");
  return Number.isFinite(parsed) ? parsed : null;
}

export function getDisputePendingStorageKey(
  userId: string,
  orderId: string,
  disputedAtMs: number,
): string {
  return `handygo:dispute-pending:${encodeURIComponent(userId)}:${encodeURIComponent(orderId)}:${disputedAtMs}:v1`;
}

export function getDisputeLockName(
  userId: string,
  orderId: string,
  disputedAtMs: number,
): string {
  return `handygo:dispute-resolve:${encodeURIComponent(userId)}:${encodeURIComponent(orderId)}:${disputedAtMs}`;
}

export function getDisputeSyncChannelName(
  userId: string,
  orderId: string,
  disputedAtMs: number,
): string {
  return `handygo:dispute-sync:${encodeURIComponent(userId)}:${encodeURIComponent(orderId)}:${disputedAtMs}`;
}

export function isSamePendingOperation(
  stored: PendingDecision,
  expected: Pick<
    PendingDecision,
    "userId" | "orderId" | "disputedAtMs" | "fingerprint" | "payload"
  >,
): boolean {
  return (
    stored.userId === expected.userId &&
    stored.orderId === expected.orderId &&
    stored.disputedAtMs === expected.disputedAtMs &&
    stored.fingerprint === expected.fingerprint &&
    stored.payload.action === expected.payload.action &&
    stored.payload.resolutionNote === expected.payload.resolutionNote &&
    stored.payload.inspectionDisposition === expected.payload.inspectionDisposition &&
    (stored.payload.refundAmountVnd ?? null) ===
      (expected.payload.refundAmountVnd ?? null) &&
    (stored.payload.idempotencyKey ?? null) ===
      (expected.payload.idempotencyKey ?? null)
  );
}

export function parsePendingDecision(
  raw: string,
  expected: {
    userId: string;
    orderId: string;
    disputedAtMs: number;
  },
): PendingDecision {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Dữ liệu yêu cầu khiếu nại đã lưu không hợp lệ.");
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.userId !== expected.userId ||
    record.orderId !== expected.orderId ||
    record.disputedAtMs !== expected.disputedAtMs ||
    (record.baseResolutionId !== null &&
      (typeof record.baseResolutionId !== "string" ||
        !record.baseResolutionId)) ||
    typeof record.fingerprint !== "string" ||
    !record.fingerprint ||
    !record.payload ||
    typeof record.payload !== "object" ||
    Array.isArray(record.payload)
  ) {
    throw new Error("Dữ liệu yêu cầu khiếu nại đã lưu không hợp lệ.");
  }

  const rawPayload = record.payload as Record<string, unknown>;
  const action = rawPayload.action as DisputeAction;
  if (
    !VALID_ACTIONS.has(action) ||
    typeof rawPayload.resolutionNote !== "string"
  ) {
    throw new Error("Payload yêu cầu khiếu nại đã lưu không hợp lệ.");
  }

  const trimmedNote = rawPayload.resolutionNote.trim();
  if (
    rawPayload.resolutionNote !== trimmedNote ||
    trimmedNote.length < MIN_RESOLUTION_NOTE_LENGTH ||
    trimmedNote.length > MAX_RESOLUTION_NOTE_LENGTH
  ) {
    throw new Error("Lý do quyết định đã lưu không hợp lệ.");
  }

  if (action === "refund") {
    if (
      typeof rawPayload.refundAmountVnd !== "string" ||
      !REFUND_AMOUNT_VND_PATTERN.test(rawPayload.refundAmountVnd)
    ) {
      throw new Error("Số tiền hoàn tiền đã lưu không hợp lệ.");
    }
  } else if (rawPayload.refundAmountVnd !== undefined) {
    throw new Error("Payload không hợp lệ với phương án đã lưu.");
  }

  const inspectionDisposition = rawPayload.inspectionDisposition;
  if (inspectionDisposition !== undefined &&
      (action !== "cancel" || (inspectionDisposition !== "valid_inspection_fee" && inspectionDisposition !== "no_inspection_fee"))) {
    throw new Error("Kết luận phí khảo sát đã lưu không hợp lệ.");
  }

  const needsIdempotencyKey =
    COMPLETED_ACTIONS_REQUIRING_IDEMPOTENCY.has(action);
  if (needsIdempotencyKey) {
    if (
      typeof rawPayload.idempotencyKey !== "string" ||
      !rawPayload.idempotencyKey.trim() ||
      rawPayload.idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
    ) {
      throw new Error("Thiếu mã idempotencyKey cho quyết định đã lưu.");
    }
  } else if (
    rawPayload.idempotencyKey !== undefined &&
    (typeof rawPayload.idempotencyKey !== "string" ||
      !rawPayload.idempotencyKey.trim() ||
      rawPayload.idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH)
  ) {
    throw new Error("Mã idempotencyKey đã lưu không hợp lệ.");
  }

  const refundAmountVnd =
    typeof rawPayload.refundAmountVnd === "string"
      ? rawPayload.refundAmountVnd
      : undefined;
  const expectedFingerprint = buildDecisionFingerprint({
    orderId: expected.orderId,
    disputedAtMs: expected.disputedAtMs,
    action,
    resolutionNote: trimmedNote,
    refundAmountVnd: refundAmountVnd ?? null,
    inspectionDisposition: inspectionDisposition as InspectionDisposition | undefined,
  });

  if (record.fingerprint !== expectedFingerprint) {
    throw new Error("Dữ liệu fingerprint không khớp với payload đã lưu.");
  }

  const payload: ResolveDisputePayload = {
    action,
    resolutionNote: trimmedNote,
    ...(refundAmountVnd !== undefined ? { refundAmountVnd } : {}),
    ...(inspectionDisposition !== undefined ? { inspectionDisposition: inspectionDisposition as InspectionDisposition } : {}),
    ...(typeof rawPayload.idempotencyKey === "string"
      ? { idempotencyKey: rawPayload.idempotencyKey.trim() }
      : {}),
  };

  return {
    userId: expected.userId,
    orderId: expected.orderId,
    disputedAtMs: expected.disputedAtMs,
    baseResolutionId: record.baseResolutionId as string | null,
    fingerprint: expectedFingerprint,
    payload,
  };
}

export function readPendingDecision(
  userId: string,
  orderId: string,
  disputedAtMs: number,
): PendingDecision | null {
  const storageKey = getDisputePendingStorageKey(userId, orderId, disputedAtMs);
  const raw = window.localStorage.getItem(storageKey);
  if (raw === null) return null;
  if (!raw.trim()) {
    throw new Error("Dữ liệu yêu cầu đang chờ trống hoặc bị hỏng.");
  }
  return parsePendingDecision(raw, { userId, orderId, disputedAtMs });
}

export function readInitialPendingDecision(options: {
  hasDispute: boolean;
  userId?: string | null;
  orderId?: string | null;
  disputedAtMs: number | null;
}): PendingReadResult {
  if (!options.hasDispute || typeof window === "undefined") {
    return { pending: null, storageError: "" };
  }

  if (!isWebLocksAvailable()) {
    return { pending: null, storageError: WEB_LOCKS_UNAVAILABLE_MESSAGE };
  }

  if (!options.userId) {
    return {
      pending: null,
      storageError:
        "Không xác định được tài khoản quản trị viên hiện tại. Không thể gửi quyết định.",
    };
  }

  if (!options.orderId || options.disputedAtMs === null) {
    return {
      pending: null,
      storageError:
        "Không xác định được chu kỳ khiếu nại hiện tại. Vui lòng tải lại dữ liệu trước khi thao tác.",
    };
  }

  try {
    const saved = readPendingDecision(
      options.userId,
      options.orderId,
      options.disputedAtMs,
    );
    return { pending: saved, storageError: "" };
  } catch {
    // Fail closed: không xóa dữ liệu hỏng vì có thể là operation chưa rõ outcome.
    return { pending: null, storageError: STORAGE_READ_ERROR_MESSAGE };
  }
}

export interface LockedPendingStorageContext {
  read: () => PendingDecision | null;
  write: (decision: PendingDecision) => void;
  removeIfMatch: (expected: PendingDecision) => boolean;
}

export function postDisputeSyncMessage(
  userId: string,
  orderId: string,
  disputedAtMs: number,
  message: DisputeSyncMessage,
): void {
  if (typeof BroadcastChannel === "undefined") return;
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(
      getDisputeSyncChannelName(userId, orderId, disputedAtMs),
    );
    channel.postMessage(message);
  } catch {
    // Bỏ qua lỗi BroadcastChannel nếu môi trường không hỗ trợ đầy đủ.
  } finally {
    channel?.close();
  }
}

export async function withDisputeSubmitLock<T>(
  userId: string,
  orderId: string,
  disputedAtMs: number,
  operation: (storage: LockedPendingStorageContext) => Promise<T>,
): Promise<LockOutcome<T>> {
  if (!isWebLocksAvailable()) {
    return { acquired: false, reason: "web_locks_unavailable" };
  }

  const lockName = getDisputeLockName(userId, orderId, disputedAtMs);
  if (inProcessLocks.has(lockName)) {
    return { acquired: false, reason: "lock_busy" };
  }

  inProcessLocks.add(lockName);
  try {
    return await navigator.locks.request(
      lockName,
      { mode: "exclusive", ifAvailable: true },
      async (lock) => {
        if (!lock) {
          return { acquired: false, reason: "lock_busy" } as const;
        }

        const storageKey = getDisputePendingStorageKey(
          userId,
          orderId,
          disputedAtMs,
        );
        const lockedContext: LockedPendingStorageContext = {
          read: () => readPendingDecision(userId, orderId, disputedAtMs),
          write: (decision) => {
            if (
              decision.userId !== userId ||
              decision.orderId !== orderId ||
              decision.disputedAtMs !== disputedAtMs
            ) {
              throw new Error("Ngữ cảnh lưu trữ không khớp với khóa hiện tại.");
            }
            const existing = readPendingDecision(userId, orderId, disputedAtMs);
            if (existing && !isSamePendingOperation(existing, decision)) {
              throw new Error(
                "Đã tồn tại yêu cầu đang chờ khác cho khiếu nại này.",
              );
            }
            window.localStorage.setItem(storageKey, JSON.stringify(decision));
          },
          removeIfMatch: (expected) => {
            try {
              const current = readPendingDecision(
                userId,
                orderId,
                disputedAtMs,
              );
              if (!current || !isSamePendingOperation(current, expected)) {
                return false;
              }
              window.localStorage.removeItem(storageKey);
              return true;
            } catch {
              return false;
            }
          },
        };

        const value = await operation(lockedContext);
        return { acquired: true, value } as const;
      },
    );
  } finally {
    inProcessLocks.delete(lockName);
  }
}

export function clearAllPendingDisputeStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("handygo:dispute-pending:")) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Bỏ qua nếu môi trường test không cung cấp localStorage.
  }
}
