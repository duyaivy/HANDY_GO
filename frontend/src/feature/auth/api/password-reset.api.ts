import http from "@/shared/api/http";
import type { SuccessResponse } from "@/shared/constants/type";

type ResetGrant = { resetToken: string; expiresIn: number };

function post<T>(endpoint: string, body: unknown, signal: AbortSignal) {
  return http.post<SuccessResponse<T>>(`auth/${endpoint}`, body, {
    skipAuthRefresh: true,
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
