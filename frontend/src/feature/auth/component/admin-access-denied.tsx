"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import authApiRequest from "../api/auth.api";
import { clearAuthSessionCookies } from "@/shared/api/http";

export default function AdminAccessDenied({
  className = "",
  message = "Bạn không có quyền truy cập trang quản lý.",
  onSessionCleared,
}: {
  className?: string;
  message?: string;
  onSessionCleared?: () => void;
}) {
  const router = useRouter();
  const [isSwitching, setIsSwitching] = useState(false);
  const [cleanupError, setCleanupError] = useState("");

  const handleSwitchAccount = async () => {
    if (isSwitching) return;
    setIsSwitching(true);
    setCleanupError("");

    try {
      await authApiRequest.logout();
    } catch (error) {
      console.error("[auth] revoke session while switching account", error);
    }

    try {
      await clearAuthSessionCookies({ throwOnError: true });
      if (onSessionCleared) {
        onSessionCleared();
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch (error) {
      console.error("[auth] clear denied-session cookies", error);
      setCleanupError(
        "Không thể xóa phiên đăng nhập. Vui lòng thử lại.",
      );
      setIsSwitching(false);
    }
  };

  return (
    <main
      className={`flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center ${className}`}
    >
      <p className="text-sm font-medium text-slate-700">{message}</p>
      {cleanupError && (
        <p role="alert" className="text-sm text-rose-600">
          {cleanupError}
        </p>
      )}
      <button
        type="button"
        onClick={() => void handleSwitchAccount()}
        disabled={isSwitching}
        className="rounded-lg bg-[#FF5E14] px-4 py-2 text-sm font-semibold text-white disabled:opacity-70"
      >
        {isSwitching
          ? "Đang chuyển tài khoản..."
          : "Đăng nhập bằng tài khoản khác"}
      </button>
    </main>
  );
}
