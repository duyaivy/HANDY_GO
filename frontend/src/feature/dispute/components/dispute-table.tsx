"use client";

import { ChevronRight, FileImage, Inbox } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

import {
  DISPUTE_RESOLUTION_STATE_COLORS,
  DISPUTE_RESOLUTION_STATE_LABELS,
  formatCurrency,
  formatDisputeDateTime,
  getDisputeCategoryColor,
  getDisputeCategoryLabel,
  getOrderStatusColor,
  getOrderStatusLabel,
} from "../dispute-utils";
import type {
  AdminDisputeItem,
  DisputePartyInfo,
  DisputeResolutionState,
} from "../types";

interface DisputesTableProps {
  disputes: AdminDisputeItem[];
  onViewDetail: (orderId: string) => void;
  onViewUser: (id: string, type: "customer" | "worker") => void;
  isLoading?: boolean;
}

const SKELETON_ROWS = 5;

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]";

export default function DisputesTable({
  disputes,
  onViewDetail,
  onViewUser,
  isLoading = false,
}: DisputesTableProps) {
  const renderUserName = (
    id: string,
    party: DisputePartyInfo | undefined,
    nameLoading: boolean | undefined,
    type: "customer" | "worker",
  ) => {
    if (nameLoading && !party?.fullName) {
      return <Skeleton className="h-4 w-24 max-w-full rounded-md" />;
    }

    if (!id) {
      return <span className="text-xs text-slate-500">Chưa cập nhật</span>;
    }

    const displayName =
      party?.fullName?.trim() || party?.phone?.trim() || `${id.slice(0, 8)}…`;

    return (
      <button
        type="button"
        title={party?.fullName || id}
        onClick={(event) => {
          event.stopPropagation();
          onViewUser(id, type);
        }}
        className={`block max-w-full truncate text-left text-[13px] font-medium text-slate-700 transition-colors hover:text-[#FF5E14] hover:underline ${FOCUS_RING}`}
      >
        {displayName}
      </button>
    );
  };

  const renderPreviousStatus = (dispute: AdminDisputeItem) => {
    const resolutionState = dispute.resolution?.state as
      | DisputeResolutionState
      | undefined;

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`
            inline-flex max-w-full items-center
            whitespace-nowrap rounded-full px-2.5 py-1
            text-[11px] font-medium sm:text-[12px]
            ${getOrderStatusColor(dispute.disputePreviousStatus)}
          `}
        >
          {getOrderStatusLabel(dispute.disputePreviousStatus)}
        </span>

        {resolutionState && (
          <span
            className={`
              inline-flex max-w-full items-center
              whitespace-nowrap rounded-full px-2 py-0.5
              text-[10.5px] font-medium
              ${DISPUTE_RESOLUTION_STATE_COLORS[resolutionState] ??
              "bg-slate-100 text-slate-600"
              }
            `}
          >
            {DISPUTE_RESOLUTION_STATE_LABELS[resolutionState] ??
              resolutionState}
          </span>
        )}
      </div>
    );
  };

  const renderAction = (dispute: AdminDisputeItem, fullWidthOnMobile = false) => (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onViewDetail(dispute.orderId);
      }}
      aria-label={`Xử lý khiếu nại đơn hàng ${dispute.orderCode}`}
      className={`
        inline-flex items-center justify-center
        whitespace-nowrap border font-semibold
        border-slate-200 bg-white text-slate-700
        transition-colors duration-200
        hover:border-orange-200 hover:bg-orange-50
        hover:text-[#FF5E14]
        ${fullWidthOnMobile
          ? "h-9 gap-1 rounded-lg px-3.5 text-[13px]"
          : "h-7 gap-0.5 rounded-md px-2 text-[11px] lg:px-2.5 lg:text-[12px]"
        }
        ${FOCUS_RING}
      `}
    >
      <span>Xử lý</span>
      <ChevronRight
        className={`shrink-0 ${fullWidthOnMobile ? "h-3.5 w-3.5" : "h-3 w-3"}`}
        strokeWidth={2}
      />
    </button>
  );

  const renderDisputedAt = (value?: string | null) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) {
      return <span className="text-[13px] text-slate-400">—</span>;
    }

    return (
      <div className="whitespace-nowrap tabular-nums">
        <p className="text-[13px] text-slate-700">
          {date.toLocaleDateString("vi-VN", {
            day: "2-digit", month: "2-digit", year: "numeric",
            timeZone: "Asia/Ho_Chi_Minh",
          })}
        </p>
        <p className="mt-0.5 text-[12px] text-slate-400">
          {date.toLocaleTimeString("vi-VN", {
            hour: "2-digit", minute: "2-digit", hourCycle: "h23",
            timeZone: "Asia/Ho_Chi_Minh",
          })}
        </p>
      </div>
    );
  };

  const emptyState = (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <Inbox size={30} strokeWidth={1.5} className="text-slate-400" />
      <p className="text-[14px] text-slate-400">
        Không tìm thấy khiếu nại nào
      </p>
    </div>
  );

  return (
    <div
      className="
        w-full min-w-0 font-['Inter',sans-serif]
        leading-[1.6] text-[#0F172A] antialiased
      "
      aria-busy={isLoading}
    >
      {/* MOBILE (< md): CARD LIST */}
      <div className="md:hidden">
        {isLoading ? (
          <ul className="space-y-3" aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <li
                key={`dispute-card-skeleton-${index}`}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-5 w-3/4 rounded-md" />
                    <Skeleton className="h-3.5 w-1/2 rounded-md" />
                  </div>
                  <Skeleton className="h-6 w-20 shrink-0 rounded-full" />
                </div>

                <Skeleton className="mt-4 h-6 w-32 rounded-md" />

                <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3">
                  <Skeleton className="h-4 w-full rounded-md" />
                  <Skeleton className="h-4 w-full rounded-md" />
                </div>

                <Skeleton className="mt-4 h-11 w-full rounded-xl" />
              </li>
            ))}
          </ul>
        ) : disputes.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white">
            {emptyState}
          </div>
        ) : (
          <ul className="space-y-3">
            {disputes.map((dispute) => (
              <li
                key={dispute.orderId}
                tabIndex={0}
                onClick={() => onViewDetail(dispute.orderId)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;

                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onViewDetail(dispute.orderId);
                  }
                }}
                aria-label={`Xem khiếu nại đơn hàng ${dispute.orderCode}`}
                className={`
                  cursor-pointer rounded-2xl border border-slate-200
                  bg-white p-4 shadow-sm transition-colors
                  active:bg-slate-50
                  ${FOCUS_RING}
                `}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p
                        className="truncate font-mono text-[14px] font-semibold text-[#0F172A]"
                        title={dispute.orderCode}
                      >
                        {dispute.orderCode}
                      </p>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium ${getDisputeCategoryColor(
                          dispute.disputeCategory,
                        )}`}
                      >
                        {getDisputeCategoryLabel(dispute.disputeCategory)}
                      </span>
                    </div>

                    <p
                      className="mt-1 line-clamp-2 break-words text-[13px] text-slate-600"
                      title={dispute.disputeReason ?? undefined}
                    >
                      {dispute.disputeReason || "Không có mô tả khiếu nại"}
                    </p>
                  </div>

                  <div className="shrink-0">{renderPreviousStatus(dispute)}</div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-[18px] font-semibold leading-none text-[#0F172A]">
                    {formatCurrency(Number(dispute.agreedPrice))}
                  </p>

                  {dispute.evidences.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[12px] text-slate-500">
                      <FileImage size={13} />
                      {dispute.evidences.length} bằng chứng
                    </span>
                  )}
                </div>

                <dl className="mt-3.5 divide-y divide-slate-200/70 rounded-xl bg-slate-50 px-3">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="shrink-0 text-[13px] text-[#64748B]">
                      Khách hàng
                    </dt>
                    <dd className="min-w-0">
                      {renderUserName(
                        dispute.customerUserId,
                        dispute.customer,
                        dispute.customerNameLoading,
                        "customer",
                      )}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="shrink-0 text-[13px] text-[#64748B]">
                      Thợ thực hiện
                    </dt>
                    <dd className="min-w-0">
                      {renderUserName(
                        dispute.workerUserId,
                        dispute.worker,
                        dispute.workerNameLoading,
                        "worker",
                      )}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="shrink-0 text-[13px] text-[#64748B]">
                      Mở lúc
                    </dt>
                    <dd className="text-[12.5px] tabular-nums text-slate-700">
                      {formatDisputeDateTime(dispute.disputedAt)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex justify-end">
                  {renderAction(dispute, true)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* TABLET / DESKTOP (>= md): TABLE */}
      <div
        className="
          hidden w-full min-w-0 overflow-x-auto
          overscroll-x-contain md:block
          [scrollbar-width:thin]
          [scrollbar-color:#CBD5E1_transparent]
        "
      >
        <table
          className="
            w-full min-w-[1000px]
            table-fixed border-collapse text-left
          "
        >
          <colgroup>
            <col className="w-[26%]" />
            <col className="w-[13%]" />
            <col className="w-[13%]" />
            <col className="w-[11%]" />
            <col className="w-[16%]" />
            <col className="w-[12%]" />
            <col className="w-[9%]" />
          </colgroup>

          <thead>
            <tr
              className="
                border-b border-slate-100
                bg-slate-50/70
                text-[12px] font-semibold text-[#0F172A]
                lg:text-[13px]
              "
            >
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-3.5 lg:px-5 xl:px-6"
              >
                Đơn hàng / Khiếu nại
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3.5 xl:px-4">
                Khách hàng
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3.5 xl:px-4">
                Thợ thực hiện
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3.5 xl:px-4">
                Giá trị
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3.5 xl:px-4">
                Trước tranh chấp
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-3.5 xl:px-4">
                Ngày khiếu nại
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-3 py-3.5 text-center"
              >
                Thao tác
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 text-[13px] lg:text-[14px]">
            {isLoading ? (
              Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <tr key={`dispute-skeleton-${index}`} aria-hidden="true">
                  <td className="px-4 py-4 lg:px-5 xl:px-6">
                    <div className="min-w-0 space-y-2">
                      <Skeleton className="h-4 w-36 max-w-full rounded-md" />
                      <Skeleton className="h-3 w-48 max-w-full rounded-md" />
                    </div>
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    <Skeleton className="h-4 w-24 max-w-full rounded-md" />
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    <Skeleton className="h-4 w-24 max-w-full rounded-md" />
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    <Skeleton className="h-4 w-20 max-w-full rounded-md" />
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    <Skeleton className="h-7 w-28 max-w-full rounded-full" />
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-20 max-w-full rounded-md" />
                      <Skeleton className="h-3 w-10 rounded-md" />
                    </div>
                  </td>

                  <td className="px-3 py-4">
                    <div className="flex justify-center">
                      <Skeleton className="h-8 w-16 max-w-full rounded-lg" />
                    </div>
                  </td>
                </tr>
              ))
            ) : disputes.length === 0 ? (
              <tr>
                <td colSpan={7}>{emptyState}</td>
              </tr>
            ) : (
              disputes.map((dispute) => (
                <tr
                  key={dispute.orderId}
                  tabIndex={0}
                  onClick={() => onViewDetail(dispute.orderId)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;

                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onViewDetail(dispute.orderId);
                    }
                  }}
                  aria-label={`Xem khiếu nại đơn hàng ${dispute.orderCode}`}
                  className="
                    group cursor-pointer transition-colors
                    hover:bg-slate-50/60
                    focus-visible:bg-slate-50/60
                    focus-visible:outline-2
                    focus-visible:outline-offset-[-2px]
                    focus-visible:outline-[#FF5E14]
                  "
                >
                  <td className="px-4 py-4 lg:px-5 xl:px-6">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p
                          className="truncate text-[13px] font-semibold leading-tight text-[#0F172A]"
                          title={dispute.orderCode}
                        >
                          {dispute.orderCode}
                        </p>
                        <span
                          className="text-[12px] font-medium text-slate-600"
                        >
                          {getDisputeCategoryLabel(dispute.disputeCategory)}
                        </span>
                      </div>

                      <p
                        className="truncate text-[12px] font-normal text-[#64748B]"
                        title={dispute.disputeReason ?? undefined}
                      >
                        {dispute.disputeReason || "Không có mô tả khiếu nại"}
                      </p>

                      {dispute.evidences.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <FileImage size={12} />
                          {dispute.evidences.length} bằng chứng
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    {renderUserName(
                      dispute.customerUserId,
                      dispute.customer,
                      dispute.customerNameLoading,
                      "customer",
                    )}
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    {renderUserName(
                      dispute.workerUserId,
                      dispute.worker,
                      dispute.workerNameLoading,
                      "worker",
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-4 text-left xl:px-4">
                    <span className="text-[13px] font-medium tabular-nums text-[#0F172A] lg:text-[14px]">
                      {formatCurrency(Number(dispute.agreedPrice))}
                    </span>
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    {renderPreviousStatus(dispute)}
                  </td>

                  <td className="px-3 py-4 xl:px-4">
                    {renderDisputedAt(dispute.disputedAt)}
                  </td>

                  <td className="whitespace-nowrap px-3 py-4">
                    <div className="flex items-center justify-center">
                      {renderAction(dispute)}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
