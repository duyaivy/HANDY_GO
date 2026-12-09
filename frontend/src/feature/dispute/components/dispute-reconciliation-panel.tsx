"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Play,
  RotateCcw,
  X,
} from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";

import {
  formatDisputeDateTime,
  getVisiblePages,
  isReconciliationReplayable,
  RECONCILIATION_CLASSIFICATION_LABELS,
  RECONCILIATION_STATUS_COLORS,
  RECONCILIATION_STATUS_LABELS,
  UUID_PATTERN,
} from "../dispute-utils";
import {
  useDisputeReconciliationListQuery,
  useReplayDisputeReconciliationMutation,
} from "../hooks/use-disputes";
import type {
  DisputeReconciliationItem,
  DisputeReconciliationQuery,
  DisputeReconciliationStatus,
} from "../types";

const PAGE_SIZE = 20;
const SKELETON_ROWS = 5;

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]";

export default function DisputeReconciliationPanel() {
  const [status, setStatus] = useState<DisputeReconciliationStatus | "all">(
    "all",
  );
  const [orderId, setOrderId] = useState("");
  const [page, setPage] = useState(1);

  const [replayTarget, setReplayTarget] =
    useState<DisputeReconciliationItem | null>(null);
  const [replayFeedback, setReplayFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const trimmedOrderId = orderId.trim();
  const isValidOrderId =
    !trimmedOrderId || UUID_PATTERN.test(trimmedOrderId);

  const query: DisputeReconciliationQuery = {
    page,
    limit: PAGE_SIZE,
    ...(status !== "all" ? { status } : {}),
    ...(trimmedOrderId && isValidOrderId ? { orderId: trimmedOrderId } : {}),
  };

  const reconciliationsQuery = useDisputeReconciliationListQuery(
    query,
    isValidOrderId,
  );
  const replayMutation = useReplayDisputeReconciliationMutation();

  const items = isValidOrderId ? (reconciliationsQuery.data?.items ?? []) : [];
  const total = isValidOrderId
    ? (reconciliationsQuery.data?.pagination.total ?? 0)
    : 0;
  const totalPages = Math.max(
    1,
    isValidOrderId
      ? (reconciliationsQuery.data?.pagination.totalPages ?? 1)
      : 1,
  );
  const currentPage = isValidOrderId
    ? (reconciliationsQuery.data?.pagination.page ?? page)
    : 1;
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const visiblePages = getVisiblePages(safeCurrentPage, totalPages);

  if (
    isValidOrderId &&
    reconciliationsQuery.isSuccess &&
    !reconciliationsQuery.isFetching &&
    reconciliationsQuery.data?.pagination.page === page &&
    page > totalPages
  ) {
    setPage(totalPages);
  }

  const resetFilters = () => {
    setStatus("all");
    setOrderId("");
    setPage(1);
    setReplayFeedback(null);
  };

  const handleConfirmReplay = async () => {
    if (!replayTarget || replayMutation.isPending) return;

    const eventId = replayTarget.eventId;
    if (!eventId) return;

    setReplayFeedback(null);
    try {
      await replayMutation.mutateAsync(eventId);
      setReplayTarget(null);
      setReplayFeedback({
        type: "success",
        message: `Đã chạy lại thành công sự kiện ${eventId}.`,
      });
    } catch (error) {
      setReplayTarget(null);
      setReplayFeedback({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Không thể chạy lại sự kiện đối soát. Vui lòng thử lại.",
      });
    }
  };

  const inputClassName =
    "h-10 w-full min-w-0 truncate rounded-xl border border-slate-200 " +
    "bg-white px-3 text-[13px] text-[#0F172A] " +
    "placeholder:text-slate-400 outline-none transition-colors " +
    "focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14]";

  const selectClassName =
    "h-10 w-full min-w-0 appearance-none cursor-pointer truncate " +
    "rounded-xl border border-slate-200 bg-white pl-3 pr-8 " +
    "text-[13px] text-[#0F172A] outline-none transition-colors " +
    "focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14]";

  const renderStatusBadge = (value: string) => {
    const label =
      RECONCILIATION_STATUS_LABELS[value as DisputeReconciliationStatus] ??
      value;
    const color =
      RECONCILIATION_STATUS_COLORS[value as DisputeReconciliationStatus] ??
      "bg-slate-100 text-slate-600";

    return (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium sm:text-[12px] ${color}`}
      >
        {label}
      </span>
    );
  };

  const renderClassificationBadge = (classification?: string) => {
    if (!classification) return null;
    const isRecoverable = classification === "recoverable";
    return (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[10.5px] font-medium ${
          isRecoverable
            ? "bg-blue-50 text-blue-700"
            : "bg-slate-100 text-slate-600"
        }`}
      >
        {RECONCILIATION_CLASSIFICATION_LABELS[classification] ?? classification}
      </span>
    );
  };

  const emptyState = (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <Inbox size={30} strokeWidth={1.5} className="text-slate-400" />
      <p className="text-[14px] text-slate-400">
        Không có bản ghi đối soát hoàn tiền nào
      </p>
    </div>
  );

  return (
    <div className="relative overflow-visible rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[#0F172A]">
              Đối soát sự kiện hoàn tiền tranh chấp
            </h2>
            <p className="mt-1 text-[12px] text-[#64748B]">
              {total} bản ghi đối soát · Chỉ các sự kiện ở trạng thái Chờ đối
              soát và Có thể chạy lại mới được phép chạy lại
            </p>
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-[#FF5E14]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Xóa lọc
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <input
              type="text"
              value={orderId}
              onChange={(event) => {
                setOrderId(event.target.value);
                setPage(1);
              }}
              placeholder="Lọc theo UUID đơn hàng"
              aria-label="Lọc đối soát theo mã đơn hàng"
              aria-invalid={!isValidOrderId}
              className={`${inputClassName} ${
                !isValidOrderId
                  ? "border-red-400 focus:border-red-500 focus:ring-red-500"
                  : ""
              }`}
            />
          </div>

          <div className="relative min-w-0">
            <select
              value={status}
              onChange={(event) => {
                setStatus(
                  event.target.value as DisputeReconciliationStatus | "all",
                );
                setPage(1);
              }}
              aria-label="Trạng thái đối soát"
              className={selectClassName}
            >
              <option value="all">Tất cả trạng thái đối soát</option>
              {(
                Object.entries(RECONCILIATION_STATUS_LABELS) as [
                  DisputeReconciliationStatus,
                  string,
                ][]
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>
        </div>

        {!isValidOrderId && (
          <p role="alert" className="text-[12px] text-red-600">
            Mã đơn hàng phải là UUID hợp lệ.
          </p>
        )}

        {replayFeedback && (
          <div
            role={replayFeedback.type === "error" ? "alert" : "status"}
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[13px] ${
              replayFeedback.type === "success"
                ? "border-emerald-100 bg-emerald-50/70 text-emerald-800"
                : "border-rose-100 bg-rose-50/70 text-rose-700"
            }`}
          >
            {replayFeedback.type === "success" ? (
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            )}
            <span className="min-w-0 flex-1 break-words">
              {replayFeedback.message}
            </span>
          </div>
        )}
      </div>

      {reconciliationsQuery.isError && isValidOrderId ? (
        <div className="px-5 py-10 text-center">
          <p className="text-[14px] text-red-600">
            {reconciliationsQuery.error.message ||
              "Không thể tải danh sách đối soát hoàn tiền."}
          </p>
          <button
            type="button"
            onClick={() => void reconciliationsQuery.refetch()}
            className="mt-3 text-[13px] font-semibold text-[#FF5E14] hover:text-orange-700"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <div aria-busy={isValidOrderId && reconciliationsQuery.isPending}>
          {/* MOBILE */}
          <div className="space-y-3 p-4 pt-0 md:hidden">
            {isValidOrderId && reconciliationsQuery.isPending ? (
              Array.from({ length: 3 }, (_, index) => (
                <div
                  key={`rec-mob-skel-${index}`}
                  className="rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <Skeleton className="h-4 w-2/3 rounded-md" />
                  <Skeleton className="mt-2 h-4 w-1/2 rounded-md" />
                  <Skeleton className="mt-3 h-9 w-full rounded-lg" />
                </div>
              ))
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white">
                {emptyState}
              </div>
            ) : (
              items.map((item) => {
                const replayable = isReconciliationReplayable(item);

                return (
                  <div
                    key={item.eventId}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[12.5px] font-semibold text-slate-900">
                          {item.eventId}
                        </p>
                        <p className="mt-0.5 truncate text-[11.5px] text-slate-500">
                          {item.eventType}
                        </p>
                      </div>
                      {renderStatusBadge(item.status)}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {renderClassificationBadge(item.classification)}
                      {item.reasonCode && (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] text-slate-700">
                          {item.reasonCode}
                        </span>
                      )}
                    </div>

                    {item.reasonDetail && (
                      <p className="mt-2.5 break-words rounded-lg bg-slate-50 px-2.5 py-2 text-[12px] text-slate-600">
                        {item.reasonDetail}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500">
                      <span>Số lần thử: {item.attempts}</span>
                      <span>
                        {formatDisputeDateTime(
                          item.replayedAt ?? item.lastSeenAt ?? item.createdAt,
                        )}
                      </span>
                    </div>

                    {replayable && (
                      <button
                        type="button"
                        onClick={() => setReplayTarget(item)}
                        className={`mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 text-[13px] font-semibold text-[#FF5E14] hover:bg-orange-100 ${FOCUS_RING}`}
                      >
                        <Play size={14} />
                        Chạy lại sự kiện
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP */}
          <div className="hidden w-full min-w-0 overflow-x-auto md:block">
            <table className="w-full min-w-[780px] table-fixed border-collapse text-left">
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[26%]" />
                <col className="w-[14%]" />
                <col className="w-[16%]" />
                <col className="w-[10%]" />
                <col className="w-[10%]" />
              </colgroup>

              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[12px] font-semibold text-[#0F172A] lg:text-[13px]">
                  <th className="px-4 py-3.5 lg:px-5">Sự kiện / Đơn hàng</th>
                  <th className="px-3 py-3.5">Lý do &amp; Mã lỗi</th>
                  <th className="px-3 py-3.5">Phân loại</th>
                  <th className="px-3 py-3.5">Trạng thái</th>
                  <th className="px-3 py-3.5">Cập nhật</th>
                  <th className="px-3 py-3.5 text-center">Thao tác</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 text-[13px]">
                {isValidOrderId && reconciliationsQuery.isPending ? (
                  Array.from({ length: SKELETON_ROWS }, (_, index) => (
                    <tr key={`rec-skel-${index}`} aria-hidden="true">
                      <td className="px-4 py-4 lg:px-5">
                        <Skeleton className="h-4 w-36 rounded-md" />
                      </td>
                      <td className="px-3 py-4">
                        <Skeleton className="h-4 w-40 rounded-md" />
                      </td>
                      <td className="px-3 py-4">
                        <Skeleton className="h-5 w-24 rounded-md" />
                      </td>
                      <td className="px-3 py-4">
                        <Skeleton className="h-6 w-24 rounded-full" />
                      </td>
                      <td className="px-3 py-4">
                        <Skeleton className="h-4 w-20 rounded-md" />
                      </td>
                      <td className="px-3 py-4">
                        <Skeleton className="mx-auto h-7 w-16 rounded-md" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6}>{emptyState}</td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const replayable = isReconciliationReplayable(item);

                    return (
                      <tr key={item.eventId} className="hover:bg-slate-50/60">
                        <td className="px-4 py-4 lg:px-5">
                          <div className="min-w-0 space-y-0.5">
                            <p
                              title={item.eventId}
                              className="truncate font-mono text-[12.5px] font-semibold text-slate-900"
                            >
                              {item.eventId}
                            </p>
                            <p
                              title={item.eventType}
                              className="truncate text-[11.5px] text-slate-500"
                            >
                              {item.eventType}
                            </p>
                            {item.orderId && (
                              <p
                                title={item.orderId}
                                className="truncate font-mono text-[11px] text-slate-400"
                              >
                                Đơn: {item.orderId}
                              </p>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-4">
                          <div className="min-w-0 space-y-1">
                            {item.reasonCode && (
                              <p className="truncate font-mono text-[11.5px] font-medium text-slate-800">
                                {item.reasonCode}
                              </p>
                            )}
                            <p
                              title={item.reasonDetail}
                              className="line-clamp-2 break-words text-[12px] text-slate-600"
                            >
                              {item.reasonDetail || "—"}
                            </p>
                          </div>
                        </td>

                        <td className="px-3 py-4">
                          <div className="space-y-1">
                            {renderClassificationBadge(item.classification)}
                            <p className="text-[11px] text-slate-400">
                              Thử: {item.attempts} lần
                            </p>
                          </div>
                        </td>

                        <td className="px-3 py-4">
                          {renderStatusBadge(item.status)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-[12px] tabular-nums text-slate-500">
                          {formatDisputeDateTime(
                            item.replayedAt ??
                              item.lastSeenAt ??
                              item.createdAt,
                          )}
                        </td>

                        <td className="px-3 py-4 text-center">
                          {replayable ? (
                            <button
                              type="button"
                              onClick={() => setReplayTarget(item)}
                              className={`inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11.5px] font-semibold text-slate-700 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-[#FF5E14] ${FOCUS_RING}`}
                            >
                              <Play size={12} />
                              Chạy lại
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAGINATION */}
      <div className="border-t border-slate-100 px-3 py-4 sm:px-6">
        <div className="flex flex-col items-center justify-between gap-3 text-[13px] text-[#64748B] xl:flex-row">
          <div className="flex items-center gap-2">
            <span>· Tổng {total} bản ghi</span>
            {reconciliationsQuery.isFetching &&
              !reconciliationsQuery.isPending && (
                <span>· Đang cập nhật...</span>
              )}
          </div>

          <nav
            aria-label="Phân trang đối soát"
            className="flex max-w-full flex-wrap items-center justify-center gap-1 sm:gap-2"
          >
            <button
              type="button"
              disabled={
                !isValidOrderId ||
                safeCurrentPage <= 1 ||
                reconciliationsQuery.isPending ||
                reconciliationsQuery.isFetching
              }
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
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
                    !isValidOrderId ||
                    reconciliationsQuery.isPending ||
                    reconciliationsQuery.isFetching
                  }
                  onClick={() => setPage(pageNumber)}
                  aria-current={
                    safeCurrentPage === pageNumber ? "page" : undefined
                  }
                  className={`h-10 min-w-10 rounded-xl px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    safeCurrentPage === pageNumber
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
                !isValidOrderId ||
                safeCurrentPage >= totalPages ||
                reconciliationsQuery.isPending ||
                reconciliationsQuery.isFetching
              }
              onClick={() =>
                setPage((prev) => Math.min(totalPages, prev + 1))
              }
              className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </nav>
        </div>
      </div>

      {/* CONFIRM REPLAY MODAL */}
      {replayTarget && (
        <div
          role="presentation"
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !replayMutation.isPending
            ) {
              setReplayTarget(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="replay-confirm-title"
            className="w-full max-w-[420px] rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <AlertTriangle size={20} />
              </div>
              <button
                type="button"
                onClick={() => setReplayTarget(null)}
                disabled={replayMutation.isPending}
                aria-label="Đóng"
                className="-mr-2 -mt-2 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={19} />
              </button>
            </div>

            <h3
              id="replay-confirm-title"
              className="mt-4 text-[16px] font-semibold text-slate-900"
            >
              Xác nhận chạy lại sự kiện hoàn tiền
            </h3>

            <p className="mt-2 text-[13px] leading-6 text-slate-500">
              Hệ thống sẽ xử lý lại sự kiện{" "}
              <span className="font-mono font-medium text-slate-800">
                {replayTarget.eventId}
              </span>
              . Chỉ thực hiện sau khi dữ liệu liên quan đã được khắc phục.
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplayTarget(null)}
                disabled={replayMutation.isPending}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReplay()}
                disabled={replayMutation.isPending}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#FF5E14] px-5 text-[13px] font-medium text-white hover:bg-[#E65310] disabled:opacity-60"
              >
                {replayMutation.isPending ? "Đang chạy..." : "Xác nhận"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
