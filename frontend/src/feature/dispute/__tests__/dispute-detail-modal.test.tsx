import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "@/shared/api/http";

import DisputeDetailModal, {
  clearPendingDisputeDecisions,
} from "../components/dispute-detail-modal";
import {
  getDisputePendingStorageKey,
  STORAGE_READ_ERROR_MESSAGE,
  toDisputedAtMs,
  WEB_LOCKS_UNAVAILABLE_MESSAGE,
  withDisputeSubmitLock,
} from "../dispute-pending-storage";
import { buildDecisionFingerprint } from "../dispute-utils";
import type { AdminDisputeItem, DisputeOrderDetail } from "../types";

let currentAuthUserId = "admin-1";

vi.mock("@/feature/auth/component/auth-session", () => ({
  useAuthUser: () => ({ id: currentAuthUserId }),
}));

const mockResolutionQuery = {
  data: undefined as
    | {
        resolutionId: string;
        orderId: string;
        state: string;
      }
    | undefined,
  isSuccess: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
};

const mockResolutionById = new Map<
  string,
  {
    data:
      | {
          resolutionId: string;
          orderId: string;
          state: string;
          resolutionNote?: string | null;
          refundAmountVnd?: string | null;
        }
      | undefined;
    isSuccess: boolean;
    isError: boolean;
    isFetching: boolean;
  }
>();
const mockUseDisputeResolutionQuery = vi.fn(
  (resolutionId?: string, options?: { pollWhilePending?: boolean }) => {
    void options;
    const override = resolutionId
      ? mockResolutionById.get(resolutionId)
      : undefined;
    return {
      ...(override ?? mockResolutionQuery),
      refetch: mockResolutionQuery.refetch,
    };
  },
);

vi.mock("../hooks/use-disputes", () => ({
  useDisputeResolutionQuery: (
    resolutionId?: string,
    options?: { pollWhilePending?: boolean },
  ) => mockUseDisputeResolutionQuery(resolutionId, options),
}));

vi.mock("@/feature/users/hooks/use-users", () => ({
  useUserDetailQuery: () => ({
    data: undefined,
    isPending: false,
  }),
}));

const baseDispute: AdminDisputeItem = {
  orderId: "11111111-1111-4111-8111-111111111111",
  orderCode: "ORD-20261130-XYZ1",
  status: "disputed",
  disputePreviousStatus: "completed",
  customerUserId: "22222222-2222-4222-8222-222222222222",
  workerUserId: "33333333-3333-4333-8333-333333333333",
  customer: {
    id: "22222222-2222-4222-8222-222222222222",
    fullName: "Lê Thị A",
  },
  worker: {
    id: "33333333-3333-4333-8333-333333333333",
    fullName: "Phạm Văn B",
  },
  serviceId: "44444444-4444-4444-8444-444444444444",
  agreedPrice: "400000",
  currency: "VND",
  disputeReason: "Thiết bị vẫn lỗi sau khi sửa",
  disputeCategory: "incomplete_work",
  disputedAt: "2026-11-30T09:00:00.000Z",
  completedAt: "2026-11-29T09:00:00.000Z",
  resolution: null,
  evidences: [],
  createdAt: "2026-11-28T09:00:00.000Z",
};

const baseDetail: DisputeOrderDetail = {
  id: baseDispute.orderId,
  orderCode: baseDispute.orderCode,
  serviceRequestId: "55555555-5555-4555-8555-555555555555",
  bookingProposalId: "66666666-6666-4666-8666-666666666666",
  customerUserId: baseDispute.customerUserId,
  workerUserId: baseDispute.workerUserId,
  serviceId: baseDispute.serviceId,
  selectionSource: "bid",
  agreedPrice: baseDispute.agreedPrice,
  agreedScope: "Sửa chữa thiết bị",
  addressText: "Đà Nẵng",
  latitude: 16.0544,
  longitude: 108.2022,
  status: "disputed",
  paymentState: "paid",
  disputedAt: baseDispute.disputedAt,
  disputeReason: baseDispute.disputeReason,
  disputeCategory: baseDispute.disputeCategory,
  disputePreviousStatus: "completed",
  completedAt: baseDispute.completedAt,
  statusHistory: [],
  evidences: [],
  createdAt: baseDispute.createdAt,
  updatedAt: "2026-11-30T09:00:00.000Z",
};

