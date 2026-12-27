import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const logout = vi.fn();
const clearAuthSessionCookies = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
}));
vi.mock("@/feature/auth/api/auth.api", () => ({
  default: { logout: () => logout() },
}));
vi.mock("@/shared/api/http", () => ({
  clearAuthSessionCookies: (options?: unknown) =>
    clearAuthSessionCookies(options),
  getAuthCookieState: vi.fn(),
  refreshAuthSession: vi.fn(),
  HttpError: class HttpError extends Error {},
}));
vi.mock("@/feature/auth/component/LoginForm", () => ({
  default: () => <main>Login form</main>,
}));
vi.mock("../hook/use-auto-refresh-token", () => ({
  useAutoRefreshToken: vi.fn(),
}));

import LoginSessionGuard from "../component/login-session-guard";
import AuthSession from "../component/auth-session";
import { useAutoRefreshToken } from "../hook/use-auto-refresh-token";
import {
  getAuthCookieState,
  refreshAuthSession,
} from "@/shared/api/http";

describe("Admin session guards", () => {
  beforeEach(() => {
    replace.mockReset();
    logout.mockReset();
    clearAuthSessionCookies.mockReset();
  });

  it("shows forbidden without redirecting Dashboard for an old non-Admin login session", async () => {
    vi.mocked(getAuthCookieState).mockResolvedValue({
      hasAccessToken: true,
      hasRefreshToken: true,
    });
    vi.mocked(refreshAuthSession).mockResolvedValue(
      new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 }),
    );

    render(<LoginSessionGuard />);

    expect(
      await screen.findByRole("button", {
        name: "Đăng nhập bằng tài khoản khác",
      }),
    ).toBeVisible();
    expect(replace).not.toHaveBeenCalledWith("/manager/dashboard");
  });

  it("shows forbidden in dashboard session and switches account only after cleanup succeeds", async () => {
    vi.mocked(useAutoRefreshToken).mockReturnValue({
      status: "forbidden",
      user: null,
      retry: vi.fn(),
    });
    logout.mockResolvedValue({ success: true });
    clearAuthSessionCookies.mockResolvedValue(undefined);

    render(
      <AuthSession>
        {(user) => <div>{user.id}</div>}
      </AuthSession>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Đăng nhập bằng tài khoản khác",
      }),
    );

    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(clearAuthSessionCookies).toHaveBeenCalledTimes(1),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("keeps the denied UI and shows retryable error when cleanup fails", async () => {
    vi.mocked(useAutoRefreshToken).mockReturnValue({
      status: "forbidden",
      user: null,
      retry: vi.fn(),
    });
    logout.mockResolvedValue({ success: true });
    clearAuthSessionCookies.mockRejectedValue(new Error("cleanup failed"));

    render(
      <AuthSession>
        {(user) => <div>{user.id}</div>}
      </AuthSession>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Đăng nhập bằng tài khoản khác",
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Không thể xóa phiên đăng nhập",
    );
    expect(replace).not.toHaveBeenCalledWith("/login");
  });
});
