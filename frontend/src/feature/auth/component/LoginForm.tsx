"use client";
import React, { useState } from "react";
import { Eye, EyeOff, Phone, Lock } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { HttpError } from "@/shared/api/http";
import { ROUTES } from "@/shared/constants/route";
import { useLoginMutation } from "../hook/use-auth";

export interface LoginFormProps {
  /** Đường dẫn file logo để bạn có thể tự đổi tên hoặc thay đổi file ảnh */
  logoSrc?: string;
  /** Đường dẫn file ảnh minh họa ở bên trái */
  bannerImageSrc?: string;
  onSuccess?: () => void;
  onSwitchToRegister?: () => void;
  onBackToHome?: () => void;
}

export const LoginForm: React.FC<LoginFormProps> = ({
  // 👉 BẠN CÓ THỂ ĐỔI TÊN HOẶC ĐƯỜNG DẪN ẢNH LOGO TẠI ĐÂY:
  logoSrc = "/handygo-logo.svg",
  // 👉 BẠN CÓ THỂ ĐỔI TÊN HOẶC ĐƯỜNG DẪN ẢNH MINH HỌA TẠI ĐÂY:
  bannerImageSrc = "/banner.png",

  onSuccess,
  onSwitchToRegister,
  onBackToHome,
}) => {
  const router = useRouter();

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [remember30Days, setRemember30Days] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const loginMutation = useLoginMutation();
  const isLoading = loginMutation.isPending;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginError("");

    try {
      await loginMutation.mutateAsync({
        phone: phone.trim(),
        password,
      });

      // Cookie HttpOnly được thiết lập bởi /api/auth/login.
      // Không lưu token vào localStorage.
      if (onSuccess) {
        onSuccess();
      } else {
        router.replace("/manager/dashboard");
        router.refresh();
      }
    } catch (error) {
      setLoginError(
        error instanceof HttpError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Đăng nhập thất bại. Vui lòng thử lại.",
      );
    }
  };

  return (
    <div className="relative min-h-dvh w-full overflow-x-hidden bg-white font-sans text-slate-800 selection:bg-orange-100 selection:text-orange-900 flex items-center justify-center">
      {/* ================= BACKGROUND LƯỢN SÓNG CAM UỐN LƯỢN NHIỀU HƠN ================= */}
      <div className="absolute inset-0 w-full h-full pointer-events-none overflow-hidden z-0 hidden lg:block">
        <svg
          className="w-full h-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Đốm màu pastel kem mềm mại làm nền cho hình ảnh minh họa bên trái */}
          <path
            d="M 120 480 C 60 280 220 140 400 170 C 580 200 680 340 640 540 C 600 730 420 770 260 720 C 150 680 130 570 120 480 Z"
            fill="#FFF2E2"
            opacity="0.85"
          />

          {/* Lớp sóng phụ mờ màu cam nhạt tạo chiều sâu và độ cong đa tầng */}
          <path
            d="M 980 0 C 1040 160 880 260 760 380 C 630 500 480 490 320 620 C 190 730 90 790 0 830 L 0 900 L 1440 900 L 1440 0 Z"
            fill="#FCA846"
            opacity="0.4"
          />

          {/* Dải sóng chính màu cam vàng uốn lượn cong sâu và mềm mại hơn */}
          <path
            d="M 920 0 C 970 190 850 310 740 420 C 620 540 420 530 260 670 C 140 770 70 820 0 870 L 0 900 L 1440 900 L 1440 0 Z"
            fill="#F79A38"
          />

          {/* Điểm nhấn vòm sóng đáy phụ bên trái tạo nhịp điệu uốn lượn */}
          <path
            d="M 0 760 C 140 760 260 840 380 900 L 0 900 Z"
            fill="#F79A38"
            opacity="0.75"
          />
        </svg>
      </div>

      {/* ================= KHUNG NỘI DUNG CHÍNH (VỪA KHÍT 1 MÀN HÌNH 100VH) ================= */}
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[1380px] flex-col px-4 py-4 sm:px-6 sm:py-6 lg:min-h-dvh lg:px-8 lg:py-7">
        {/* THANH TOP HEADER: NÚT QUAY LẠI VÀ LOGO */}
        <div className="flex shrink-0 items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Nút quay lại Landing Page */}
            {/* <button
              type="button"
              onClick={(e) => {
                if (onBackToHome) {
                  e.preventDefault();
                  onBackToHome();
                } else {
                  router.push("/");
                }
              }}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/90 backdrop-blur-sm border border-slate-200/80 shadow-xs hover:shadow-md text-slate-700 hover:text-[#FF5E14] hover:border-orange-300 flex items-center justify-center transition-all cursor-pointer group active:scale-95 shrink-0"
              title="Quay lại trang chủ"
              aria-label="Quay lại trang chủ"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5 transition-transform group-hover:-translate-x-0.5" />
            </button> */}

            {/* 👉 KHU VỰC LOGO: Bạn có thể đổi tên file ảnh tại biến logoSrc hoặc thuộc tính src="/handygo-logo.svg" */}
            <Link
              href="/"
              onClick={(e) => {
                if (onBackToHome) {
                  e.preventDefault();
                  onBackToHome();
                }
              }}
              className="flex items-center gap-2 cursor-pointer select-none group"
              title="HandyGo"
            >
              <Image
                src={logoSrc}
                alt="HandyGo Logo"
                width={150}
                height={40}
                className="h-auto w-28 object-contain select-none drop-shadow-xs sm:w-36 lg:w-40"
              />
            </Link>
          </div>

          {/* <div className="text-xs font-semibold text-slate-500 bg-white/70 backdrop-blur-xs px-3.5 py-1.5 rounded-full border border-slate-200/60 hidden sm:block">
            Hỗ trợ khách hàng:{" "}
            <span className="text-[#F79A38] font-bold">1900 6868</span>
          </div> */}
        </div>

        {/* THÂN GIỮA: CỘT TRÁI (HÌNH ẢNH THỢ) & CỘT PHẢI (FORM CARD ĐĂNG NHẬP) */}
        <div className="flex w-full flex-1 flex-col items-center justify-center gap-6 py-6 sm:py-8 lg:flex-row lg:justify-between lg:gap-8 lg:py-4 xl:gap-12">
          {/* ================= CỘT TRÁI: HÌNH ẢNH MINH HỌA ================= */}
          <motion.div
            initial={{ opacity: 0, x: -25 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="hidden w-full flex-col items-center justify-center p-2 lg:flex lg:w-[50%] xl:p-4"
          >
            <div className="relative w-full max-w-[1000px] flex items-center justify-center">
              <div className="relative flex w-full -translate-x-3 -translate-y-6 items-center justify-center transition-transform hover:scale-[1.01] xl:-translate-x-8 xl:-translate-y-12">
                <img
                  src={bannerImageSrc}
                  alt="Handy Service"
                  onError={(e) => {
                    if (
                      !e.currentTarget.src.endsWith(
                        "/handyservice_flat_bg_FA984D_fixed.png",
                      )
                    ) {
                      e.currentTarget.src =
                        "/handyservice_flat_bg_FA984D_fixed.png";
                    }
                  }}
                  className="w-full h-auto max-h-[350px] sm:max-h-[400px] lg:max-h-[440px] object-contain select-none drop-shadow-md"
                />
              </div>
            </div>
          </motion.div>

          {/* ================= CỘT PHẢI: FORM CARD TRẮNG NỔI TRÊN NỀN CAM ================= */}
          <motion.div
            initial={{ opacity: 0, x: 25 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="flex w-full max-w-[520px] flex-col items-center justify-center lg:w-[48%] lg:max-w-none lg:items-end xl:w-[45%]"
          >
            {/* THẺ TRẮNG CHỨA FORM (Kích thước to hơn, bo góc mềm mại, sang trọng) */}
            <div className="w-full max-w-[500px] rounded-3xl border border-slate-100 bg-white p-5 shadow-xl shadow-slate-900/5 sm:rounded-[36px] sm:p-8 lg:border-white/70 lg:p-8 lg:shadow-2xl lg:shadow-orange-950/20 xl:p-10">
              {/* TIÊU ĐỀ "Welcome Back" NGHỆ THUẬT */}
              <div className="mb-6 text-center sm:mb-7">
                <h1 className="text-3xl sm:text-4xl font-black text-[#F79A38] tracking-tight italic font-serif leading-tight">
                  Welcome Back
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-1.5 font-medium">
                  Vui lòng đăng nhập vào tài khoản HandyGo
                </p>
              </div>

              {/* FORM NHẬP THÔNG TIN */}
              <form
                onSubmit={handleSubmit}
                className="space-y-4 sm:space-y-4.5"
              >
                {/* FIELD SỐ ĐIỆN THOẠI */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5 text-left">
                    Số điện thoại
                  </label>
                  <div className="relative">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                      <Phone className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <input
                      type="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912345678"
                      required
                      className="w-full pl-11 pr-4 py-3 sm:py-3.5 bg-slate-50/80 hover:bg-white focus:bg-white border border-slate-200 focus:border-[#F79A38] rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-orange-500/10 transition-all shadow-2xs"
                    />
                  </div>
                </div>

                {/* FIELD PASSWORD */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5 text-left">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                      <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <input
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="w-full pl-11 pr-11 py-3 sm:py-3.5 bg-slate-50/80 hover:bg-white focus:bg-white border border-slate-200 focus:border-[#F79A38] rounded-2xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-orange-500/10 transition-all tracking-wider shadow-2xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1 transition-colors cursor-pointer"
                      aria-label={
                        showPassword ? "Ẩn mật khẩu" : "Hiển thị mật khẩu"
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4 sm:w-5 sm:h-5" />
                      ) : (
                        <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* GHI NHỚ VÀ QUÊN MẬT KHẨU */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={remember30Days}
                      onChange={(e) => setRemember30Days(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#F79A38] focus:ring-[#F79A38] accent-[#F79A38] cursor-pointer"
                    />
                    <span className="text-xs sm:text-[13px] text-slate-600 font-medium">
                      Ghi nhớ đăng nhập
                    </span>
                  </label>

                  <a
                    href={ROUTES.AUTH.FORGOT_PASSWORD}
                    className="text-xs sm:text-[13px] font-semibold text-[#F79A38] hover:text-[#d97c1d] hover:underline transition-colors"
                  >
                    Quên mật khẩu?
                  </a>
                </div>

                {loginError && (
                  <p role="alert" className="text-sm text-red-600">
                    {loginError}
                  </p>
                )}

                {/* NÚT ĐĂNG NHẬP MÀU VÀNG CAM BO TRÒN THEO ẢNH MẪU */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3.5 sm:py-4 px-6 rounded-2xl bg-[#F79A38] hover:bg-[#e68826] active:scale-[0.99] text-white font-bold text-sm sm:text-base shadow-lg shadow-orange-500/30 transition-all flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer mt-2"
                >
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <span>Đăng nhập</span>
                  )}
                </button>
              </form>

              {/* DÒNG PHÂN CÁCH HOẶC */}
              <div className="relative my-5 flex items-center justify-center">
                <div className="border-t border-slate-200 w-full" />
                <span className="absolute bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  HOẶC
                </span>
              </div>

              {/* NÚT ĐĂNG NHẬP GOOGLE (ĐẶT Ở DƯỚI CÙNG THEO YÊU CẦU) */}
              <button
                type="button"
                disabled
                title="Đăng nhập Google chưa được tích hợp"
                className="w-full py-3 sm:py-3.5 px-4 border border-slate-200 rounded-2xl text-xs sm:text-sm font-semibold text-slate-700 flex items-center justify-center gap-3 transition-all shadow-xs opacity-60 cursor-not-allowed"
              >
                <svg
                  className="w-4 h-4 sm:w-5 sm:h-5 shrink-0"
                  viewBox="0 0 24 24"
                >
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>Đăng nhập với Google</span>
              </button>
            </div>

            {/* DÒNG FOOTER DƯỚI CARD NẰM TRÊN NỀN CAM (Đúng theo ảnh mẫu) */}
            <div className="mt-4 w-full max-w-[500px] space-y-1 text-center text-xs font-medium text-slate-600 sm:text-[13px] lg:text-left lg:text-white/95 lg:drop-shadow-xs">
              {/* <div>
                Cần hỗ trợ?{" "}
                <span className="font-bold underline cursor-pointer hover:text-white">
                  Hotline 1900 6868
                </span>
              </div> */}
              <div>
                Chưa có tài khoản?{" "}
                {onSwitchToRegister ? (
                  <button
                    type="button"
                    onClick={onSwitchToRegister}
                    className="cursor-pointer font-bold text-[#e68826] underline hover:text-orange-700 lg:text-white lg:hover:text-amber-100"
                  >
                    Đăng ký ngay
                  </button>
                ) : (
                  <a
                    href="/register"
                    className="font-bold text-[#e68826] underline hover:text-orange-700 lg:text-white lg:hover:text-amber-100"
                  >
                    Đăng ký ngay
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        </div>

        {/* COPYRIGHT CHÂN TRANG */}
        <div className="shrink-0 pb-1 text-center text-[11px] text-slate-400">
          © {new Date().getFullYear()} HandyGo Inc. Tiện ích sửa chữa tận tâm.
        </div>
      </div>
    </div>
  );
};

export default LoginForm;
