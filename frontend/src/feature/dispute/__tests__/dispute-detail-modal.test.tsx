import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "@/shared/api/http";

import DisputeDetailModal, {
  clearPendingDisputeDecisions,
} from "../components/dispute-detail-modal";
import type { AdminDisputeItem, DisputeOrderDetail } from "../types";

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

describe("DisputeDetailModal", () => {
  beforeEach(() => {
    clearPendingDisputeDecisions();
    mockResolutionById.clear();
    mockUseDisputeResolutionQuery.mockClear();
    mockResolutionQuery.data = undefined;
    mockResolutionQuery.isSuccess = false;
    mockResolutionQuery.isError = false;
    mockResolutionQuery.isFetching = false;
    mockResolutionQuery.refetch.mockReset();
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

    // Parent refetch completes and reveals the dispute was already resolved on BE.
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

    await waitFor(() => {
      expect(
        screen.queryByText(/Yêu cầu trước chưa nhận được kết quả xác nhận/i),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Xác nhận giải quyết" }),
    ).not.toBeInTheDocument();
  });

  it("clears pending lock on deterministic 400 error and allows discarding after verified non-commit", async () => {
    const onResolve = vi
      .fn()
      .mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: { message: "Số tiền hoàn vượt mức cho phép" },
        }),
      )
      .mockRejectedValueOnce(new Error("Temporary network failure"))
      .mockResolvedValueOnce({
        ...baseDetail,
        status: "completed",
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
    // Deterministic 400 error unlocks editing immediately.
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
    const secondKey = onResolve.mock.calls[1][1].idempotencyKey;

    // While refetch failed (unverified), discard button must stay hidden.
    rerender(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={baseDetail}
        isLoading={false}
        error="Không thể tải chi tiết"
        isSubmitting={false}
        isCurrentDisputeReady={false}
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

    // Once refetch succeeds and confirms no resolution committed, admin can discard & switch action.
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

    fireEvent.click(
      screen.getByRole("button", {
        name: "Hủy yêu cầu cũ, nhập quyết định mới",
      }),
    );

    fireEvent.click(screen.getByLabelText(/Bác bỏ khiếu nại/i));
    fireEvent.click(
      screen.getByRole("button", { name: "Xác nhận giải quyết" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(3);
    });
    expect(onResolve.mock.calls[2][1].action).toBe("dismiss");
    expect(onResolve.mock.calls[2][1].idempotencyKey).not.toBe(secondKey);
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
});

