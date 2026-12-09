"use client";

import { useState, type ClipboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Check, Circle, Eye, EyeOff, KeyRound, LoaderCircle } from "lucide-react";
import { ROUTES } from "@/shared/constants/route";
import { usePasswordReset } from "../hook/use-password-reset";
import { passwordRequirements } from "../schemas/password-reset.schema";

const inputClass = "w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900 transition focus:border-[#F79A38] focus:bg-white focus:outline-none focus:ring-4 focus:ring-orange-500/10 disabled:opacity-70 sm:text-sm";
const primaryClass = "flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#F79A38] px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-orange-500/20 transition hover:bg-[#e68826] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:opacity-70";
const secondaryClass = "min-h-10 rounded-lg px-2 text-sm font-semibold text-orange-800 hover:underline focus-visible:outline-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline";
const labelClass = "mb-2 block text-sm font-semibold text-slate-700";

const headings = {
  email: ["Quên mật khẩu?", "Nhập email đã xác minh của tài khoản HandyGo để nhận mã đặt lại mật khẩu."],
  otp: ["Xác minh mã OTP", "Nếu email đủ điều kiện, mã xác nhận sẽ được gửi. Vui lòng kiểm tra hộp thư đến hoặc thư rác."],
  password: ["Đặt mật khẩu mới", "Nhập và xác nhận mật khẩu mới cho tài khoản của bạn."],
  success: ["Đổi mật khẩu thành công", "Đăng nhập lại bằng số điện thoại và mật khẩu mới."],
} as const;

function PasswordField({ id, label, value, disabled, onChange }: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <div className="relative">
        <input
          id={id}
          className={`${inputClass} pr-12`}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          spellCheck={false}
          autoCapitalize="none"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-xl text-slate-600 hover:text-orange-700"
          aria-controls={id}
          aria-label={`${visible ? "Ẩn" : "Hiển thị"} ${label.toLowerCase()}`}
          onClick={() => setVisible(!visible)}
        >
          <Icon aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}

function NewPasswordForm({ busy, onSubmit, onRestart, onChange }: {
  busy: boolean;
  onSubmit: (password: string, confirmation: string) => Promise<void>;
  onRestart: () => void;
  onChange: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  return (
    <form className="space-y-4" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      void onSubmit(password, confirmation);
    }}>
      <PasswordField id="new-password" label="Mật khẩu mới" value={password} disabled={busy} onChange={(value) => {
        setPassword(value);
        onChange();
      }} />
      <ul className="grid gap-1.5 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600 sm:grid-cols-2" aria-label="Điều kiện mật khẩu">
        {passwordRequirements.map(({ label, check }) => {
          const met = password.length > 0 && check(password);
          const Icon = met ? Check : Circle;
          return (
            <li key={label} className={`flex items-center gap-2 ${met ? "text-emerald-800" : ""}`}>
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{met ? "Đạt: " : "Chưa đạt: "}</span>
              {label}
            </li>
          );
        })}
      </ul>
      <PasswordField id="confirm-password" label="Xác nhận mật khẩu mới" value={confirmation} disabled={busy} onChange={(value) => {
        setConfirmation(value);
        onChange();
      }} />
      <button type="submit" className={primaryClass} disabled={busy}>
        {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
        {busy ? "Đang đặt lại mật khẩu…" : "Đặt lại mật khẩu"}
      </button>
      <button type="button" className={secondaryClass} disabled={busy} onClick={onRestart}>Nhận mã mới</button>
    </form>
  );
}

