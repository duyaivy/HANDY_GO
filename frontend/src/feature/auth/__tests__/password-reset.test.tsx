import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ForgotPasswordForm from "../component/ForgotPasswordForm";
import { passwordResetSchema } from "../schemas/password-reset.schema";

const { replace, success } = vi.hoisted(() => ({ replace: vi.fn(), success: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("sonner", () => ({ toast: { success } }));

const fetchMock = vi.fn();
const url = "https://gateway.example/api/v1/auth";
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

beforeEach(() => {
  fetchMock.mockReset();
  replace.mockClear();
  success.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "https://gateway.example/api/v1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function sendEmail(email = "  ADMIN@EXAMPLE.COM  ") {
  fireEvent.change(screen.getByLabelText("Email đã đăng ký"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi mã xác nhận" }));
}

async function enterOtp() {
  const input = await screen.findByLabelText("Mã OTP");
  fireEvent.paste(input, { clipboardData: { getData: () => "01 2345" } });
  expect(input).toHaveValue("012345");
  fireEvent.click(screen.getByRole("button", { name: "Xác minh mã" }));
}

async function enterPassword() {
  const input = await screen.findByLabelText("Mật khẩu mới", { exact: true });
  fireEvent.change(input, { target: { value: "StrongPass1!" } });
  fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu mới"), { target: { value: "StrongPass1!" } });
  fireEvent.click(screen.getByRole("button", { name: "Đặt lại mật khẩu" }));
}

it("posts all three steps directly, clears local cookies and returns to login", async () => {
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: { resetToken: "grant", expiresIn: 900 } }))
    .mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ success: false }));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  await enterPassword();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(success).toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([path, init]) => [path, init.body && JSON.parse(init.body)])).toEqual([
    [`${url}/forgot-password`, { email: "admin@example.com" }],
    [`${url}/verify-reset-otp`, { email: "admin@example.com", otp: "012345" }],
    [`${url}/reset-password`, { resetToken: "grant", newPassword: "StrongPass1!" }],
    ["/api/auth/logout?localOnly=true", undefined],
  ]);
});

it("validates email and surfaces rate limits and network errors without retrying", async () => {
  fetchMock.mockResolvedValueOnce(json({}, 429)).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  render(<ForgotPasswordForm />);
  sendEmail("invalid");
  expect(screen.getByRole("alert")).toHaveTextContent("email");
  expect(fetchMock).not.toHaveBeenCalled();
  sendEmail();
  expect(await screen.findByRole("alert")).toHaveTextContent("Quá nhiều yêu cầu");
  sendEmail();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Không thể kết nối"));
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("preserves the OTP error, blocks resend during cooldown and skips refresh on 401", async () => {
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ message: "Mã OTP không hợp lệ hoặc đã hết hạn" }, 400))
    .mockResolvedValueOnce(json({}, 401));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  expect(await screen.findByRole("alert")).toHaveTextContent("Mã OTP không hợp lệ hoặc đã hết hạn");
  expect(screen.getByRole("button", { name: /Gửi lại mã/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Xác minh mã" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.getByRole("button", { name: "Xác minh mã" })).toBeEnabled());
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[2][1]).not.toHaveProperty("skipAuthRefresh");
});

it("uses elapsed time for resend and clears the old OTP after resending", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: null }));
  render(<ForgotPasswordForm />);
  sendEmail();
  const input = await screen.findByLabelText("Mã OTP");
  fireEvent.change(input, { target: { value: "012345" } });
  expect(screen.getByRole("button", { name: /Gửi lại mã/ })).toBeDisabled();
  clock.mockReturnValue(61_001);
  const resend = screen.getByRole("button", { name: /Gửi lại mã/ });
  await waitFor(() => expect(resend).toBeEnabled());
  fireEvent.click(resend);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(fetchMock.mock.calls[1][0]).toBe(`${url}/forgot-password`);
  expect(resend).toBeDisabled();
});

it("preserves each email's cooldown when switching between addresses", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: null }));
  render(<ForgotPasswordForm />);
  sendEmail();
  await screen.findByLabelText("Mã OTP");
  fireEvent.click(screen.getByRole("button", { name: "Sửa email" }));
  sendEmail("other@example.com");
  await screen.findByText("other@example.com");
  fireEvent.click(screen.getByRole("button", { name: "Sửa email" }));
  sendEmail();
  expect(await screen.findByText("admin@example.com")).toBeVisible();
  expect(screen.getByRole("button", { name: /Gửi lại mã/ })).toBeDisabled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("returns to the OTP step when the reset token expires locally", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: { resetToken: "grant", expiresIn: 900 } }));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  await screen.findByLabelText("Mật khẩu mới", { exact: true });
  clock.mockReturnValue(901_001);
  await enterPassword();
  expect(screen.getByRole("alert")).toHaveTextContent("hết hạn");
  expect(screen.getByLabelText("Mã OTP")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("blocks in-flow navigation while the password update is pending", async () => {
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: { resetToken: "grant", expiresIn: 900 } }))
    .mockImplementationOnce(() => new Promise(() => {}));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  await enterPassword();
  expect(screen.queryByRole("link", { name: "Quay về đăng nhập" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Trang chủ HandyGo" })).not.toBeInTheDocument();
});

it("keeps reset success separate from a session cleanup failure", async () => {
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: { resetToken: "grant", expiresIn: 900 } }))
    .mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({}, 503))
    .mockResolvedValueOnce(json({ success: false }));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  await enterPassword();
  expect(await screen.findByRole("alert")).toHaveTextContent("Không thể xóa phiên");
  expect(screen.getByText("Đổi mật khẩu thành công")).toBeVisible();
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại và về đăng nhập" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(fetchMock.mock.calls[4][0]).toBe("/api/auth/logout?localOnly=true");
});

it("allows starting again when the backend rejects a used token", async () => {
  fetchMock.mockResolvedValueOnce(json({ data: null }))
    .mockResolvedValueOnce(json({ data: { resetToken: "grant", expiresIn: 900 } }))
    .mockResolvedValueOnce(json({ message: "Mã xác thực đặt lại mật khẩu đã được sử dụng." }, 400));
  render(<ForgotPasswordForm />);
  sendEmail();
  await enterOtp();
  await enterPassword();
  expect(await screen.findByRole("alert")).toHaveTextContent("đã được sử dụng");
  fireEvent.click(screen.getByRole("button", { name: "Nhận mã mới" }));
  expect(screen.getByLabelText("Mã OTP")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("blocks duplicate submits and aborts the request on unmount", () => {
  fetchMock.mockImplementation(() => new Promise(() => {}));
  const { unmount } = render(<ForgotPasswordForm />);
  sendEmail();
  const form = screen.getByLabelText("Email đã đăng ký").closest("form")!;
  fireEvent.submit(form);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const { signal } = fetchMock.mock.calls[0][1];
  unmount();
  expect(signal.aborted).toBe(true);
});

it("validates the UTF-8 boundary and distinguishes accepted symbols from accented letters", () => {
  const valid = `Ab1!${"é".repeat(34)}`;
  const parse = (password: string) => passwordResetSchema.safeParse({ password, confirmation: password });
  expect(parse(valid).success).toBe(true);
  expect(parse(`${valid}a`).success).toBe(false);
  expect(parse("Abcdef1é").success).toBe(false);
  expect(passwordResetSchema.safeParse({ password: valid, confirmation: "different" }).success).toBe(false);
});
