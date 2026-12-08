"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { clearAuthSessionCookies, HttpError } from "@/shared/api/http";
import { ROUTES } from "@/shared/constants/route";
import { isRejectedResetGrant, passwordResetApi } from "../api/password-reset.api";
import { passwordResetSchema, resetEmailSchema, resetOtpSchema } from "../schemas/password-reset.schema";

const RESEND_COOLDOWN_MS = 60_000;

type Step = "email" | "otp" | "password" | "success";
type Operation = "send" | "verify" | "reset" | "finish";

function secondsUntil(timestamp: number) {
  return Math.max(0, Math.ceil((timestamp - Date.now()) / 1000));
}

function errorMessage(error: unknown) {
  if (!(error instanceof HttpError)) return "Không thể kết nối. Vui lòng thử lại.";
  if (error.status === 429) return "Quá nhiều yêu cầu. Vui lòng thử lại sau.";
  if (error.status === 400 && typeof error.payload.message === "string") {
    return error.payload.message;
  }
  return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
}

export function usePasswordReset() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Operation | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const cooldowns = useRef(new Map<string, number>());
  const requestRef = useRef<AbortController | null>(null);
  const grant = useRef<{ token: string; expiresAt: number } | null>(null);

  useEffect(() => () => {
    requestRef.current?.abort();
    grant.current = null;
  }, []);

  useEffect(() => {
    if (step !== "otp") return;

    const timer = window.setInterval(() => {
      const seconds = secondsUntil(resendAt);
      setResendSeconds(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [resendAt, step]);

  async function run(operation: Operation, action: (signal: AbortSignal) => Promise<void>) {
    if (requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    setPending(operation);
    setError("");

    try {
      await action(request.signal);
    } catch (error) {
      if (!request.signal.aborted) setError(errorMessage(error));
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setPending(null);
    }
  }

  function changeEmail(value: string) {
    setEmail(value);
    setError("");
  }

  function changeOtp(value: string) {
    setOtp(value.replace(/[^0-9]/g, "").slice(0, 6));
    setError("");
  }

  function editEmail() {
    if (requestRef.current) return;
    setOtp("");
    setError("");
    setStep("email");
  }

  function openOtp(deadline: number, message = "") {
    grant.current = null;
    setOtp("");
    setError(message);
    setResendAt(deadline);
    setResendSeconds(secondsUntil(deadline));
    setStep("otp");
  }

  async function sendOtp() {
    if (requestRef.current) return;

    const result = resetEmailSchema.safeParse(email);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    const deadline = cooldowns.current.get(result.data) ?? 0;
    if (deadline > Date.now()) {
      setEmail(result.data);
      openOtp(deadline);
      return;
    }

    await run("send", async (signal) => {
      await passwordResetApi.sendOtp(result.data, signal);
      if (signal.aborted) return;

      const resendAt = Date.now() + RESEND_COOLDOWN_MS;
      cooldowns.current.set(result.data, resendAt);
      setEmail(result.data);
      openOtp(resendAt);
    });
  }

  async function verifyOtp() {
    if (requestRef.current) return;

    const result = resetOtpSchema.safeParse(otp);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    await run("verify", async (signal) => {
      const { payload } = await passwordResetApi.verifyOtp(email, result.data, signal);
      if (signal.aborted) return;

      const resetToken = payload?.data?.resetToken;
      const expiresIn = payload?.data?.expiresIn;
      if (typeof resetToken !== "string" || !resetToken ||
          typeof expiresIn !== "number" || !Number.isFinite(expiresIn) || expiresIn <= 0) {
        setError("Máy chủ trả về mã đặt lại mật khẩu không hợp lệ. Vui lòng yêu cầu mã mới.");
        return;
      }

      grant.current = { token: resetToken, expiresAt: Date.now() + expiresIn * 1000 };
      setOtp("");
      setStep("password");
    });
  }

  async function finish(signal: AbortSignal) {
    try {
      await clearAuthSessionCookies({ throwOnError: true, signal });
    } catch {
      if (!signal.aborted) setError("Không thể xóa phiên trên trình duyệt. Vui lòng thử lại.");
      return;
    }
    if (signal.aborted) return;
    toast.success("Đổi mật khẩu thành công. Vui lòng đăng nhập lại.");
    router.replace(ROUTES.AUTH.LOGIN);
  }

  async function resetPassword(password: string, confirmation: string) {
    if (requestRef.current) return;

    const verified = grant.current;
    if (!verified || Date.now() >= verified.expiresAt) {
      openOtp(resendAt, "Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới.");
      return;
    }

    const result = passwordResetSchema.safeParse({ password, confirmation });
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    await run("reset", async (signal) => {
      try {
        await passwordResetApi.resetPassword(verified.token, result.data.password, signal);
      } catch (error) {
        if (!isRejectedResetGrant(error)) throw error;
        if (!signal.aborted) {
          openOtp(resendAt, "Mã đặt lại mật khẩu không còn hiệu lực. Vui lòng yêu cầu mã mới.");
        }
        return;
      }
      if (signal.aborted) return;

      grant.current = null;
      setStep("success");
      setEmail("");
      cooldowns.current.clear();
      await finish(signal);
    });
  }

  return {
    step, email, otp, error, pending, resendSeconds,
    setError, changeEmail, changeOtp, editEmail, sendOtp, verifyOtp, resetPassword,
    restartVerification: () => {
      if (!requestRef.current) openOtp(resendAt);
    },
    finishReset: () => run("finish", finish),
  };
}
