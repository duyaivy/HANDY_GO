import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import disputesApiRequest from "../api/disputes.api";
import {
  DISPUTE_QUERY_KEY,
  useDisputeResolutionQuery,
} from "../hooks/use-disputes";

vi.mock("../api/disputes.api", () => ({
  default: {
    resolutionDetail: vi.fn(),
  },
}));

describe("useDisputeResolutionQuery polling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(disputesApiRequest.resolutionDetail).mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls while refund_pending, stops when settled, and invalidates dispute and order queries", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    vi.mocked(disputesApiRequest.resolutionDetail)
      .mockResolvedValueOnce({
        status: 200,
        payload: {
          statusCode: 200,
          message: "ok",
          data: {
            resolutionId: "res-1",
            orderId: "ord-1",
            state: "refund_pending",
          },
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        payload: {
          statusCode: 200,
          message: "ok",
          data: {
            resolutionId: "res-1",
            orderId: "ord-1",
            state: "completed",
          },
        },
      });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    );

    const { result } = renderHook(
      () =>
        useDisputeResolutionQuery("res-1", {
          pollWhilePending: true,
          pollIntervalMs: 1000,
        }),
      { wrapper },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(disputesApiRequest.resolutionDetail).toHaveBeenCalledTimes(1);
    expect(result.current.data?.state).toBe("refund_pending");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(disputesApiRequest.resolutionDetail).toHaveBeenCalledTimes(2);
    expect(result.current.data?.state).toBe("completed");
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: DISPUTE_QUERY_KEY,
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["orders"],
    });

    // Polling must stay stopped after reaching terminal state.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(disputesApiRequest.resolutionDetail).toHaveBeenCalledTimes(2);
  });
});
