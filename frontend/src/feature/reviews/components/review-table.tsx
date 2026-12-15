import { Eye, Inbox, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReviewItem } from "../types";
import { CopyUuidValue, ReviewAvatar, ReviewRating, ReviewStatusBadge } from "./review-ui";

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" });

function ReviewTime({ value }: { value: string }) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return (
    <time dateTime={value}>
      {dateFormat.format(date)}{" "}
      <span className="text-[12px] text-slate-500 md:block">{timeFormat.format(date)}</span>
    </time>
  );
}

const SKELETON_ROWS = 5;
const columnClass = "min-w-0 md:px-3 md:first:pl-5 md:last:pr-5";
const cellClass = `${columnClass} align-middle md:py-4`;

function ReviewSkeletonRows({
  isHistory,
  hasAction,
}: {
  isHistory: boolean;
  hasAction: boolean;
}) {
  return Array.from({ length: SKELETON_ROWS }, (_, index) => (
    <tr
      key={`review-skeleton-${index}`}
      aria-hidden="true"
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 p-4 md:table-row md:p-0"
    >
      {isHistory ? (
        <>
          <td className={cellClass}>
            <Skeleton className="h-4 w-20 max-w-full rounded-md" />
          </td>
          <td className={`${cellClass} col-span-2 md:col-span-1`}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-24 max-w-full rounded-md" />
            </div>
          </td>
        </>
      ) : (
        <>
          <td className={cellClass}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-24 max-w-full rounded-md" />
            </div>
          </td>
          <td className={cellClass}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-24 max-w-full rounded-md" />
            </div>
          </td>
        </>
      )}

      <td className={`${cellClass} col-span-2 md:col-span-1`}>
        <Skeleton className="h-4 w-24 max-w-full rounded-md" />
      </td>

      <td className={`${cellClass} col-span-2 md:col-span-1`}>
        <div className="space-y-2">
          <Skeleton className="h-4 w-28 max-w-full rounded-md" />
          <Skeleton className="h-3.5 w-full max-w-[220px] rounded-md" />
        </div>
      </td>

      <td className={cellClass}>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-20 max-w-full rounded-md" />
          <Skeleton className="h-3 w-12 max-w-full rounded-md" />
        </div>
      </td>

      <td className={cellClass}>
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-24 max-w-full rounded-full" />
          <Skeleton className="h-3 w-28 max-w-full rounded-md" />
        </div>
      </td>

      {hasAction && (
        <td className="text-right align-middle md:px-3 md:py-4 md:text-center">
          <div className="flex justify-end md:justify-center">
            <Skeleton className="size-9 rounded-lg" />
          </div>
        </td>
      )}
    </tr>
  ));
}

interface Props {
  rows: ReviewItem[];
  loading: boolean;
  updating: boolean;
  changingResults: boolean;
  historyRole?: "customer" | "worker";
  onOpen?: (id: string) => void;
}

