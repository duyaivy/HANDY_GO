import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import DisputeManagement from "../components/dispute-management";
import type { AdminDisputeItem, DisputeReconciliationItem } from "../types";

const mockDisputeItem: AdminDisputeItem = {
  orderId: "11111111-1111-4111-8111-111111111111",
  orderCode: "ORD-20261130-ABCD",
  status: "disputed",
  disputePreviousStatus: "completed",
  customerUserId: "22222222-2222-4222-8222-222222222222",
  workerUserId: "33333333-3333-4333-8333-333333333333",
  customer: {
    id: "22222222-2222-4222-8222-222222222222",
  },
  worker: {
    id: "33333333-3333-4333-8333-333333333333",
  },
  serviceId: "44444444-4444-4444-8444-444444444444",
  agreedPrice: "350000.00",
  currency: "VND",
  disputeReason: "Ống nước vẫn còn rò rỉ sau khi thợ hoàn thành",
  disputeCategory: "service_quality",
  disputedAt: "2026-11-30T10:00:00.000Z",
  completedAt: "2026-11-29T10:00:00.000Z",
  resolution: null,
  evidences: [],
  createdAt: "2026-11-28T08:00:00.000Z",
};

const mockReconciliations: DisputeReconciliationItem[] = [
  {
    eventId: "evt-recoverable-1",
    eventType: "payment.dispute_refund.completed",
    orderId: "11111111-1111-4111-8111-111111111111",
    resolutionId: "55555555-5555-4555-8555-555555555555",
    classification: "recoverable",
    reasonCode: "RESOLUTION_MISSING",
    reasonDetail: "Temporary mismatch before sync",
    status: "pending_reconciliation",
    attempts: 1,
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: "2026-11-30T10:00:00.000Z",
  },
  {
    eventId: "evt-quarantined-2",
    eventType: "payment.dispute_refund.completed",
    orderId: "11111111-1111-4111-8111-111111111111",
    resolutionId: "66666666-6666-4666-8666-666666666666",
    classification: "unrecoverable",
    reasonCode: "AMOUNT_MISMATCH",
    reasonDetail: "Refund amount mismatch",
    status: "quarantined",
    attempts: 2,
    createdAt: "2026-11-30T10:05:00.000Z",
    updatedAt: "2026-11-30T10:05:00.000Z",
  },
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/feature/auth/component/auth-session", () => ({
  useAuthUser: () => ({ id: "admin-test-1" }),
}));

vi.mock("../hooks/use-disputes", () => ({
  useDisputeByOrderQuery: () => ({
    data: null,
    isPending: false,
    isFetching: false,
    isSuccess: false,
    isFetchedAfterMount: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useDisputeListQuery: () => ({
    data: {
      items: [mockDisputeItem],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      },
    },
    isPending: false,
    isFetching: false,
    isSuccess: true,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useDisputeOrderDetailQuery: () => ({
    data: null,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
  useDisputeResolutionQuery: () => ({
    data: undefined,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useDisputeReconciliationListQuery: () => ({
    data: {
      items: mockReconciliations,
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    },
    isPending: false,
    isFetching: false,
    isSuccess: true,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useResolveDisputeMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
  useReplayDisputeReconciliationMutation: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("@/feature/users/hooks/use-users", () => ({
  useOrderUsersQuery: (ids: string[]) =>
    ids.map((id) => ({
      data:
        id === mockDisputeItem.customerUserId
          ? { fullName: "Nguyễn Thị Khách", phone: "0901234567" }
          : { fullName: "Trần Văn Thợ", phone: "0907654321" },
      isPending: false,
    })),
}));

vi.mock("@/feature/users/customers/components/customer-detail", () => ({
  default: () => null,
}));

vi.mock("@/feature/users/workers/components/worker-detail", () => ({
  default: () => null,
}));

describe("DisputeManagement", () => {
  it("renders dispute queue with resolved user names and switches to reconciliation view", () => {
    render(<DisputeManagement />);

    expect(screen.getByText("Quản lý khiếu nại")).toBeInTheDocument();
    expect(screen.getAllByText("ORD-20261130-ABCD").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Nguyễn Thị Khách").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Trần Văn Thợ").length).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole("button", { name: /Đối soát hoàn tiền/i }),
    );
    expect(
      screen.getByText("Đối soát sự kiện hoàn tiền tranh chấp"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("evt-recoverable-1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("evt-quarantined-2").length).toBeGreaterThan(0);
    // Only the recoverable pending_reconciliation row exposes Replay
    expect(screen.getAllByRole("button", { name: /Chạy lại/i }).length).toBe(2); // 1 mobile + 1 desktop for evt-recoverable-1
  });

  it("validates date range filter when disputedFrom is after disputedTo", () => {
    render(<DisputeManagement />);

    const fromInput = screen.getByLabelText("Từ ngày khiếu nại");
    const toInput = screen.getByLabelText("Đến ngày khiếu nại");

    fireEvent.change(fromInput, { target: { value: "2026-11-30" } });
    fireEvent.change(toInput, { target: { value: "2026-11-01" } });

    expect(
      screen.getByText("Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc."),
    ).toBeInTheDocument();
  });
});
