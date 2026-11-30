import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import DisputeDetailModal from "../components/dispute-detail-modal";
import type { AdminDisputeItem, DisputeOrderDetail } from "../types";

vi.mock("../hooks/use-disputes", () => ({
  useDisputeResolutionQuery: () => ({
    data: undefined,
    isFetching: false,
    refetch: vi.fn(),
  }),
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

describe("DisputeDetailModal", () => {
  it("shows completed-order dispute options and submits refund with idempotencyKey", async () => {
    const onResolve = vi.fn().mockResolvedValue({
      id: baseDispute.orderId,
      orderCode: baseDispute.orderCode,
      status: "disputed",
      resolutionId: "res-123",
      state: "refund_pending",
      refundAmountVnd: "200000",
    });

    render(
      <DisputeDetailModal
        dispute={baseDispute}
        detail={null}
        isLoading={false}
        error={null}
        isSubmitting={false}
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
    fireEvent.click(screen.getByRole("button", { name: "Hoàn 50%" }));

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
    const warrantyDetail = {
      id: baseDispute.orderId,
      orderCode: baseDispute.orderCode,
      firstCompletedAt: "2026-11-28T12:00:00.000Z",
    } as DisputeOrderDetail;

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
});
