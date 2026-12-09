import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import http from "@/shared/api/http";

import disputesApiRequest from "../api/disputes.api";
import { useDisputeByOrderQuery } from "../hooks/use-disputes";

vi.mock("@/shared/api/http", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe("disputesApiRequest & AbortSignal forwarding", () => {
  beforeEach(() => {
    vi.mocked(http.get).mockReset();
  });

  it("rejects malformed reconciliation payloads instead of normalizing to empty success", async () => {
    vi.mocked(http.get).mockResolvedValueOnce({
      status: 200,
      payload: {
        statusCode: 200,
        message: "ok",
        data: { unexpected: true },
      },
    } as never);

    await expect(
      disputesApiRequest.listReconciliations({ page: 1, limit: 20 }),
    ).rejects.toThrow(/không đúng định dạng/i);

    vi.mocked(http.get).mockResolvedValueOnce({
      status: 200,
      payload: {
        statusCode: 200,
        message: "ok",
        data: {
          items: [{ status: "pending_reconciliation" }], // missing eventId
        },
      },
    } as never);

    await expect(
      disputesApiRequest.listReconciliations({ page: 1, limit: 20 }),
    ).rejects.toThrow(/không đúng định dạng/i);
  });

  it("forwards AbortSignal to disputesApiRequest.list during order lookup", async () => {
    vi.mocked(http.get).mockResolvedValueOnce({
      status: 200,
      payload: {
        statusCode: 200,
        message: "ok",
        data: {
          items: [
            {
              orderId: "11111111-1111-4111-8111-111111111111",
              orderCode: "ORD-20261203-001",
            },
          ],
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        },
      },
    } as never);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    );

    const { result } = renderHook(
      () =>
        useDisputeByOrderQuery(
          "11111111-1111-4111-8111-111111111111",
          "ORD-20261203-001",
        ),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(http.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/disputes?"),
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });
});
