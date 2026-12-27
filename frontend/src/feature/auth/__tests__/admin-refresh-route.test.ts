// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sRefreshToken = vi.fn();
const sLogout = vi.fn();
const cookieStore = {
  get: (name: string) =>
    name === "refreshToken" ? { value: "old-refresh-token" } : undefined,
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(cookieStore),
}));
vi.mock("@/feature/auth/api/auth.api", () => ({
  default: {
    sRefreshToken: (body: unknown) => sRefreshToken(body),
    sLogout: (body: unknown) => sLogout(body),
  },
}));

import { POST } from "@/app/api/auth/refresh-token/route";

const refreshPayload = (roles: string[]) => ({
  statusCode: 200,
  message: "OK",
  data: {
    accessToken: "new-access-token",
    refreshToken: "new-refresh-token",
    expiresIn: 900,
    user: {
      id: "user-1",
      phone: "0912345678",
      email: null,
      roles,
      permissions: [],
    },
  },
});

describe("POST /api/auth/refresh-token", () => {
  beforeEach(() => {
    sRefreshToken.mockReset();
    sLogout.mockReset();
  });

  it("sets refreshed auth cookies for an Admin", async () => {
    sRefreshToken.mockResolvedValue({ payload: refreshPayload(["ADMIN"]) });

    const response = await POST();

    expect(response.status).toBe(200);
    expect(response.cookies.get("accessToken")?.value).toBe("new-access-token");
    expect(response.cookies.get("refreshToken")?.value).toBe("new-refresh-token");
  });

  it("returns 403 without auth cookies for a non-Admin", async () => {
    sRefreshToken.mockResolvedValue({ payload: refreshPayload(["worker"]) });
    sLogout.mockResolvedValue({ payload: { statusCode: 200, data: null } });

    const response = await POST();

    expect(response.status).toBe(403);
    expect(response.cookies.get("accessToken")?.value).toBe("");
    expect(response.cookies.get("refreshToken")?.value).toBe("");
    expect(sLogout).toHaveBeenCalledWith({ refreshToken: "new-refresh-token" });
  });
});