export default function ReviewTable({ rows, loading, updating, changingResults, historyRole, onOpen }: Props) {
  const isHistory = Boolean(historyRole);
  const partnerHeading = historyRole === "customer" ? "Thợ" : "Khách hàng";
  const headings = isHistory
    ? ["Mã đơn hàng", partnerHeading, "Dịch vụ", "Đánh giá", "Ngày đánh giá", "Trạng thái"]
    : ["Khách hàng", "Thợ", "Dịch vụ", "Đánh giá", "Ngày đánh giá", "Trạng thái", ...(onOpen ? ["Thao tác"] : [])];

  return (
    <div className="w-full overflow-x-auto overscroll-x-contain border-t border-slate-100 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin]">
      {changingResults && (
        <p role="status" className="flex items-center gap-2 bg-slate-50/70 px-4 py-2 text-[12px] text-slate-600">
          <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" /> Đang tải kết quả mới…
        </p>
      )}
      <table
        aria-label="Danh sách đánh giá"
        aria-busy={loading || updating || changingResults}
        className={`block w-full border-collapse text-left md:table md:table-fixed ${isHistory ? "md:min-w-[780px]" : "md:min-w-[980px]"}`}
      >
        <colgroup className="hidden md:table-column-group">
          {isHistory ? (
            <>
              <col className="w-[14%]" />
              <col className="w-[19%]" />
              <col className="w-[15%]" />
              <col />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
            </>
          ) : (
            <>
              <col className="w-[16%]" />
              <col className="w-[16%]" />
              <col className="w-[14%]" />
              <col />
              <col className="w-[12%]" />
              <col className="w-[15%]" />
              {onOpen && <col className="w-[76px]" />}
            </>
          )}
        </colgroup>
        <thead className="sr-only md:not-sr-only border-b border-slate-100 bg-slate-50/70 text-[12px] font-semibold text-[#0F172A] lg:text-[13px]">
          <tr>
            {headings.map((heading) => (
              <th
                key={heading}
                scope="col"
                className={`whitespace-nowrap py-3.5 font-semibold ${heading === "Thao tác" ? "px-3 text-center" : columnClass}`}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block divide-y divide-slate-100 text-[13px] md:table-row-group lg:text-[14px]">
          {loading ? (
            <ReviewSkeletonRows isHistory={isHistory} hasAction={Boolean(onOpen)} />
          ) : rows.length === 0 ? (
            <tr className="block md:table-row">
              <td colSpan={headings.length} className="block md:table-cell">
                <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
                  <Inbox aria-hidden="true" size={30} strokeWidth={1.5} className="text-slate-400" />
                  <p className="text-[14px] text-slate-500">Không tìm thấy đánh giá nào</p>
                </div>
              </td>
            </tr>
          ) : rows.map((review) => {
            const serviceLabel = review.serviceName?.trim() || "Chưa có thông tin dịch vụ";
            const moderationText = review.moderatedByUserId ? "Đã từng kiểm duyệt" : "Chưa từng kiểm duyệt";
            const partner = historyRole === "customer" ? review.worker : review.customer;
            const partnerFallback = historyRole === "customer" ? "Thợ chưa cập nhật" : "Khách hàng chưa cập nhật";

            return (
              <tr
                key={review.id}
                onClick={(event) => {
                  if (!onOpen || changingResults) return;
                  event.currentTarget.querySelector("button")?.focus();
                  onOpen(review.id);
                }}
                className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 p-4 md:table-row md:p-0 ${
                  changingResults
                    ? "opacity-60"
                    : !onOpen
                      ? ""
                      : "cursor-pointer transition-colors hover:bg-slate-50/60 focus-within:bg-slate-50/60"
                }`}
              >
                {isHistory ? (
                  <>
                    <td className={cellClass}>
                      <p className="text-[11px] font-medium text-slate-400 md:hidden">Mã đơn hàng</p>
                      <CopyUuidValue value={review.orderId} label="Sao chép mã đơn hàng" />
                    </td>
                    <td className={`${cellClass} col-span-2 md:col-span-1`}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ReviewAvatar person={partner} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-slate-400 md:hidden">{partnerHeading}</p>
                          <span className="block wrap-anywhere font-medium text-[#0F172A]">
                            {partner?.fullName || partnerFallback}
                          </span>
                        </div>
                      </div>
                    </td>
                  </>
                ) : (
                  <>
                    <td className={cellClass}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ReviewAvatar person={review.customer} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-slate-400 md:hidden">Khách hàng</p>
                          <span className="block wrap-anywhere font-medium text-[#0F172A]">
                            {review.customer?.fullName || "Khách hàng chưa cập nhật"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className={cellClass}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ReviewAvatar person={review.worker} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-slate-400 md:hidden">Thợ</p>
                          <span className="block wrap-anywhere font-medium text-[#0F172A]">
                            {review.worker?.fullName || "Thợ chưa cập nhật"}
                          </span>
                        </div>
                      </div>
                    </td>
                  </>
                )}

                <td className={`${cellClass} col-span-2 md:col-span-1`}>
                  <span className="text-[11px] text-slate-400 md:hidden">Dịch vụ: </span>
                  <span className="wrap-anywhere text-[13px] text-slate-700">{serviceLabel}</span>
                </td>

                <td className={`${cellClass} col-span-2 md:col-span-1`}>
                  <ReviewRating rating={review.rating} />
                  <p className={`mt-1 ${isHistory ? "line-clamp-3" : "line-clamp-2"} wrap-anywhere text-[13px] leading-5 text-slate-600`}>
                    {review.comment || "Không có nhận xét"}
                  </p>
                </td>

                <td className={`${cellClass} text-[12px] text-slate-600 tabular-nums sm:text-[13px]`}>
                  <ReviewTime value={review.createdAt} />
                </td>

                <td className={cellClass}>
                  <div className="flex flex-col items-start gap-1">
                    <ReviewStatusBadge status={review.status} />
                    <span className="text-[11px] text-slate-500">{moderationText}</span>
                  </div>
                </td>

                {onOpen && (
                  <td className="text-right align-middle md:px-3 md:py-4 md:text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      aria-label={`Xem đánh giá của ${review.customer?.fullName || "khách hàng"}`}
                      aria-haspopup="dialog"
                      disabled={changingResults}
                      className="cursor-pointer text-slate-500 hover:bg-orange-50 hover:text-[#FF5E14] focus-visible:ring-orange-200"
                    >
                      <Eye aria-hidden="true" className="size-4" />
                    </Button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
