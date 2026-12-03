"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
} from "lucide-react";

import CustomerDetailModal from "@/feature/users/customers/components/customer-detail";
import { useOrderUsersQuery } from "@/feature/users/hooks/use-users";
import WorkerDetailModal from "@/feature/users/workers/components/worker-detail";

import {
  DISPUTE_PREVIOUS_STATUS_OPTIONS,
  DISPUTE_SORT_BY_OPTIONS,
  getVisiblePages,
} from "../dispute-utils";
import { toDisputedAtMs } from "../dispute-pending-storage";
import {
  useDisputeByOrderQuery,
  useDisputeListQuery,
  useDisputeOrderDetailQuery,
  useDisputeReconciliationListQuery,
  useResolveDisputeMutation,
} from "../hooks/use-disputes";
import type {
  AdminDisputeItem,
  DisputePreviousStatus,
  DisputeQuery,
  DisputeSortBy,
  ResolveDisputePayload,
  SortOrder,
} from "../types";

import DisputeDetailModal from "./dispute-detail-modal";
import DisputeReconciliationPanel from "./dispute-reconciliation-panel";
import DisputesTable from "./dispute-table";

const PAGE_SIZE = 10;

type ActiveSection = "queue" | "reconciliations";

export default function DisputeManagement() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetOrderId = searchParams.get("orderId")?.trim() ?? "";
  const targetOrderCode = searchParams.get("orderCode")?.trim() ?? "";
  const hasTarget = searchParams.has("orderId") || searchParams.has("orderCode");
  const hasValidTarget = Boolean(targetOrderId && targetOrderCode);
  const targetDisputeQuery = useDisputeByOrderQuery(
    hasValidTarget ? targetOrderId : undefined,
    hasValidTarget ? targetOrderCode : undefined,
  );

  const [section, setSection] = useState<ActiveSection>("queue");
  const activeSection = hasTarget ? "queue" : section;

  // FILTER STATE
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [previousStatus, setPreviousStatus] = useState<
    DisputePreviousStatus | "all"
  >("all");
  const [disputedFrom, setDisputedFrom] = useState("");
  const [disputedTo, setDisputedTo] = useState("");
  const [sortBy, setSortBy] = useState<DisputeSortBy>("disputedAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // MODAL STATE
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] =
    useState<AdminDisputeItem | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null,
  );
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);

  const isDateRangeValid =
    !disputedFrom || !disputedTo || disputedFrom <= disputedTo;

  const query: DisputeQuery = {
    page,
    limit: PAGE_SIZE,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(previousStatus !== "all" ? { previousStatus } : {}),
    ...(disputedFrom && isDateRangeValid
      ? { disputedFrom: new Date(`${disputedFrom}T00:00:00+07:00`).toISOString() }
      : {}),
    ...(disputedTo && isDateRangeValid
      ? { disputedTo: new Date(`${disputedTo}T23:59:59.999+07:00`).toISOString() }
      : {}),
    sortBy,
    sortOrder,
  };

  const disputesQuery = useDisputeListQuery(query, isDateRangeValid);
  const pendingReconciliationQuery = useDisputeReconciliationListQuery({
    page: 1,
    limit: 1,
    status: "pending_reconciliation",
  });

  const rawDisputes = isDateRangeValid ? (disputesQuery.data?.items ?? []) : [];

  // Backend adminFindDisputes chỉ trả customer: { id } và worker: { id };
  // bổ sung họ tên qua user-trust-service giống OrderManagement.
  const userIdsToResolve = [
    ...new Set(
      [
        ...rawDisputes,
        ...(targetDisputeQuery.data ? [targetDisputeQuery.data] : []),
        ...(selectedSnapshot ? [selectedSnapshot] : []),
      ]
        .flatMap((item) => [
          item.customer?.fullName ? "" : item.customerUserId,
          item.worker?.fullName ? "" : item.workerUserId,
        ])
        .filter(Boolean),
    ),
  ];
  const userQueries = useOrderUsersQuery(userIdsToResolve);
  const userMap = new Map(
    userIdsToResolve.map((id, index) => [id, userQueries[index]] as const),
  );

  const enrichDispute = (item: AdminDisputeItem): AdminDisputeItem => {
    const customerQuery = userMap.get(item.customerUserId);
    const workerQuery = userMap.get(item.workerUserId);
    return {
      ...item,
      customer: {
        ...item.customer,
        id: item.customer?.id ?? item.customerUserId,
        fullName:
          item.customer?.fullName ||
          customerQuery?.data?.fullName ||
          undefined,
      },
      worker: {
        ...item.worker,
        id: item.worker?.id ?? item.workerUserId,
        fullName:
          item.worker?.fullName || workerQuery?.data?.fullName || undefined,
      },
      customerNameLoading: Boolean(
        !item.customer?.fullName && customerQuery?.isPending,
      ),
      workerNameLoading: Boolean(
        !item.worker?.fullName && workerQuery?.isPending,
      ),
    };
  };
  const disputes = rawDisputes.map(enrichDispute);

  const total = isDateRangeValid
    ? (disputesQuery.data?.pagination.total ?? 0)
    : 0;
  const totalPages = Math.max(
    1,
    isDateRangeValid ? (disputesQuery.data?.pagination.totalPages ?? 1) : 1,
  );
  const currentPage = isDateRangeValid
    ? (disputesQuery.data?.pagination.page ?? page)
    : 1;

  if (
    isDateRangeValid &&
    disputesQuery.isSuccess &&
    !disputesQuery.isFetching &&
    disputesQuery.data?.pagination.page === page &&
    page > totalPages
  ) {
    setPage(totalPages);
  }

  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const visiblePages = getVisiblePages(safeCurrentPage, totalPages);
  const pendingReconciliationCount =
    pendingReconciliationQuery.data?.pagination.total ?? 0;

  // DETAIL & MUTATION
  // URL lookup không phụ thuộc trang hoặc bộ lọc của bảng.
  const targetDispute =
    hasValidTarget &&
      targetDisputeQuery.isSuccess &&
      targetDisputeQuery.isFetchedAfterMount &&
      targetDisputeQuery.data?.orderId === targetOrderId
      ? enrichDispute(targetDisputeQuery.data)
      : null;

  const selectedDisputeQuery = useDisputeByOrderQuery(
    !hasTarget ? selectedOrderId ?? undefined : undefined,
    !hasTarget ? selectedSnapshot?.orderCode : undefined,
  );

  const selectedListDispute =
    (selectedDisputeQuery.data?.orderId === selectedOrderId && selectedDisputeQuery.data
      ? enrichDispute(selectedDisputeQuery.data)
      : null) ??
    disputes.find((item) => item.orderId === selectedOrderId) ??
    (selectedSnapshot ? enrichDispute(selectedSnapshot) : null);

  const selectedDispute = hasTarget ? targetDispute : selectedListDispute;
  const activeOrderId = selectedDispute?.orderId;
  const detailQuery = useDisputeOrderDetailQuery(activeOrderId);
  const resolveMutation = useResolveDisputeMutation();

  // Xác minh bản ghi hiện hành, không dùng snapshot để cho phép gửi quyết định.
  const currentDisputeQuery = hasTarget ? targetDisputeQuery : selectedDisputeQuery;
  const currentDispute = currentDisputeQuery.data;
  const isCurrentDisputeReady = Boolean(
    activeOrderId &&
    currentDisputeQuery.isSuccess &&
    currentDisputeQuery.isFetchedAfterMount &&
    !currentDisputeQuery.isFetching &&
    currentDispute?.orderId === activeOrderId &&
    currentDispute.status === "disputed" &&
    currentDispute.resolution !== undefined &&
    detailQuery.isSuccess &&
    !detailQuery.isFetching &&
    detailQuery.data?.id === activeOrderId &&
    detailQuery.data.status === "disputed" &&
    currentDispute.disputedAt &&
    detailQuery.data.disputedAt &&
    Date.parse(currentDispute.disputedAt) === Date.parse(detailQuery.data.disputedAt)
  );

  const resetFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setPreviousStatus("all");
    setDisputedFrom("");
    setDisputedTo("");
    setSortBy("disputedAt");
    setSortOrder("desc");
    setPage(1);
  };

  const clearTarget = () => {
    if (!hasTarget) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("orderId");
    params.delete("orderCode");
    const queryString = params.toString();
    router.replace(`/manager/complainits${queryString ? `?${queryString}` : ""}`);
  };

  const handleCloseDetail = () => {
    setSelectedOrderId(null);
    setSelectedSnapshot(null);
    clearTarget();
  };

  const handleViewDetail = (orderId: string) => {
    const found = disputes.find((item) => item.orderId === orderId);
    if (found) {
      setSelectedSnapshot(found);
      setSelectedOrderId(orderId);
      clearTarget();
    }
  };

  const handleResolveDispute = async (
    orderId: string,
    payload: ResolveDisputePayload,
  ) => {
    // Guard chung cho cả mở từ bảng và mở từ Order.
    if (
      !isCurrentDisputeReady ||
      activeOrderId !== orderId ||
      currentDispute?.resolution?.state === "refund_pending"
    ) {
      throw new Error("Thông tin khiếu nại chưa sẵn sàng hoặc đã thay đổi. Vui lòng kiểm tra lại.");
    }
    try {
      const response = await resolveMutation.mutateAsync({ orderId, payload });
      return response.payload.data;
    } catch (error) {
      // Timeout/lỗi mạng không chứng minh rằng Backend chưa ghi nhận quyết định.
      // Luôn xác minh lại hai nguồn trước khi cho phép thao tác tiếp.
      await Promise.allSettled([
        currentDisputeQuery.refetch(),
        detailQuery.refetch(),
      ]);
      throw error;
    }
  };

  const inputClassName =
    "h-10 w-full min-w-0 truncate rounded-lg border border-slate-200 " +
    "bg-white px-3 text-[13px] text-[#0F172A] " +
    "placeholder:text-slate-400 outline-none transition-colors " +
    "focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14]";

  const selectClassName =
    "h-10 w-full min-w-0 appearance-none cursor-pointer truncate " +
    "rounded-lg border border-slate-200 bg-white pl-3 pr-8 " +
    "text-[13px] text-[#0F172A] outline-none transition-colors " +
    "focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14]";

  const filterLabelClassName = "block text-xs font-medium text-slate-600";
  const sortDirectionLabel =
    sortBy === "agreedPrice"
      ? sortOrder === "desc" ? "Cao đến thấp" : "Thấp đến cao"
      : sortOrder === "desc" ? "Mới nhất trước" : "Cũ nhất trước";

  // Chờ dữ liệu mở modal từ URL trước khi hiển thị danh sách.
  // Không chặn giao diện khi chỉ đang refetch dữ liệu đã có.
  const isOpeningTarget =
    hasValidTarget &&
    ((!targetDispute &&
      !targetDisputeQuery.isError &&
      (targetDisputeQuery.isPending || targetDisputeQuery.isFetching)) ||
      (Boolean(targetDispute) &&
        !detailQuery.data &&
        !detailQuery.isError &&
        detailQuery.isPending));

  if (isOpeningTarget) {
    return (
      <div role="status" className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-slate-500">
        <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-[#FF5E14]" />
        <p className="text-sm">Đang tải chi tiết khiếu nại...</p>
        <p className="text-xs">{targetOrderCode}</p>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 font-['Inter',sans-serif] leading-[1.6] text-[#0F172A] antialiased">
      <div className="w-full min-w-0 space-y-4">
        {/* HEADER */}
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] sm:text-[24px]">
            Quản lý khiếu nại
          </h1>

          <p className="mt-1 text-[14px] text-[#64748B]">
            Xem xét bằng chứng và giải quyết tranh chấp đơn hàng trong hệ thống
            HandyGo
          </p>
        </div>

        {/* NAVIGATION PILLS */}
        <nav
          aria-label="Chức năng khiếu nại"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={() => { setSection("queue"); handleCloseDetail(); }}
            aria-current={activeSection === "queue" ? "page" : undefined}
            className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${activeSection === "queue"
              ? "border-[#FF5E14] bg-[#FF5E14] font-semibold text-white"
              : "border-slate-300 bg-white font-medium text-slate-600 hover:border-orange-300 hover:bg-orange-50 hover:text-[#C2410C]"
              }`}
          >
            <span>Danh sách tranh chấp</span>
            {!disputesQuery.isPending && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${activeSection === "queue"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-700"
                  }`}
              >
                {total}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => { setSection("reconciliations"); handleCloseDetail(); }}
            aria-current={activeSection === "reconciliations" ? "page" : undefined}
            className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${activeSection === "reconciliations"
              ? "border-[#FF5E14] bg-[#FF5E14] font-semibold text-white"
              : "border-slate-300 bg-white font-medium text-slate-600 hover:border-orange-300 hover:bg-orange-50 hover:text-[#C2410C]"
              }`}
          >
            <span>Đối soát hoàn tiền</span>
            {pendingReconciliationCount > 0 && (
              <span
                className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${activeSection === "reconciliations"
                  ? "bg-white text-[#FF5E14]"
                  : "bg-amber-50 text-amber-700"
                  }`}
              >
                {pendingReconciliationCount}
              </span>
            )}
          </button>
        </nav>

        {hasTarget && !targetDispute && (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            {!hasValidTarget ? (
              <p role="alert" className="text-[13px] text-rose-600">
                Thiếu mã hoặc ID đơn hàng cần mở.
              </p>
            ) : targetDisputeQuery.isError ? (
              <div role="alert" className="space-y-2">
                <p className="text-[13px] text-rose-600">
                  Không thể tải khiếu nại: {targetDisputeQuery.error.message}
                </p>
                <button type="button"
                  onClick={() => void targetDisputeQuery.refetch()}
                  className="text-[13px] font-medium text-[#FF5E14]">
                  Thử lại
                </button>
              </div>
            ) : targetDisputeQuery.isFetching || !targetDisputeQuery.isFetchedAfterMount ? (
              <p role="status" className="text-[13px] text-slate-500">
                Đang tải khiếu nại của {targetOrderCode}...
              </p>
            ) : (
              <p role="status" className="text-[13px] text-slate-500">
                Không tìm thấy đơn hàng trong danh sách khiếu nại đang xử lý.
              </p>
            )}
            <button type="button" onClick={handleCloseDetail}
              className="mt-2 text-[13px] font-medium text-[#FF5E14]">
              Quay về danh sách khiếu nại
            </button>
          </div>
        )}

        {/* CẢNH BÁO ĐỐI SOÁT CHỜ XỬ LÝ */}
        {activeSection === "queue" &&
          !pendingReconciliationQuery.isPending &&
          pendingReconciliationCount > 0 && (
            <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[14px] font-semibold text-[#0F172A]">
                      Sự kiện hoàn tiền chờ đối soát
                    </h3>

                    <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[12px] font-semibold text-amber-700">
                      {pendingReconciliationCount} chờ đối soát
                    </span>
                  </div>

                  <p className="mt-1 text-[13px] text-[#64748B]">
                    Có sự kiện thanh toán hoàn tiền đang chờ đối soát hoặc chạy
                    lại.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => { setSection("reconciliations"); handleCloseDetail(); }}
                className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-[#FF5E14] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#E65310] sm:self-auto"
              >
                Kiểm tra đối soát
              </button>
            </div>
          )}

        {activeSection === "reconciliations" ? (
          <DisputeReconciliationPanel />
        ) : (
          <div className="relative overflow-visible rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#0F172A]">
                    Danh sách đơn hàng khiếu nại
                  </h2>

                  <p className="mt-1 text-[12px] text-[#64748B]">
                    {total} khiếu nại phù hợp
                  </p>
                </div>


              </div>

              {/* BỘ LỌC: tìm kiếm và dropdown ở hàng trên, ngày ở hàng dưới */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-full min-w-0 space-y-1.5 sm:w-[280px]">
                    <label htmlFor="dispute-search" className={filterLabelClassName}>
                      Tìm kiếm
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="dispute-search"
                        type="text"
                        value={searchInput}
                        onChange={(event) => {
                          setSearchInput(event.target.value);
                          setPage(1);
                        }}
                        placeholder="Mã đơn hoặc lý do khiếu nại..."
                        className={`${inputClassName} pl-9`}
                      />
                    </div>
                  </div>

                  <div className="ml-auto flex w-full max-w-full flex-wrap items-end justify-end gap-3 sm:w-auto">
                    <div className="w-full min-w-0 space-y-1.5 sm:w-[220px]">
                      <label htmlFor="dispute-status" className={filterLabelClassName}>
                        Trạng thái trước khiếu nại
                      </label>
                      <div className="relative">
                        <select
                          id="dispute-status"
                          value={previousStatus}
                          onChange={(event) => {
                            setPreviousStatus(event.target.value as DisputePreviousStatus | "all");
                            setPage(1);
                          }}
                          className={selectClassName}
                        >
                          <option value="all">Tất cả trạng thái</option>
                          {DISPUTE_PREVIOUS_STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      </div>
                    </div>

                    <div className="w-full min-w-0 space-y-1.5 sm:w-[250px]">
                      <label htmlFor="dispute-sort" className={filterLabelClassName}>
                        Sắp xếp theo
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative min-w-0 flex-1">
                          <select
                            id="dispute-sort"
                            value={sortBy}
                            onChange={(event) => {
                              setSortBy(event.target.value as DisputeSortBy);
                              setPage(1);
                            }}
                            className={selectClassName}
                          >
                            {DISPUTE_SORT_BY_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSortOrder((current) => current === "desc" ? "asc" : "desc");
                            setPage(1);
                          }}
                          title={`${sortDirectionLabel} — Bấm để đổi chiều`}
                          aria-label={`Thứ tự hiện tại: ${sortDirectionLabel}. Đổi chiều sắp xếp`}
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-[#FF5E14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]"
                        >
                          {sortOrder === "desc" ? (
                            <ArrowDownWideNarrow size={17} />
                          ) : (
                            <ArrowUpNarrowWide size={17} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-full min-w-0 space-y-1.5 sm:w-[190px]">
                    <label htmlFor="dispute-from" className={filterLabelClassName}>
                      Từ ngày khiếu nại
                    </label>
                    <input
                      id="dispute-from"
                      type="date"
                      value={disputedFrom}
                      onChange={(event) => {
                        setDisputedFrom(event.target.value);
                        setPage(1);
                      }}
                      aria-invalid={!isDateRangeValid}
                      className={`${inputClassName} ${!isDateRangeValid ? "border-red-400 focus:border-red-500 focus:ring-red-500" : ""}`}
                    />
                  </div>
                  <div className="w-full min-w-0 space-y-1.5 sm:w-[190px]">
                    <label htmlFor="dispute-to" className={filterLabelClassName}>
                      Đến ngày khiếu nại
                    </label>
                    <input
                      id="dispute-to"
                      type="date"
                      value={disputedTo}
                      onChange={(event) => {
                        setDisputedTo(event.target.value);
                        setPage(1);
                      }}
                      aria-invalid={!isDateRangeValid}
                      className={`${inputClassName} ${!isDateRangeValid ? "border-red-400 focus:border-red-500 focus:ring-red-500" : ""}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#FF5E14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] sm:ml-auto"
                  >
                    <RotateCcw size={14} />
                    Xóa lọc
                  </button>
                </div>
              </div>

              {!isDateRangeValid && (
                <p role="alert" className="text-[12px] text-red-600">
                  Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.
                </p>
              )}
            </div>

            {/* BẢNG KHIẾU NẠI */}
            {disputesQuery.isError && isDateRangeValid ? (
              <div className="px-5 py-10 text-center">
                <p className="text-[14px] text-red-600">
                  {disputesQuery.error.message ||
                    "Không thể tải danh sách khiếu nại."}
                </p>

                <button
                  type="button"
                  onClick={() => void disputesQuery.refetch()}
                  className="mt-3 text-[13px] font-semibold text-[#FF5E14] hover:text-orange-700"
                >
                  Thử lại
                </button>
              </div>
            ) : (
              <DisputesTable
                disputes={disputes}
                isLoading={isDateRangeValid && disputesQuery.isPending}
                onViewDetail={handleViewDetail}
                onViewUser={(id, type) => {
                  if (type === "customer") setSelectedCustomerId(id);
                  else setSelectedWorkerId(id);
                }}
              />
            )}

            {/* PHÂN TRANG */}
            <div className="border-t border-slate-100 px-3 py-4 sm:px-6">
              <div className="flex flex-col items-center justify-between gap-3 text-[13px] text-[#64748B] xl:flex-row">
                <div className="flex items-center gap-2">
                  <span>· Tổng {total} khiếu nại</span>

                  {disputesQuery.isFetching && !disputesQuery.isPending && (
                    <span>· Đang cập nhật...</span>
                  )}
                </div>

                <nav
                  aria-label="Phân trang khiếu nại"
                  className="flex max-w-full flex-wrap items-center justify-center gap-1 sm:gap-2"
                >
                  <button
                    type="button"
                    disabled={
                      !isDateRangeValid ||
                      safeCurrentPage <= 1 ||
                      disputesQuery.isPending ||
                      disputesQuery.isFetching
                    }
                    onClick={() =>
                      setPage((previous) => Math.max(1, previous - 1))
                    }
                    className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="hidden sm:inline">Previous</span>
                  </button>

                  {visiblePages.map((pageNumber) =>
                    typeof pageNumber === "number" ? (
                      <button
                        key={pageNumber}
                        type="button"
                        disabled={
                          !isDateRangeValid ||
                          disputesQuery.isPending ||
                          disputesQuery.isFetching
                        }
                        onClick={() => setPage(pageNumber)}
                        aria-current={
                          safeCurrentPage === pageNumber ? "page" : undefined
                        }
                        className={`h-10 min-w-10 rounded-xl px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${safeCurrentPage === pageNumber
                          ? "bg-[#FF5E14] text-white shadow-sm"
                          : "bg-white text-slate-900 hover:bg-slate-100"
                          }`}
                      >
                        {pageNumber}
                      </button>
                    ) : (
                      <span
                        key={pageNumber}
                        aria-hidden="true"
                        className="flex h-9 min-w-5 items-center justify-center text-sm font-semibold text-slate-900 sm:h-10 sm:min-w-8"
                      >
                        ...
                      </span>
                    ),
                  )}

                  <button
                    type="button"
                    disabled={
                      !isDateRangeValid ||
                      safeCurrentPage >= totalPages ||
                      disputesQuery.isPending ||
                      disputesQuery.isFetching
                    }
                    onClick={() =>
                      setPage((previous) => Math.min(totalPages, previous + 1))
                    }
                    className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </nav>
              </div>
            </div>
          </div>
        )}
      </div>

      <CustomerDetailModal
        userId={selectedCustomerId}
        onClose={() => setSelectedCustomerId(null)}
      />
      <WorkerDetailModal
        userId={selectedWorkerId}
        onClose={() => setSelectedWorkerId(null)}
      />

      <DisputeDetailModal
        key={
          selectedDispute
            ? `${selectedDispute.orderId}:${toDisputedAtMs(selectedDispute.disputedAt) ?? "none"}`
            : "closed"
        }
        hasNestedModalOpen={Boolean(selectedCustomerId || selectedWorkerId)}
        dispute={selectedDispute}
        detail={detailQuery.data ?? null}
        isLoading={Boolean(activeOrderId) && (
          detailQuery.isPending || detailQuery.isFetching ||
          currentDisputeQuery.isPending || currentDisputeQuery.isFetching
        )}
        error={detailQuery.error?.message ?? currentDisputeQuery.error?.message ?? null}
        isCurrentDisputeReady={isCurrentDisputeReady}
        onRetry={() => {
          if (activeOrderId) {
            void detailQuery.refetch();
            void currentDisputeQuery.refetch();
          }
        }}
        isSubmitting={resolveMutation.isPending}
        onClose={handleCloseDetail}
        onResolveDispute={handleResolveDispute}
        onViewUser={(id, role) => {
          if (role === "customer") {
            setSelectedCustomerId(id);
          } else {
            setSelectedWorkerId(id);
          }
        }}
      />
    </div>
  );
}