function installMockWebLocks() {
  const activeLocks = new Set<string>();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: async (
        name: string,
        _options: unknown,
        callback: (lock: { name: string } | null) => Promise<unknown>,
      ) => {
        if (activeLocks.has(name)) {
          return callback(null);
        }
        activeLocks.add(name);
        try {
          return await callback({ name });
        } finally {
          activeLocks.delete(name);
        }
      },
    },
  });
}

describe("DisputeDetailModal", () => {
  beforeEach(() => {
    currentAuthUserId = "admin-1";
    installMockWebLocks();
    clearPendingDisputeDecisions();
    mockResolutionById.clear();
    mockUseDisputeResolutionQuery.mockClear();
    mockResolutionQuery.data = undefined;
    mockResolutionQuery.isSuccess = false;
    mockResolutionQuery.isError = false;
    mockResolutionQuery.isFetching = false;
    mockResolutionQuery.refetch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearPendingDisputeDecisions();
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });
  });

  it("shows completed-order dispute options and submits refund with idempotencyKey", async () => {
    const onResolve = vi.fn().mockResolvedValue({
      ...baseDetail,
      resolutionId: "res-123",
      state: "refund_pending",
      refundAmountVnd: "200000",
    });

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(screen.getByText("Bác bỏ khiếu nại")).toBeInTheDocument();
    expect(screen.getByText("Yêu cầu thợ làm lại")).toBeInTheDocument();
    expect(screen.getByText("Hoàn tiền cho khách hàng")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });

    const noteInput = screen.getByLabelText(/Lý do đưa ra quyết định/i);
    fireEvent.change(noteInput, {
      target: { value: "Hoàn 50% do thợ chưa xử lý triệt để sự cố" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(1);
    });

    const [orderIdArg, payloadArg] = onResolve.mock.calls[0];
    expect(orderIdArg).toBe(baseDispute.orderId);
    expect(payloadArg.action).toBe("refund");
    expect(payloadArg.refundAmountVnd).toBe("200000");
    expect(payloadArg.resolutionNote).toBe(
      "Hoàn 50% do thợ chưa xử lý triệt để sự cố",
    );
    expect(payloadArg.idempotencyKey).toBeTruthy();

    expect(
      await screen.findByText(
        "Đã ghi nhận quyết định hoàn tiền. Đang chờ dịch vụ Thanh toán xác nhận.",
      ),
    ).toBeInTheDocument();
  });

  it("shows pre-completion dispute options and blocks cancel on warranty cycle", () => {
    const warrantyDetail: DisputeOrderDetail = {
      ...baseDetail,
      disputePreviousStatus: "in_progress",
      firstCompletedAt: "2026-11-28T12:00:00.000Z",
    };

    render(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          disputePreviousStatus: "in_progress",
        }}
        detail={warrantyDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Khôi phục trạng thái trước tranh chấp"),
    ).toBeInTheDocument();
    expect(screen.getByText("Hủy đơn hàng")).toBeInTheDocument();
    expect(screen.getByText("Hoàn thành đơn hàng")).toBeInTheDocument();
    expect(screen.queryByText("Bác bỏ khiếu nại")).not.toBeInTheDocument();

    const cancelRadio = screen.getByRole("radio", { name: /Hủy đơn hàng/i });
    expect(cancelRadio).toBeDisabled();
  });

  it("keeps same idempotencyKey on timeout retry and locks payload mutation until discarded after verification", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Request timeout"))
      .mockResolvedValueOnce({
        ...baseDetail,
        resolutionId: "res-retry-1",
        state: "refund_pending",
        refundAmountVnd: "200000",
      });

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Hoàn tiền một phần cho khách hàng" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(1);
    });
    const firstKey = onResolve.mock.calls[0][1].idempotencyKey;
    expect(firstKey).toBeTruthy();

    expect(await screen.findByText("Request timeout")).toBeInTheDocument();

    // Changing payload locks submit until user restores or explicitly discards after verification.
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "250000" },
    });
    expect(
      screen.getByText(
        "Không thể gửi nội dung khác khi yêu cầu trước chưa được xác nhận.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Khôi phục nội dung đã gửi" }),
    );
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeEnabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(2);
    });
    expect(onResolve.mock.calls[1][1]).toEqual(onResolve.mock.calls[0][1]);
    expect(onResolve.mock.calls[1][1].idempotencyKey).toBe(firstKey);
  });

  it("clears pending banner and disables resolution when refetch shows backend committed after timeout", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Gateway timeout"));

    const { rerender } = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Bác bỏ khiếu nại/i));
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Đã đối chiếu bằng chứng hoàn tất" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).toBeInTheDocument();

    // First GET after timeout still sees resolution: null (in-flight on BE); pending stays locked.
    rerender(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );
    expect(
      screen.getByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Hủy yêu cầu cũ, nhập quyết định mới",
      }),
    ).not.toBeInTheDocument();

    // Late commit or external resolution appears on subsequent refetch:
    // MUST preserve pending decision in localStorage & lock creating any new operation.
    rerender(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={{
          ...baseDetail,
          status: "completed",
        }}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={false}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    const disputedAtMs = toDisputedAtMs(baseDispute.disputedAt)!;
    const storageKey = getDisputePendingStorageKey(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
    );
    expect(window.localStorage.getItem(storageKey)).not.toBeNull();
    expect(
      screen.getByText(
        /Hệ thống đã ghi nhận thay đổi trạng thái hoặc quyết định mới/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
  });

  it("keeps pending decision locked even if retry receives 400 validation error after earlier timeout", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Gateway timeout"))
      .mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: { message: "Hạn mức thay đổi trên backend" },
        }),
      );

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Hoàn tiền thử thách retry 400" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(await screen.findByText("Gateway timeout")).toBeInTheDocument();

    // Retry existingOnDisk receives 400: must NOT clear pending decision!
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText("Hạn mức thay đổi trên backend"),
    ).toBeInTheDocument();

    const disputedAtMs = toDisputedAtMs(baseDispute.disputedAt)!;
    const storageKey = getDisputePendingStorageKey(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
    );
    expect(window.localStorage.getItem(storageKey)).not.toBeNull();
    expect(
      screen.getByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).toBeInTheDocument();
  });

  it("blocks creating a new operation when another admin sets needs_review while old request outcome is unverified", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Request timeout"));

    mockResolutionById.set("res-admin-b-needs-review", {
      data: {
        resolutionId: "res-admin-b-needs-review",
        orderId: baseDispute.orderId,
        state: "needs_review",
        resolutionNote: "Admin B tạo needs_review",
        refundAmountVnd: "150000",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    const { rerender } = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Yêu cầu cũ của Admin A bị timeout" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(await screen.findByText("Request timeout")).toBeInTheDocument();

    // Server now reports needs_review from Admin B (new resolutionId).
    // Old pending key MUST remain in localStorage and MUST NOT unlock creating a new operation!
    rerender(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: {
            resolutionId: "res-admin-b-needs-review",
            orderId: baseDispute.orderId,
            action: "refund",
            state: "needs_review",
            resolutionNote: "Admin B tạo needs_review",
            refundAmountVnd: "150000",
          },
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    const disputedAtMs = toDisputedAtMs(baseDispute.disputedAt)!;
    const storageKey = getDisputePendingStorageKey(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
    );
    expect(window.localStorage.getItem(storageKey)).not.toBeNull();
    expect(
      screen.getByText(
        /Hệ thống đã ghi nhận thay đổi trạng thái hoặc quyết định mới/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
  });

  it("clears pending lock on deterministic 400 error and never allows discarding after ambiguous timeout when GET sees null", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: { message: "Số tiền hoàn vượt mức cho phép" },
        }),
      )
      .mockRejectedValueOnce(new Error("Temporary network failure"));

    const { rerender } = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "300000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Thử hoàn tiền mức 300000 VND" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText("Số tiền hoàn vượt mức cho phép"),
    ).toBeInTheDocument();
    // Deterministic 400 validation error unlocks editing immediately.
    expect(
      screen.queryByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "150000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText("Temporary network failure"),
    ).toBeInTheDocument();

    // Even when GET returns resolution: null + ready, pending decision must NOT be discardable.
    rerender(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(
      screen.queryByRole("button", {
        name: "Hủy yêu cầu cũ, nhập quyết định mới",
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Bác bỏ khiếu nại/i));
    expect(
      screen.getByText(
        "Không thể gửi nội dung khác khi yêu cầu trước chưa được xác nhận.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeDisabled();
  });

  it("ignores stale pending decision from a previous dispute cycle with different disputedAt", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        ...baseDetail,
        status: "in_progress",
      });

    const { unmount } = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Bác bỏ khiếu nại/i));
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Quyết định vòng tranh chấp cũ" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(await screen.findByText("Network error")).toBeInTheDocument();
    unmount();

    const nextCycleDisputedAt = "2026-12-01T10:00:00.000Z";
    render(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          disputedAt: nextCycleDisputedAt,
        }}
        detail={{
          ...baseDetail,
          disputedAt: nextCycleDisputedAt,
        }}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(
      screen.queryByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Lý do đưa ra quyết định/i)).toHaveValue("");
  });

  it("switches to newer backend resolution when another admin supersedes needs_review", async () => {
    const onResolve = vi.fn().mockResolvedValue({
      ...baseDetail,
      resolutionId: "res-local-1",
      state: "needs_review",
      refundAmountVnd: "200000",
    });

    mockResolutionById.set("res-local-1", {
      data: {
        resolutionId: "res-local-1",
        orderId: baseDispute.orderId,
        state: "needs_review",
        resolutionNote: "Quyết định cũ của admin A",
        refundAmountVnd: "200000",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });
    mockResolutionById.set("res-admin-b-2", {
      data: {
        resolutionId: "res-admin-b-2",
        orderId: baseDispute.orderId,
        state: "refund_pending",
        resolutionNote: "Admin B đã thay thế quyết định",
        refundAmountVnd: "150000",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    const { rerender } = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Quyết định cũ của admin A" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(mockUseDisputeResolutionQuery).toHaveBeenLastCalledWith(
        "res-local-1",
        { pollWhilePending: false },
      );
    });

    // Simulate another admin superseding res-local-1 with res-admin-b-2 on BE.
    rerender(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: {
            resolutionId: "res-admin-b-2",
            orderId: baseDispute.orderId,
            action: "refund",
            state: "refund_pending",
            resolutionNote: "Admin B đã thay thế quyết định",
            refundAmountVnd: "150000",
          },
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    await waitFor(() => {
      expect(mockUseDisputeResolutionQuery).toHaveBeenLastCalledWith(
        "res-admin-b-2",
        { pollWhilePending: true },
      );
    });
    expect(
      screen.getAllByText("Admin B đã thay thế quyết định").length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
  });

  it("uses submittedResolution temporarily when replacing needs_review until server syncs", async () => {
    const oldResolution = {
      resolutionId: "res-old",
      orderId: baseDispute.orderId,
      action: "refund",
      state: "needs_review" as const,
      resolutionNote: "Lỗi thanh toán lần 1",
      refundAmountVnd: "100000",
    };
    const onResolve = vi.fn().mockResolvedValue({
      ...baseDetail,
      resolutionId: "res-new",
      state: "refund_pending",
      refundAmountVnd: "150000",
    });

    mockResolutionById.set("res-old", {
      data: {
        resolutionId: "res-old",
        orderId: baseDispute.orderId,
        state: "needs_review",
        resolutionNote: "Lỗi thanh toán lần 1",
        refundAmountVnd: "100000",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });
    mockResolutionById.set("res-new", {
      data: {
        resolutionId: "res-new",
        orderId: baseDispute.orderId,
        state: "refund_pending",
        resolutionNote: "Thay thế quyết định hoàn 150000",
        refundAmountVnd: "150000",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    const { rerender } = render(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: oldResolution,
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "150000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Thay thế quyết định hoàn 150000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    // While parent dispute.resolution still temporarily holds res-old, fallback keeps res-new active.
    await waitFor(() => {
      expect(mockUseDisputeResolutionQuery).toHaveBeenLastCalledWith(
        "res-new",
        { pollWhilePending: true },
      );
    });
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();

    // Server refetch catches up with res-new.
    rerender(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: {
            resolutionId: "res-new",
            orderId: baseDispute.orderId,
            action: "refund",
            state: "refund_pending",
            resolutionNote: "Thay thế quyết định hoàn 150000",
            refundAmountVnd: "150000",
          },
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(mockUseDisputeResolutionQuery).toHaveBeenLastCalledWith("res-new", {
      pollWhilePending: true,
    });
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
  });

  it("auto-refetches via onRetry when resolution is superseded and refreshes both sources on Kiểm tra tiến trình", async () => {
    const onRetry = vi.fn();
    mockResolutionById.set("res-superseded", {
      data: {
        resolutionId: "res-superseded",
        orderId: baseDispute.orderId,
        state: "superseded",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    const { rerender } = render(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: {
            resolutionId: "res-superseded",
            orderId: baseDispute.orderId,
            action: "refund",
            state: "needs_review",
          },
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={onRetry}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(/Quyết định trước đã bị thay thế ở phiên xử lý khác/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();

    // When backend resolution is active (needs_review), clicking Kiểm tra tiến trình refreshes both.
    mockResolutionById.set("res-active-2", {
      data: {
        resolutionId: "res-active-2",
        orderId: baseDispute.orderId,
        state: "needs_review",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });
    rerender(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          resolution: {
            resolutionId: "res-active-2",
            orderId: baseDispute.orderId,
            action: "refund",
            state: "needs_review",
          },
        }}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={onRetry}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Kiểm tra tiến trình/i }),
    );
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(mockResolutionQuery.refetch).toHaveBeenCalledTimes(1);
  });

  it("auto-refetches via onRetry when refund_pending settles to terminal state", async () => {
    const onRetry = vi.fn();
    mockResolutionById.set("res-poll-1", {
      data: {
        resolutionId: "res-poll-1",
        orderId: baseDispute.orderId,
        state: "refund_pending",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    const disputeWithPending = {
      ...baseDispute,
      resolution: {
        resolutionId: "res-poll-1",
        orderId: baseDispute.orderId,
        action: "refund",
        state: "refund_pending" as const,
      },
    };

    const { rerender } = render(
      <DisputeDetailModal
        dispute={disputeWithPending}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={onRetry}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    expect(mockUseDisputeResolutionQuery).toHaveBeenLastCalledWith(
      "res-poll-1",
      { pollWhilePending: true },
    );

    mockResolutionById.set("res-poll-1", {
      data: {
        resolutionId: "res-poll-1",
        orderId: baseDispute.orderId,
        state: "completed",
      },
      isSuccess: true,
      isError: false,
      isFetching: false,
    });

    rerender(
      <DisputeDetailModal
        dispute={disputeWithPending}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={onRetry}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });

  it("validates 19-digit refund amounts exceeding MAX_SAFE_INTEGER precisely", () => {
    const largePriceDispute = {
      ...baseDispute,
      agreedPrice: "9007199254740993",
    };
    const largePriceDetail = {
      ...baseDetail,
      agreedPrice: "9007199254740993",
    };

    render(
      <DisputeDetailModal
        dispute={largePriceDispute}
        detail={largePriceDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Hoàn tiền đơn hàng giá trị lớn chính xác" },
    });

    const amountInput = screen.getByRole("textbox", { name: /Số tiền hoàn/i });
    fireEvent.change(amountInput, {
      target: { value: "9007199254740994" },
    });

    expect(
      screen.getByText("Số tiền hoàn không được vượt quá giá trị đơn hàng."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeDisabled();

    fireEvent.change(amountInput, {
      target: { value: "9007199254740993" },
    });
    expect(
      screen.queryByText("Số tiền hoàn không được vượt quá giá trị đơn hàng."),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/9\.007\.199\.254\.740\.993/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeEnabled();
  });

  it("persists pending decision across reload, isolates by user/order/cycle, and retries with exact key", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(new Error("Request timeout"))
      .mockResolvedValueOnce({
        ...baseDetail,
        resolutionId: "res-reloaded-1",
        state: "refund_pending",
        refundAmountVnd: "180000",
      });

    const firstRender = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "180000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Lưu nháp bền vững qua reload" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(await screen.findByText("Request timeout")).toBeInTheDocument();
    const originalKey = onResolve.mock.calls[0][1].idempotencyKey;
    firstRender.unmount();

    // Another user must NOT see admin-1's pending decision.
    currentAuthUserId = "admin-2";
    const otherUserRender = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );
    expect(
      screen.queryByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).not.toBeInTheDocument();
    otherUserRender.unmount();

    // Switching back to admin-1 restores pending decision & key after simulated reload.
    currentAuthUserId = "admin-1";
    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(
      screen.getByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Số tiền hoàn/i })).toHaveValue(
      "180000",
    );
    expect(screen.getByLabelText(/Lý do đưa ra quyết định/i)).toHaveValue(
      "Lưu nháp bền vững qua reload",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(2);
    });
    expect(onResolve.mock.calls[1][1].idempotencyKey).toBe(originalKey);
  });

  it("blocks concurrent multi-tab submit when Web Lock is held by another tab", async () => {
    const requestMock = vi.fn(
      async (
        _name: string,
        _options: unknown,
        callback: (lock: unknown) => Promise<unknown>,
      ) => callback(null),
    );
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: requestMock },
    });

    const onResolve = vi.fn();

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Thử gửi song song từ hai tab" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText(
        "Đang có thao tác xử lý khiếu nại cho đơn hàng này ở tab khác. Vui lòng chờ.",
      ),
    ).toBeInTheDocument();
    expect(onResolve).not.toHaveBeenCalled();

    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });
  });

  it("fails closed on corrupted storage without deleting it and when setItem throws", async () => {
    const disputedAtMs = toDisputedAtMs(baseDispute.disputedAt)!;
    const storageKey = getDisputePendingStorageKey(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
    );
    const corruptedValue = "{corrupted-json";
    window.localStorage.setItem(storageKey, corruptedValue);

    const onResolve = vi.fn();
    const firstRender = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(
      screen.getByText(/Không thể đọc trạng thái yêu cầu đang chờ/i),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(storageKey)).toBe(corruptedValue);
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
    firstRender.unmount();

    // Now test setItem failure: must NOT call onResolveDispute.
    clearPendingDisputeDecisions();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Thử gửi khi localStorage lỗi ghi" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText(/Không thể lưu trạng thái yêu cầu/i),
    ).toBeInTheDocument();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it("resets form, confirmation dialog, and ignores stale in-flight response on dispute cycle change", async () => {
    let resolveSlowRequest!: (value: DisputeOrderDetail) => void;
    const onResolve = vi.fn(
      () =>
        new Promise<DisputeOrderDetail>((resolve) => {
          resolveSlowRequest = resolve;
        }),
    );

    const preCompletionDispute: AdminDisputeItem = {
      ...baseDispute,
      disputePreviousStatus: "in_progress",
      disputedAt: "2026-11-30T09:00:00.000Z",
    };
    const preCompletionDetail: DisputeOrderDetail = {
      ...baseDetail,
      disputePreviousStatus: "in_progress",
      disputedAt: "2026-11-30T09:00:00.000Z",
    };

    const { rerender } = render(
      <DisputeDetailModal
        dispute={preCompletionDispute}
        detail={preCompletionDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Lý do chu kỳ pre-completion cũ" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    expect(
      screen.getByRole("alertdialog"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(1);
    });

    // Switch to a new post-completion dispute cycle while old request is still in-flight.
    const nextCycleDisputedAt = "2026-12-02T11:00:00.000Z";
    rerender(
      <DisputeDetailModal
        dispute={{
          ...baseDispute,
          disputePreviousStatus: "completed",
          disputedAt: nextCycleDisputedAt,
        }}
        detail={{
          ...baseDetail,
          disputePreviousStatus: "completed",
          disputedAt: nextCycleDisputedAt,
        }}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    // Form and confirmation must reset cleanly for the new cycle.
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Lý do đưa ra quyết định/i)).toHaveValue("");
    expect(screen.getByRole("radio", { name: /Bác bỏ khiếu nại/i })).toBeChecked();

    // Old cycle response arriving late must NOT flash stale success onto the new cycle.
    resolveSlowRequest({
      ...preCompletionDetail,
      status: "in_progress",
    });
    await Promise.resolve();
    expect(
      screen.queryByText("Khiếu nại đã được giải quyết."),
    ).not.toBeInTheDocument();
  });

  it("keeps negative and decimal refund inputs verbatim, shows error, hides preview, and disables submit", () => {
    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Kiểm tra nhập số tiền sai định dạng" },
    });

    const amountInput = screen.getByRole("textbox", { name: /Số tiền hoàn/i });

    fireEvent.change(amountInput, { target: { value: "-150000" } });
    expect(amountInput).toHaveValue("-150000");
    expect(
      screen.getByText(/Số tiền hoàn phải là số nguyên dương/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Số tiền dự kiến hoàn/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeDisabled();

    fireEvent.change(amountInput, { target: { value: "150000.50" } });
    expect(amountInput).toHaveValue("150000.50");
    expect(
      screen.getByText(/Số tiền hoàn phải là số nguyên dương/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Số tiền dự kiến hoàn/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    ).toBeDisabled();
  });

  it("fails closed when Web Locks API is unavailable", () => {
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: undefined,
    });

    const onResolve = vi.fn();
    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    expect(screen.getByText(WEB_LOCKS_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it("validates fingerprint consistency and required idempotencyKey in storage, and guards locked removal by operation identity", async () => {
    const disputedAtMs = toDisputedAtMs(baseDispute.disputedAt)!;
    const storageKey = getDisputePendingStorageKey(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
    );

    // 1. Fingerprint mismatch must fail closed without deleting storage.
    const validFingerprint = buildDecisionFingerprint({
      orderId: baseDispute.orderId,
      disputedAtMs,
      action: "dismiss",
      resolutionNote: "Quyết định hợp lệ",
      refundAmountVnd: null,
    });
    const tamperedRecord = {
      userId: "admin-1",
      orderId: baseDispute.orderId,
      disputedAtMs,
      baseResolutionId: null,
      fingerprint: validFingerprint,
      payload: {
        action: "rework",
        resolutionNote: "Quyết định bị sửa trái phép",
        idempotencyKey: "key-tampered",
      },
    };
    window.localStorage.setItem(storageKey, JSON.stringify(tamperedRecord));

    const firstRender = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );
    expect(screen.getByText(STORAGE_READ_ERROR_MESSAGE)).toBeInTheDocument();
    expect(window.localStorage.getItem(storageKey)).not.toBeNull();
    firstRender.unmount();

    // 2. Completed-order action missing idempotencyKey must fail closed.
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        userId: "admin-1",
        orderId: baseDispute.orderId,
        disputedAtMs,
        baseResolutionId: null,
        fingerprint: validFingerprint,
        payload: {
          action: "dismiss",
          resolutionNote: "Quyết định hợp lệ",
        },
      }),
    );
    const secondRender = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={vi.fn()}
      />,
    );
    expect(screen.getByText(STORAGE_READ_ERROR_MESSAGE)).toBeInTheDocument();
    secondRender.unmount();

    // 3. removeIfMatch inside Web Lock must NOT remove a different operation identity.
    clearPendingDisputeDecisions();
    const realOperation = {
      userId: "admin-1",
      orderId: baseDispute.orderId,
      disputedAtMs,
      baseResolutionId: null,
      fingerprint: validFingerprint,
      payload: {
        action: "dismiss" as const,
        resolutionNote: "Quyết định hợp lệ",
        idempotencyKey: "key-real-1",
      },
    };
    const otherOperation = {
      ...realOperation,
      payload: {
        ...realOperation.payload,
        idempotencyKey: "key-other-2",
      },
    };

    await withDisputeSubmitLock(
      "admin-1",
      baseDispute.orderId,
      disputedAtMs,
      async (storage) => {
        storage.write(realOperation);
        expect(storage.removeIfMatch(otherOperation)).toBe(false);
        expect(storage.read()?.payload.idempotencyKey).toBe("key-real-1");
        expect(storage.removeIfMatch(realOperation)).toBe(true);
        expect(storage.read()).toBeNull();
      },
    );
  });

  it("shows distinct resolution feedback for needs_review and superseded states", async () => {
    const onResolve = vi
      .fn()
      .mockResolvedValueOnce({
        ...baseDetail,
        resolutionId: "res-nr-1",
        state: "needs_review",
        refundAmountVnd: "200000",
      })
      .mockResolvedValueOnce({
        ...baseDetail,
        resolutionId: "res-sup-1",
        state: "superseded",
        refundAmountVnd: "200000",
      });

    const first = render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Kiểm tra phản hồi needs_review" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText(/đang ở trạng thái Cần kiểm tra thêm/i),
    ).toBeInTheDocument();
    first.unmount();

    clearPendingDisputeDecisions();
    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error={null}
        isSubmitting={false}
        isCurrentDisputeReady={true}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onResolveDispute={onResolve}
      />,
    );

    fireEvent.click(screen.getByLabelText(/Hoàn tiền cho khách hàng/i));
    fireEvent.change(screen.getByRole("textbox", { name: /Số tiền hoàn/i }), {
      target: { value: "200000" },
    });
    fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), {
      target: { value: "Kiểm tra phản hồi superseded" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(
      await screen.findByText(/Quyết định vừa xử lý đã bị thay thế/i),
    ).toBeInTheDocument();
  });
  describe("HG-111 inspection appeal", () => {
    const report = {
      reportId: "report-1", submittedAt: "2026-11-30T08:00:00.000Z",
      decisionDeadlineAt: "2026-11-30T08:30:00.000Z", actualCondition: "Máy bị hỏng tụ điện",
      photos: [{ id: "photo-1", mediaUrl: "https://cdn.example.test/report.jpg" }],
      recommendation: "retain_price", extraCostId: null, decision: null,
      decisionId: null, decidedAt: null, decisionResumedAt: null,
    };
    const fields = { inspectionPolicyVersion: "inspection-v1", inspectionFeeSnapshot: "50000", inspection: report };
    const dispute: AdminDisputeItem = { ...baseDispute, ...fields, disputePreviousStatus: "cancelled" };
    const detail: DisputeOrderDetail = { ...baseDetail, ...fields, disputePreviousStatus: "cancelled", inspectionFinancialStatus: "pending", inspectionResolutionId: "resolution-1" };
    const props = (onResolveDispute: ReturnType<typeof vi.fn>) => ({
      dispute, detail, isLoading: false, error: null, isSubmitting: false, isCurrentDisputeReady: true,
      onRetry: vi.fn(), onClose: vi.fn(), onViewUser: vi.fn(), onResolveDispute,
    });

    it("requires explicit disposition, shows report and sends exact decision without manual amount", async () => {
      const onResolve = vi.fn().mockResolvedValue({ ...detail, status: "cancelled" });
      render(<DisputeDetailModal {...props(onResolve)} />);
      expect(screen.getByText(/Tình trạng thực tế: Máy bị hỏng tụ điện/)).toBeInTheDocument();
      expect(screen.getByText(/Đang chờ xác nhận tài chính/)).toBeInTheDocument();
      expect(screen.queryByText("Hoàn thành đơn hàng")).not.toBeInTheDocument();
      expect(screen.queryByText("Khôi phục trạng thái trước tranh chấp")).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), { target: { value: "Đã xác minh biên bản khảo sát" } });
      expect(screen.getByRole("button", { name: "Xác nhận giải quyết" })).toBeDisabled();
      fireEvent.change(screen.getByLabelText("Kết luận phí khảo sát"), { target: { value: "valid_inspection_fee" } });
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận giải quyết" }));
      expect(screen.getByText(/Xác nhận giữ phí khảo sát đã chốt/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
      await waitFor(() => expect(onResolve).toHaveBeenCalledWith(detail.id, {
        action: "cancel", resolutionNote: "Đã xác minh biên bản khảo sát", inspectionDisposition: "valid_inspection_fee",
      }));
      expect(await screen.findByText(/Đã ghi nhận kết luận khảo sát/)).toBeInTheDocument();
    });

    it("adds labelled inspection photos to the evidence gallery without duplication", () => {
      render(<DisputeDetailModal {...props(vi.fn())} />);
      fireEvent.click(screen.getByRole("tab", { name: /Bằng chứng/ }));
      expect(screen.getByText("Ảnh khảo sát")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "Máy bị hỏng tụ điện" })).toHaveAttribute("src", report.photos[0].mediaUrl);
    });

    it("cannot select valid fee before a report exists", () => {
      const onResolve = vi.fn();
      render(<DisputeDetailModal {...props(onResolve)} dispute={{ ...dispute, disputePreviousStatus: "confirmed", inspection: null }}
        detail={{ ...detail, disputePreviousStatus: "confirmed", inspection: null }} />);
      fireEvent.click(screen.getByLabelText(/Hủy đơn hàng/));
      expect(screen.getByRole("option", { name: /Khảo sát hợp lệ/ })).toBeDisabled();
      expect(screen.queryByText("Hoàn thành đơn hàng")).not.toBeInTheDocument();
    });

    it("persists exact disposition and blocks conflicting retry after unknown failure", async () => {
      const onResolve = vi.fn().mockRejectedValueOnce(new Error("Mất phản hồi")).mockResolvedValue({ ...detail, status: "cancelled" });
      const p = props(onResolve);
      const view = render(<DisputeDetailModal {...p} />);
      fireEvent.change(screen.getByLabelText(/Lý do đưa ra quyết định/i), { target: { value: "Đã xác minh biên bản khảo sát" } });
      fireEvent.change(screen.getByLabelText("Kết luận phí khảo sát"), { target: { value: "no_inspection_fee" } });
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận giải quyết" }));
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
      await waitFor(() => expect(onResolve).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      view.unmount();
      render(<DisputeDetailModal {...p} />);
      expect(screen.getByLabelText("Kết luận phí khảo sát")).toHaveValue("no_inspection_fee");
      fireEvent.change(screen.getByLabelText("Kết luận phí khảo sát"), { target: { value: "valid_inspection_fee" } });
      expect(screen.getByRole("button", { name: "Xác nhận giải quyết" })).toBeDisabled();
      fireEvent.change(screen.getByLabelText("Kết luận phí khảo sát"), { target: { value: "no_inspection_fee" } });
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận giải quyết" }));
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
      await waitFor(() => expect(onResolve).toHaveBeenCalledTimes(2));
      expect(onResolve.mock.calls[1]).toEqual(onResolve.mock.calls[0]);
    });
  });

});

