
import { ImageIcon, Inbox, LoaderCircle, Video } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatReviewDate } from "../review-utils";
import type { ReviewItem } from "../types";
import { ReviewRating, ReviewStatusBadge } from "./review-ui";

const headings = ["Khách hàng / Thợ", "Đánh giá", "Ngày đánh giá", "Trạng thái"];
const cellClass = "px-3 py-3 first:pl-4 last:pr-4 sm:px-4 sm:py-4 sm:first:pl-5 sm:last:pr-5";

interface Props {
  rows: ReviewItem[];
  loading: boolean;
  updating: boolean;
  changingResults: boolean;
  onOpen: (id: string) => void;
}

export default function ReviewTable({ rows, loading, updating, changingResults, onOpen }: Props) {
  return (
    <div className="w-full overflow-x-auto overscroll-x-contain border-t border-slate-100 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin]">
      {changingResults && (
        <p role="status" className="flex items-center gap-2 bg-slate-50/70 px-4 py-2 text-[12px] text-slate-600">
          <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" /> Đang tải kết quả mới…
        </p>
      )}
      <table aria-label="Danh sách đánh giá" aria-busy={loading || updating || changingResults} className="w-full min-w-[580px] table-fixed border-collapse text-left xl:min-w-0">
        <colgroup>
          <col className="w-[26%]" /><col className="w-[36%]" /><col className="w-[21%]" /><col className="w-[17%]" />
        </colgroup>
        <thead className="border-b border-slate-100 bg-slate-50/70 text-[12px] font-semibold text-[#0F172A] lg:text-[13px]">
          <tr>
            {headings.map((heading) => <th key={heading} scope="col" className={`${cellClass} whitespace-nowrap`}>{heading}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-[13px] lg:text-[14px]">
          {loading ? (
            Array.from({ length: 5 }, (_, row) => (
              <tr key={row} aria-hidden="true">
                {headings.map((heading, index) => (
                  <td key={heading} className={cellClass}><Skeleton className={index < 2 ? "h-8 w-4/5 rounded-md" : "h-5 w-4/5 rounded-full"} /></td>
                ))}
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={headings.length}>
                <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
                  <Inbox aria-hidden="true" size={30} strokeWidth={1.5} className="text-slate-400" />
                  <p className="text-[14px] text-slate-500">Không tìm thấy đánh giá nào</p>
                </div>
              </td>
            </tr>
          ) : rows.map((review) => (
            <tr key={review.id} onClick={(event) => {
              if (changingResults) return;
              event.currentTarget.querySelector("button")?.focus();
              onOpen(review.id);
            }} className={changingResults ? "opacity-60" : "cursor-pointer transition-colors hover:bg-orange-50/40 focus-within:bg-orange-50/40"}>
              <td className={cellClass}>
                <button type="button" aria-haspopup="dialog" disabled={changingResults} className="block max-w-full cursor-pointer truncate rounded text-left font-medium text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] disabled:cursor-default">
                  <span className="sr-only">Xem đánh giá của </span>{review.customer?.fullName || "Khách hàng chưa cập nhật"}
                </button>
                <p className="mt-0.5 truncate text-[12px] text-[#64748B]">Thợ: {review.worker?.fullName || "Chưa cập nhật"}</p>
              </td>
              <td className={cellClass}>
                <div className="flex items-center gap-2">
                  <ReviewRating rating={review.rating} />
                  {review.media.some((file) => file.mediaType.toLowerCase() === "image") && <ImageIcon aria-label="Có ảnh đính kèm" className="size-3.5 text-slate-400" />}
                  {review.media.some((file) => file.mediaType.toLowerCase() === "video") && <Video aria-label="Có video đính kèm" className="size-3.5 text-slate-400" />}
                </div>
                <p className="mt-0.5 line-clamp-2 wrap-anywhere text-[12px] text-slate-600">{review.comment || "Không có nhận xét"}</p>
              </td>
              <td className={`${cellClass} text-[12px] text-slate-600 tabular-nums sm:text-[13px]`}>
                <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt)}</time>
              </td>
              <td className={cellClass}><ReviewStatusBadge status={review.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
