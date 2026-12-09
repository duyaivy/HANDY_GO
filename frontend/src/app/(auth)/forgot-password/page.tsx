import type { Metadata } from "next";
import ForgotPasswordForm from "@/feature/auth/component/ForgotPasswordForm";

export const metadata: Metadata = { title: "Quên mật khẩu | HandyGo" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