export default function ForgotPasswordForm() {
  const flow = usePasswordReset();
  const busy = flow.pending !== null;
  const settlingReset = flow.pending === "reset" || flow.pending === "finish";
  const [heading, description] = headings[flow.step];

  function pasteOtp(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    flow.changeOtp(event.clipboardData.getData("text"));
  }

  return (
    <main className="flex min-h-dvh flex-col bg-gradient-to-br from-[#fff2e2] via-white to-orange-100 px-4 py-5 font-sans text-slate-800 sm:px-8 sm:py-7">
      {settlingReset ? (
        <Image src="/handygo-logo.svg" alt="HandyGo" width={150} height={40} className="h-auto w-28 sm:w-36" />
      ) : (
        <Link href={ROUTES.PUBLIC.HOME} className="w-fit rounded focus-visible:outline-2 focus-visible:outline-orange-600">
          <Image src="/handygo-logo.svg" alt="Trang chủ HandyGo" width={150} height={40} className="h-auto w-28 sm:w-36" />
        </Link>
      )}

      <div className="flex flex-1 items-center justify-center py-6">
        <section aria-labelledby="password-reset-heading" className="w-full max-w-[500px] rounded-3xl border border-slate-100 bg-white p-5 shadow-xl shadow-orange-950/10 sm:rounded-[36px] sm:p-8">
          <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-orange-100 text-orange-800">
            {flow.step === "success" ? <Check className="size-6" aria-hidden="true" /> : <KeyRound className="size-6" aria-hidden="true" />}
          </div>
          <h1 id="password-reset-heading" className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{heading}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          {flow.error && <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">{flow.error}</p>}

          <div className="mt-6">
            {flow.step === "email" && (
              <form className="space-y-4" noValidate aria-busy={busy} onSubmit={(event) => {
                event.preventDefault();
                void flow.sendOtp();
              }}>
                <div>
                  <label htmlFor="reset-email" className={labelClass}>Email đã đăng ký</label>
                  <input id="reset-email" type="email" autoComplete="email" className={inputClass} value={flow.email} disabled={busy} onChange={(event) => flow.changeEmail(event.target.value)} />
                </div>
                <button type="submit" className={primaryClass} disabled={busy}>
                  {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
                  {busy ? "Đang gửi mã…" : "Gửi mã xác nhận"}
                </button>
              </form>
            )}

            {flow.step === "otp" && (
              <form className="space-y-4" aria-busy={busy} onSubmit={(event) => {
                event.preventDefault();
                void flow.verifyOtp();
              }}>
                <p className="break-all text-sm text-slate-700">Email <strong>{flow.email}</strong></p>
                <div>
                  <label htmlFor="reset-otp" className={labelClass}>Mã OTP</label>
                  <input id="reset-otp" type="text" inputMode="numeric" autoComplete="one-time-code" className={`${inputClass} font-mono tracking-[0.28em]`} value={flow.otp} disabled={busy} onChange={(event) => flow.changeOtp(event.target.value)} onPaste={pasteOtp} />
                </div>
                <button type="submit" className={primaryClass} disabled={busy}>
                  {flow.pending === "verify" && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
                  {flow.pending === "verify" ? "Đang xác minh…" : "Xác minh mã"}
                </button>
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <button type="button" className={secondaryClass} disabled={busy} onClick={flow.editEmail}>Sửa email</button>
                  <button type="button" className={secondaryClass} disabled={busy || flow.resendSeconds > 0} onClick={() => void flow.sendOtp()}>
                    {flow.pending === "send" ? "Đang gửi lại…" : flow.resendSeconds > 0 ? `Gửi lại mã (${flow.resendSeconds}s)` : "Gửi lại mã"}
                  </button>
                </div>
              </form>
            )}

            {flow.step === "password" && (
              <NewPasswordForm busy={busy} onSubmit={flow.resetPassword} onRestart={flow.restartVerification} onChange={() => flow.setError("")} />
            )}

            {flow.step === "success" && (
              <button type="button" className={primaryClass} disabled={busy} onClick={() => void flow.finishReset()}>
                {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
                {busy ? "Đang chuyển về đăng nhập…" : "Thử lại và về đăng nhập"}
              </button>
            )}
          </div>

          {flow.step !== "success" && !settlingReset && (
            <Link href={ROUTES.AUTH.LOGIN} className="mt-6 inline-flex items-center gap-2 rounded text-sm font-semibold text-orange-800 hover:underline focus-visible:outline-2 focus-visible:outline-orange-600">
              <ArrowLeft className="size-4" aria-hidden="true" /> Quay về đăng nhập
            </Link>
          )}
        </section>
      </div>
    </main>
  );
}
