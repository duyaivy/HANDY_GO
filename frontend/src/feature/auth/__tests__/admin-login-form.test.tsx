import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const replace = vi.fn();
const mutateAsync = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));
vi.mock("../hook/use-auth", () => ({
  useLoginMutation: () => ({
    mutateAsync,
    isPending: false,
  }),
}));

import LoginForm from "../component/LoginForm";
import { HttpError } from "@/shared/api/http";

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
  mutateAsync.mockReset();
});

it("keeps the login form and inputs when the account is not an Admin", async () => {
  mutateAsync.mockRejectedValue(
    new HttpError({
      status: 403,
      payload: {
        message: "Tài khoản không có quyền truy cập trang quản lý",
      },
    }),
  );

  render(<LoginForm />);

  fireEvent.change(screen.getByPlaceholderText("0912345678"), {
    target: { value: "0912345678" },
  });
  fireEvent.change(screen.getByPlaceholderText("••••••••"), {
    target: { value: "Password1!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));

  expect(
    await screen.findByRole("alert"),
  ).toHaveTextContent("không có quyền truy cập trang quản lý");
  expect(screen.getByPlaceholderText("0912345678")).toHaveValue("0912345678");
  expect(screen.getByPlaceholderText("••••••••")).toHaveValue("Password1!");
  await waitFor(() =>
    expect(replace).not.toHaveBeenCalledWith("/manager/dashboard"),
  );
});
