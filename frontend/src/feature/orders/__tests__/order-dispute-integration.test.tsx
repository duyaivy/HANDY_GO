import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import OrderDetailModal from "../components/order-detail-modal";
import OrderManagement from "../components/order-management";
import type { Order } from "../types";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock("../hooks/use-orders", () => ({
  useOrderListQuery: () => ({
    data: {
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 1,
    },
    isPending: false,
    isFetching: false,
    isSuccess: true,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useOrderDetailQuery: () => ({
    data: null,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCancelOrderMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("@/feature/dispute/hooks/use-disputes", () => ({
  useDisputeListQuery: () => ({
    data: {
      items: [],
      pagination: { page: 1, limit: 1, total: 3, totalPages: 3 },
    },
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useDisputeResolutionQuery: () => ({
    data: undefined,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useResolveDisputeMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("@/feature/users/hooks/use-users", () => ({
  useOrderUsersQuery: () => [],
  useUserDetailQuery: () => ({ data: undefined, isPending: false }),
}));

vi.mock("@/feature/users/customers/components/customer-detail", () => ({
  default: () => null,
}));

vi.mock("@/feature/users/workers/components/worker-detail", () => ({
  default: () => null,
}));

describe("Order dispute integration", () => {
  it("uses the shared interaction for the order status filter", async () => {
    render(<OrderManagement />);

    const trigger = screen.getByRole("button", { name: "Lọc theo trạng thái đơn hàng" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("checkbox", { name: "Mới tạo" }));
    expect(trigger).toHaveTextContent("Mới tạo");

    fireEvent.click(screen.getByRole("button", { name: "Chọn tất cả" }));
    expect(trigger).toHaveTextContent("7 lựa chọn");
    expect(screen.getByRole("checkbox", { name: "Tranh chấp" })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn tất cả" }));
    expect(trigger).toHaveTextContent("Tất cả trạng thái");

    await userEvent.click(screen.getByRole("button", { name: "Trạng thái thanh toán" }));
    expect(screen.queryByRole("checkbox", { name: "Mới tạo" })).not.toBeInTheDocument();
  });

  it("navigates to /manager/complainits when clicking Xem tranh chấp", () => {
    render(<OrderManagement />);

    const viewDisputesBtn = screen.getByRole("button", {
      name: /Xem tranh chấp/i,
    });
    fireEvent.click(viewDisputesBtn);

    expect(mockPush).toHaveBeenCalledWith("/manager/complainits");
  });

  it("navigates to /manager/complainits from OrderDetailModal dispute tab", () => {
    const onViewDispute = vi.fn();
    const order: Order = {
      id: "11111111-1111-4111-8111-111111111111",
      orderCode: "ORD-20261130-TEST",
      service: "Sửa máy lạnh",
      customer: "22222222-2222-4222-8222-222222222222",
      worker: "33333333-3333-4333-8333-333333333333",
      price: 300000,
      status: "disputed",
      paymentState: "paid",
      createdAt: "2026-11-30T08:00:00.000Z",
      address: "Đà Nẵng",
      disputeReason: "Máy vẫn không mát",
      previousStatus: "completed",
      evidenceCount: 0,
    };

    render(
      <OrderDetailModal
        order={order}
        detail={{
          id: order.id,
          orderCode: order.orderCode,
          serviceRequestId: "55555555-5555-4555-8555-555555555555",
          bookingProposalId: "66666666-6666-4666-8666-666666666666",
          customerUserId: order.customer,
          workerUserId: order.worker,
          serviceId: "44444444-4444-4444-8444-444444444444",
          selectionSource: "bid",
          agreedPrice: "300000",
          agreedScope: order.service,
          addressText: order.address,
          latitude: 16.0544,
          longitude: 108.2022,
          status: "disputed",
          paymentState: "paid",
          createdAt: order.createdAt,
          updatedAt: order.createdAt,
        }}
        history={[]}
        evidences={[]}
        isLoading={false}
        error={null}
        isSubmitting={false}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onCancelOrder={vi.fn()}
        onViewDispute={onViewDispute}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Chuyển đến quản lý khiếu nại/i }),
    );
    expect(onViewDispute).toHaveBeenCalledWith(order.id, order.orderCode);
  });

  it("resets cancel form on order status change and ignores stale cancel resolution", async () => {
    let resolveCancel!: () => void;
    const onCancelOrder = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCancel = resolve;
        }),
    );
    const onViewDispute = vi.fn();

    const confirmedOrder: Order = {
      id: "11111111-1111-4111-8111-111111111111",
      orderCode: "ORD-20261130-RACE",
      service: "Sửa ống nước",
      customer: "22222222-2222-4222-8222-222222222222",
      worker: "33333333-3333-4333-8333-333333333333",
      price: 250000,
      status: "confirmed",
      paymentState: "paid",
      createdAt: "2026-11-30T08:00:00.000Z",
      address: "Đà Nẵng",
      evidenceCount: 0,
    };

    const baseDetail = {
      id: confirmedOrder.id,
      orderCode: confirmedOrder.orderCode,
      serviceRequestId: "55555555-5555-4555-8555-555555555555",
      bookingProposalId: "66666666-6666-4666-8666-666666666666",
      customerUserId: confirmedOrder.customer,
      workerUserId: confirmedOrder.worker,
      serviceId: "44444444-4444-4444-8444-444444444444",
      selectionSource: "bid",
      agreedPrice: "250000",
      agreedScope: confirmedOrder.service,
      addressText: confirmedOrder.address,
      latitude: 16.0544,
      longitude: 108.2022,
      status: "confirmed" as const,
      paymentState: "paid" as const,
      createdAt: confirmedOrder.createdAt,
      updatedAt: confirmedOrder.createdAt,
    };

    const { rerender } = render(
      <OrderDetailModal
        order={confirmedOrder}
        detail={baseDetail}
        history={[]}
        evidences={[]}
        isLoading={false}
        error={null}
        isSubmitting={false}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onCancelOrder={onCancelOrder}
        onViewDispute={onViewDispute}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Hủy đơn hàng" }));
    fireEvent.change(screen.getByLabelText(/Lý do hủy đơn hàng/i), {
      target: { value: "Khách yêu cầu hủy đơn hàng này" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy đơn" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    // While cancel request is in flight, order transitions to disputed.
    rerender(
      <OrderDetailModal
        order={{
          ...confirmedOrder,
          status: "disputed",
          disputeReason: "Phát sinh tranh chấp mới",
        }}
        detail={{
          ...baseDetail,
          status: "disputed",
          disputeReason: "Phát sinh tranh chấp mới",
        }}
        history={[]}
        evidences={[]}
        isLoading={false}
        error={null}
        isSubmitting={false}
        onRetry={vi.fn()}
        onClose={vi.fn()}
        onViewUser={vi.fn()}
        onCancelOrder={onCancelOrder}
        onViewDispute={onViewDispute}
      />,
    );

    resolveCancel();
    await Promise.resolve();

    expect(
      screen.queryByText("Đơn hàng đã được hủy."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Chuyển đến quản lý khiếu nại/i }),
    ).toBeInTheDocument();
  });
});
