import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
const router = { replace, refresh };
const mutateAsync = vi.fn();
const logout = vi.fn();
const clearAuthSessionCookies = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => router,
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
vi.mock("../hook/use-auth", () => ({
  useLoginMutation: () => ({ mutateAsync, isPending: false }),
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
    refresh.mockReset();
    mutateAsync.mockReset();
    logout.mockReset();
    clearAuthSessionCookies.mockReset();
    vi.mocked(getAuthCookieState).mockReset();
    vi.mocked(refreshAuthSession).mockReset();
  });

  it("restores the login form after cleanup and lets another account sign in", async () => {
    vi.mocked(getAuthCookieState).mockResolvedValue({
      hasAccessToken: true,
      hasRefreshToken: true,
    });
    vi.mocked(refreshAuthSession).mockResolvedValue(
      new Response(null, { status: 403 }),
    );
    logout.mockResolvedValue({ success: true });
    let finishCleanup!: () => void;
    clearAuthSessionCookies.mockReturnValue(
      new Promise<void>((resolve) => {
        finishCleanup = resolve;
      }),
    );
    mutateAsync.mockResolvedValue({ success: true });

    render(<LoginSessionGuard />);
    fireEvent.click(await screen.findByRole("button", {
      name: "Đăng nhập bằng tài khoản khác",
    }));

    await waitFor(() => expect(clearAuthSessionCookies).toHaveBeenCalledWith({
      throwOnError: true,
    }));
    expect(screen.getByRole("button", { name: "Đang chuyển tài khoản..." })).toBeDisabled();
    expect(screen.queryByPlaceholderText("0912345678")).not.toBeInTheDocument();
    finishCleanup();

    await waitFor(() =>
      expect(screen.getByPlaceholderText("0912345678")).toBeVisible(),
    );
    expect(screen.queryByRole("button", {
      name: "Đăng nhập bằng tài khoản khác",
    })).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText("0912345678"), {
      target: { value: "0987654321" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "AdminPassword1!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({
      phone: "0987654321",
      password: "AdminPassword1!",
    }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/manager/dashboard"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the login guard forbidden when cleanup fails and restores the form on retry", async () => {
    vi.mocked(getAuthCookieState).mockResolvedValue({
      hasAccessToken: true,
      hasRefreshToken: true,
    });
    vi.mocked(refreshAuthSession).mockResolvedValue(new Response(null, { status: 403 }));
    logout.mockResolvedValue({ success: true });
    clearAuthSessionCookies.mockRejectedValueOnce(new Error("cleanup failed"))
      .mockResolvedValueOnce(undefined);

    render(<LoginSessionGuard />);
    fireEvent.click(await screen.findByRole("button", {
      name: "Đăng nhập bằng tài khoản khác",
    }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Không thể xóa phiên đăng nhập");
    expect(screen.queryByPlaceholderText("0912345678")).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {
      name: "Đăng nhập bằng tài khoản khác",
    }));
    await waitFor(() =>
      expect(screen.getByPlaceholderText("0912345678")).toBeVisible(),
    );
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
