import http, { HttpError } from "@/shared/api/http";
import type { SuccessResponse } from "@/shared/constants/type";

type ResetGrant = { resetToken: string; expiresIn: number };

// The reset endpoint uses VALIDATION_ERROR for both grant and password errors.
const resetGrantErrors = new Set([
  "Mã xác thực đặt lại mật khẩu không hợp lệ hoặc không tồn tại.",
  "Mã xác thực đặt lại mật khẩu đã hết hạn.",
  "Mã xác thực đặt lại mật khẩu đã được sử dụng.",
  "Mã xác thực đặt lại mật khẩu đã được sử dụng hoặc đã hết hạn.",
]);

export function isRejectedResetGrant(error: unknown) {
  return error instanceof HttpError &&
    error.status === 400 &&
    error.payload.code === "VALIDATION_ERROR" &&
    typeof error.payload.message === "string" &&
    resetGrantErrors.has(error.payload.message);
}

function post<T>(endpoint: string, body: unknown, signal: AbortSignal) {
  return http.post<SuccessResponse<T>>(`auth/${endpoint}`, body, {
    skipAuthRefresh: true,
    skipForbiddenToast: true,
    credentials: "omit",
    cache: "no-store",
    signal,
  });
}

export const passwordResetApi = {
  sendOtp: (email: string, signal: AbortSignal) =>
    post<null>("forgot-password", { email }, signal),
  verifyOtp: (email: string, otp: string, signal: AbortSignal) =>
    post<ResetGrant>("verify-reset-otp", { email, otp }, signal),
  resetPassword: (resetToken: string, newPassword: string, signal: AbortSignal) =>
    post<null>("reset-password", { resetToken, newPassword }, signal),
};
