import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import profileApiRequest from "../api/profile.api";

describe("profileApiRequest client 401 refresh flow (P3-04)", () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retries profileApiRequest.getProfile after refreshing token on 401", async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Refreshed" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              id: "u-1",
              fullName: "Admin Mới",
              avatarUrl: null,
              status: "ACTIVE",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          }),
          { status: 200 },
        ),
      );

    const res = await profileApiRequest.getProfile();
    expect(res.payload.data.fullName).toBe("Admin Mới");
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(String(mockFetch.mock.calls[1][0])).toContain("/api/auth/refresh-token");
  });
});
