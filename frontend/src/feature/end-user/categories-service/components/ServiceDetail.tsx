"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  FileText,
  Layers3,
  Share2,
  Smartphone,
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";

import {
  useServiceDetailQuery,
  useServiceListQuery,
} from "@/feature/services/hooks/use-services";
import { usePublicServiceWorkerCountsQuery } from "../hooks/use-public-workers";

import { Skeleton } from "@/components/ui/skeleton";
import { CategoryServiceNavbar } from "./CategoryServiceNavbar";
import { DownloadAppSection } from "./DownloadAppSection";
import { Footer } from "@/feature/landing-page/components/Footer";
import { DownloadModal } from "@/feature/landing-page/components/DownloadModal";
import {
  PublicServiceCard,
  PublicServiceCardSkeleton,
} from "./PublicServiceCard";
import { SafeServiceImage } from "./SafeServiceImage";
import { ServiceWorkersSection } from "./ServiceWorkersSection";
import { ServiceReviewsSection } from "./ServiceReviewsSection";
import { WorkerProfileModal } from "./WorkerProfileModal";
import {
  formatPublicServicePriceRange,
  PUBLIC_PRICE_CONTACT_LABEL,
  readServicesListReturnHref,
} from "../utils/public-service-utils";

async function copyUrlToClipboard(url: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = url;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export const ServiceDetail: React.FC = () => {
  const router = useRouter();
  const params = useParams<{ id: string }>();

  const id = params.id;

  const [prevServiceId, setPrevServiceId] = useState(id);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  if (prevServiceId !== id) {
    setPrevServiceId(id);
    setSelectedWorkerId(null);
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Lấy thông tin chi tiết dịch vụ
  const {
    data: service,
    isPending,
    isError,
    refetch,
  } = useServiceDetailQuery(id);

  const isCategoryActive = service?.category?.isActive !== false;
  const isActiveService = Boolean(service?.isActive) && isCategoryActive;
  const isUnavailableService = isError || !service || !isActiveService;

  // Lấy danh sách dịch vụ cùng danh mục (chỉ gọi khi dịch vụ và danh mục đang hoạt động)
  const relatedQuery = useServiceListQuery(
    {
      page: "1",
      limit: "12",
      isActive: "true",
      ...(service?.categoryId ? { categoryId: service.categoryId } : {}),
    },
    Boolean(isActiveService && service?.categoryId),
  );

  // Chỉ giữ dịch vụ cùng danh mục,
  // loại bỏ dịch vụ hiện tại
  const relatedServices = useMemo(
    () =>
      (relatedQuery.data?.data ?? [])
        .filter((item) => item.id !== id && item.categoryId === service?.categoryId)
        .slice(0, 4),
    [id, relatedQuery.data?.data, service?.categoryId],
  );

  const relatedServiceIds = useMemo(
    () => relatedServices.map((item) => item.id),
    [relatedServices],
  );

  const relatedWorkerCountsQuery = usePublicServiceWorkerCountsQuery(
    relatedServiceIds,
    isActiveService && relatedServiceIds.length > 0,
  );

  const handleNavigateHome = () => {
    router.push("/");
  };

  const handleBack = () => {
    router.push(readServicesListReturnHref());
  };

  const handleSelectService = (serviceId: string) => {
    router.push(`/services/${serviceId}`);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const handleDownloadApp = () => {
    setIsDownloadModalOpen(true);
  };

  const handleScrollToDownloadSection = () => {
    document.getElementById("download-app")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleScrollToWorkersSection = () => {
    document.getElementById("service-workers")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleShareUrl = async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    if (!shareUrl) return;

    const copied = await copyUrlToClipboard(shareUrl);
    if (copied) {
      setCopiedUrl(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUrl(false);
      }, 2500);
      toast.success("Đã sao chép liên kết dịch vụ");
    } else {
      toast.error("Không thể sao chép liên kết. Vui lòng thử lại.");
    }
  };

  const categoryName = service?.category?.name?.trim() || null;
  const priceRange = service ? formatPublicServicePriceRange(service) : null;

  return (
    <div className="flex min-h-screen flex-col min-w-0 overflow-x-clip bg-white font-sans text-[#0F1B33]">
      {/* NAVBAR */}
      <CategoryServiceNavbar
        currentView="discovery"
        onSelectView={handleBack}
        onNavigateHome={handleNavigateHome}
      />

      <main className="flex-1">
        {/* CHI TIẾT DỊCH VỤ */}
        <section className="bg-gradient-to-b from-[#F5F7FC] via-[#FAFBFE] to-white py-6 sm:py-10 lg:py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            {isPending ? (
              // LOADING
              <div className="space-y-8">
                <div className="space-y-3">
                  <Skeleton className="h-8 w-40 rounded-full" />
                  <Skeleton className="h-12 w-80 max-w-full" />
                  <Skeleton className="h-5 w-96 max-w-full" />
                </div>

                <div className="grid gap-10 rounded-[28px] border border-slate-100 bg-white p-6 shadow-sm lg:grid-cols-2 lg:p-10">
                  <Skeleton className="aspect-[4/3] w-full rounded-3xl" />

                  <div className="space-y-6">
                    <Skeleton className="h-8 w-32 rounded-full" />
                    <Skeleton className="h-10 w-3/4" />
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-32 w-full rounded-2xl" />
                  </div>
                </div>
              </div>
            ) : isUnavailableService ? (
              // ERROR OR INACTIVE
              <div className="flex min-h-[420px] flex-col items-center justify-center rounded-3xl border border-slate-100 bg-white p-5 text-center shadow-sm sm:p-8">
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-500">
                  <AlertCircle size={30} />
                </div>

                <h1 className="text-xl font-bold">
                  Không thể tải thông tin dịch vụ
                </h1>

                <p className="mt-3 max-w-md text-sm leading-6 text-slate-500">
                  {service && (!service.isActive || service.category?.isActive === false)
                    ? "Dịch vụ hiện không khả dụng hoặc đã ngừng cung cấp."
                    : "Dịch vụ không tồn tại hoặc đã xảy ra lỗi khi tải dữ liệu."}
                </p>

                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void refetch()}
                    className="rounded-full border border-slate-200 px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Thử lại
                  </button>

                  <button
                    type="button"
                    onClick={handleBack}
                    className="inline-flex items-center gap-2 rounded-full bg-[#FF5E14] px-6 py-3 text-sm font-bold text-white hover:bg-[#E9500B]"
                  >
                    <ArrowLeft size={18} />
                    Quay lại dịch vụ
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* TIÊU ĐỀ */}
                <div className="mb-6 min-w-0 sm:mb-8">
                  <span className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#FFE9DD] px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#FF5E14]">
                    <Wrench size={14} />
                    Dịch vụ HandyGo
                  </span>

                  <h1 className="break-words text-2xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                    {service.name}
                  </h1>

                  <p className="mt-3 text-sm leading-7 text-slate-500 sm:text-base">
                    Khám phá thông tin dịch vụ và trải nghiệm đặt lịch tiện lợi
                    trên ứng dụng HandyGo.
                  </p>
                </div>

                {/* CARD CHI TIẾT */}
                <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_20px_60px_rgba(15,27,51,0.06)] sm:rounded-[32px] sm:p-8 lg:p-10">
                  <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2 lg:items-center lg:gap-14">
                    {/* ẢNH DỊCH VỤ */}
                    <div className="min-w-0 rounded-2xl border border-[#E3EAF6] bg-[#EEF3FB] p-2 sm:rounded-[28px] sm:p-4">
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-white sm:rounded-3xl">
                        <SafeServiceImage
                          src={service.iconUrl}
                          alt={service.name}
                          iconSize={40}
                          fallbackText="Chưa có hình ảnh"
                          loading="eager"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    </div>

                    {/* THÔNG TIN */}
                    <div className="min-w-0 flex flex-col">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        {categoryName ? (
                          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[#FFE9DD] px-3.5 py-1.5 text-sm font-bold text-[#FF5E14]">
                            <Layers3 size={15} />
                            {categoryName}
                          </span>
                        ) : (
                          <span />
                        )}

                        <button
                          type="button"
                          onClick={() => void handleShareUrl()}
                          title={copiedUrl ? "Đã sao chép liên kết" : "Chia sẻ dịch vụ"}
                          aria-label={copiedUrl ? "Đã sao chép liên kết" : "Chia sẻ dịch vụ"}
                          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:border-orange-200 hover:bg-[#FFF6EF] hover:text-[#FF5E14]"
                        >
                          {copiedUrl ? (
                            <Check size={16} className="text-emerald-600" />
                          ) : (
                            <Share2 size={16} />
                          )}
                        </button>
                      </div>

                      <h2 className="break-words text-2xl font-black leading-tight sm:text-3xl lg:text-4xl">
                        {service.name}
                      </h2>

                      <div className="my-6 h-px bg-slate-100" />

                      {/* DANH MỤC */}
                      <div className="mb-6 flex min-w-0 items-start gap-3 sm:gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFE9DD] text-[#FF5E14]">
                          <Layers3 size={20} />
                        </div>

                        <div>
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Danh mục dịch vụ
                          </p>

                          <p className="font-bold">
                            {categoryName ?? "Chưa phân loại"}
                          </p>
                        </div>
                      </div>

                      {/* MÔ TẢ */}
                      <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFE9DD] text-[#FF5E14]">
                          <FileText size={20} />
                        </div>

                        <div className="min-w-0">
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Mô tả dịch vụ
                          </p>

                          <p className="whitespace-pre-line break-words text-sm leading-7 text-slate-600 sm:text-[15px]">
                            {service.description ||
                              "Chưa có mô tả cho dịch vụ này."}
                          </p>
                        </div>
                      </div>

                      {/* KHOẢNG GIÁ THAM KHẢO */}
                      <div className="mt-6 flex min-w-0 items-start gap-3 sm:gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFE9DD] text-[#FF5E14]">
                          <Banknote size={20} />
                        </div>

                        <div className="min-w-0">
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Khoảng giá tham khảo
                          </p>

                          {priceRange ? (
                            <p className="break-words text-lg font-extrabold tabular-nums text-[#FF5E14] sm:text-xl">
                              {priceRange}
                            </p>
                          ) : (
                            <p className="break-words text-sm font-bold text-[#FF5E14] sm:text-base">
                              {PUBLIC_PRICE_CONTACT_LABEL}
                            </p>
                          )}

                          <p className="mt-1 text-xs leading-5 text-slate-500">
                            Giá thực tế phụ thuộc vào tình trạng thiết bị và báo
                            giá của thợ.
                          </p>
                        </div>
                      </div>

                      {/* GIỚI THIỆU TẢI APP */}
                      <div className="mt-6 rounded-2xl border border-orange-100 bg-[#FFF6EF] p-4 sm:mt-8 sm:p-5">
                        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFE3D0] text-[#FF5E14]">
                            <Smartphone size={22} />
                          </div>

                          <div>
                            <h3 className="font-extrabold">
                              Đặt dịch vụ dễ dàng với HandyGo
                            </h3>

                            <p className="mt-1.5 text-sm leading-6 text-slate-600">
                              Tải ứng dụng HandyGo để đặt thợ, quản lý lịch hẹn
                              và theo dõi tiến độ ngay trên điện thoại của bạn.
                            </p>
                          </div>
                        </div>

                        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                          <button
                            type="button"
                            onClick={handleDownloadApp}
                            className="group inline-flex h-12 w-full cursor-pointer items-center justify-center gap-3 rounded-full bg-[#FFBA08] py-1.5 pl-1.5 pr-5 text-sm font-bold text-slate-950 shadow-sm transition-all duration-300 hover:bg-[#FFCA36] hover:shadow-md active:scale-[0.97] sm:w-auto"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src="/ggplay.svg"
                                alt="Google Play"
                                className="h-6 w-6 object-contain"
                              />
                            </span>
                            <span className="whitespace-nowrap">
                              Tải ứng dụng
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={handleScrollToWorkersSection}
                            className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-orange-200 bg-white px-5 text-sm font-bold text-[#FF5E14] transition-colors hover:border-[#FF5E14] hover:bg-orange-50 sm:w-auto"
                          >
                            <Users size={17} aria-hidden="true" />
                            <span className="whitespace-nowrap">
                              Xem danh sách thợ
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* NÚT QUAY LẠI */}
                <button
                  type="button"
                  onClick={handleBack}
                  className="mt-7 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-500 transition-colors hover:text-[#FF5E14]"
                >
                  <ArrowLeft size={18} />
                  Quay lại danh sách dịch vụ
                </button>
              </>
            )}
          </div>
        </section>

        {/* DANH SÁCH THỢ CUNG CẤP DỊCH VỤ */}
        {!isUnavailableService && service && (
          <ServiceWorkersSection
            key={service.id}
            serviceId={service.id}
            onSelectWorker={setSelectedWorkerId}
          />
        )}

        {!isUnavailableService && service?.id === id && (
          <ServiceReviewsSection
            key={`reviews:${id}`}
            serviceId={id}
            onOpenDownload={handleDownloadApp}
          />
        )}

        {/* DỊCH VỤ LIÊN QUAN - CÙNG DANH MỤC */}
        {!isUnavailableService && service && (
          <section className="border-t border-slate-100 bg-[#F8F9FB] py-10 sm:py-14 lg:py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              {/* HEADER */}
              <div className="mb-7 flex flex-wrap items-start justify-between gap-4 sm:mb-9 sm:items-end sm:gap-5">
                <div>
                  <div className="mb-3 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#FF5E14]">
                    <Sparkles size={16} />
                    Có thể bạn quan tâm
                  </div>

                  <h2 className="break-words text-xl font-black tracking-tight sm:text-2xl lg:text-3xl">
                    Dịch vụ liên quan
                  </h2>

                  <p className="mt-2 text-sm text-slate-500">
                    Khám phá thêm các dịch vụ thuộc danh mục{" "}
                    <span className="font-semibold text-[#FF5E14]">
                      {categoryName ?? "hiện tại"}
                    </span>
                    .
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleBack}
                  className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold text-[#FF5E14] hover:text-[#E9500B]"
                >
                  Xem tất cả dịch vụ
                  <ArrowRight size={17} />
                </button>
              </div>

              {/* LOADING */}
              {relatedQuery.isPending || relatedQuery.isFetching ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <PublicServiceCardSkeleton key={index} />
                  ))}
                </div>
              ) : relatedQuery.isError ? (
                // ERROR
                <div className="rounded-2xl bg-white p-8 text-center">
                  <p className="text-sm text-slate-500">
                    Chưa thể tải các dịch vụ liên quan.
                  </p>

                  <button
                    type="button"
                    onClick={() => void relatedQuery.refetch()}
                    className="mt-3 text-sm font-bold text-[#FF5E14]"
                  >
                    Thử lại
                  </button>
                </div>
              ) : relatedServices.length === 0 ? (
                // EMPTY
                <div className="rounded-2xl bg-white p-10 text-center">
                  <Layers3 size={32} className="mx-auto mb-3 text-[#FF5E14]" />

                  <p className="font-semibold text-slate-700">
                    Chưa có dịch vụ liên quan trong danh mục này.
                  </p>
                </div>
              ) : (
                // DANH SÁCH DỊCH VỤ LIÊN QUAN
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
                  {relatedServices.map((item) => (
                    <PublicServiceCard
                      key={item.id}
                      service={item}
                      fallbackCategoryName={categoryName}
                      workerCount={relatedWorkerCountsQuery.data?.[item.id]}
                      workerCountLoading={
                        relatedWorkerCountsQuery.isPending &&
                        relatedServiceIds.length > 0
                      }
                      onSelect={handleSelectService}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* BANNER TẢI ỨNG DỤNG CÓ SẴN */}
        <DownloadAppSection />
        <Footer onOpenDownload={handleScrollToDownloadSection} />
      </main>

      <DownloadModal
        isOpen={isDownloadModalOpen}
        onClose={() => setIsDownloadModalOpen(false)}
      />

      {!isUnavailableService && service && (
        <WorkerProfileModal
          key={`${selectedWorkerId ?? "closed"}:${service.id}`}
          workerId={selectedWorkerId}
          currentServiceId={service.id}
          currentServiceName={service.name}
          open={Boolean(selectedWorkerId)}
          onClose={() => setSelectedWorkerId(null)}
          onOpenDownload={handleDownloadApp}
        />
      )}
    </div>
  );
};

export default ServiceDetail;

