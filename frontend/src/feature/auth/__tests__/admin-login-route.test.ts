// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sLogin = vi.fn();
const sLogout = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("@/feature/auth/api/auth.api", () => ({
  default: {
    sLogin: (body: unknown) => sLogin(body),
    sLogout: (body: unknown) => sLogout(body),
  },
}));

import { POST } from "@/app/api/auth/login/route";

const loginPayload = (roles: string[]) => ({
  statusCode: 200,
  message: "OK",
  data: {
    accessToken: "access-token",
    refreshToken: "refresh-token",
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

describe("POST /api/auth/login", () => {
  beforeEach(() => {
    sLogin.mockReset();
    sLogout.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sets auth cookies and returns user data for an Admin", async () => {
    sLogin.mockResolvedValue({ payload: loginPayload(["ROLE_ADMIN"]) });

    const response = await POST(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ phone: "0912345678", password: "Password1!" }),
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.cookies.get("accessToken")?.value).toBe("access-token");
    expect(response.cookies.get("refreshToken")?.value).toBe("refresh-token");
    expect(sLogout).not.toHaveBeenCalled();
  });

  it("returns 403 without auth cookies and revokes the refresh token for a non-Admin", async () => {
    sLogin.mockResolvedValue({ payload: loginPayload(["customer"]) });
    sLogout.mockResolvedValue({ payload: { statusCode: 200, data: null } });

    const response = await POST(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ phone: "0912345678", password: "Password1!" }),
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(response.status).toBe(403);
    expect(response.cookies.get("accessToken")?.value).toBe("");
    expect(response.cookies.get("refreshToken")?.value).toBe("");
    expect(sLogout).toHaveBeenCalledWith({ refreshToken: "refresh-token" });
  });
});
