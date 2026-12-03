import { REFUND_AMOUNT_VND_PATTERN } from "./dispute-utils";
import type { DisputeAction, ResolveDisputePayload } from "./types";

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
  | { acquired: false };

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
    typeof rawPayload.resolutionNote !== "string" ||
    !rawPayload.resolutionNote.trim()
  ) {
    throw new Error("Payload yêu cầu khiếu nại đã lưu không hợp lệ.");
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

  if (
    rawPayload.idempotencyKey !== undefined &&
    (typeof rawPayload.idempotencyKey !== "string" ||
      !rawPayload.idempotencyKey.trim())
  ) {
    throw new Error("Mã idempotencyKey đã lưu không hợp lệ.");
  }

  const payload: ResolveDisputePayload = {
    action,
    resolutionNote: rawPayload.resolutionNote,
    ...(typeof rawPayload.refundAmountVnd === "string"
      ? { refundAmountVnd: rawPayload.refundAmountVnd }
      : {}),
    ...(typeof rawPayload.idempotencyKey === "string"
      ? { idempotencyKey: rawPayload.idempotencyKey }
      : {}),
  };

  return {
    userId: expected.userId,
    orderId: expected.orderId,
    disputedAtMs: expected.disputedAtMs,
    baseResolutionId: record.baseResolutionId as string | null,
    fingerprint: record.fingerprint,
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

export function writePendingDecision(decision: PendingDecision): void {
  const storageKey = getDisputePendingStorageKey(
    decision.userId,
    decision.orderId,
    decision.disputedAtMs,
  );
  window.localStorage.setItem(storageKey, JSON.stringify(decision));
}

export function removePendingDecision(
  userId: string,
  orderId: string,
  disputedAtMs: number,
): void {
  if (typeof window === "undefined") return;
  try {
    const storageKey = getDisputePendingStorageKey(
      userId,
      orderId,
      disputedAtMs,
    );
    window.localStorage.removeItem(storageKey);
  } catch {
    // Bỏ qua nếu bộ nhớ trình duyệt không khả dụng khi dọn dẹp.
  }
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
  operation: () => Promise<T>,
): Promise<LockOutcome<T>> {
  const lockName = getDisputeLockName(userId, orderId, disputedAtMs);
  if (inProcessLocks.has(lockName)) {
    return { acquired: false };
  }

  inProcessLocks.add(lockName);
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.locks &&
      typeof navigator.locks.request === "function"
    ) {
      return await navigator.locks.request(
        lockName,
        { mode: "exclusive", ifAvailable: true },
        async (lock) => {
          if (!lock) {
            return { acquired: false };
          }
          const value = await operation();
          return { acquired: true, value };
        },
      );
    }

    // Fallback khi trình duyệt không hỗ trợ Web Locks: giữ khóa trong tab hiện tại
    // kết hợp đọc lại localStorage trong critical section trước khi ghi.
    const value = await operation();
    return { acquired: true, value };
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
