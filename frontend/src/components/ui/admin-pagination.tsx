import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PaginationResponse } from "@/shared/constants/type";

type Metadata = PaginationResponse<unknown>["meta"];

export default function AdminPagination({ meta, itemLabel, pending, updating = false, onPage }: {
  meta: Metadata;
  itemLabel: string;
  pending: boolean;
  updating?: boolean;
  onPage: (page: number) => void;
}) {
  const { page, total, limit } = meta;
  const last = Math.max(1, meta.totalPages);
  const start = Math.max(1, Math.min(page - 2, last - 4));
  const end = Math.min(last, start + 4);
  const pages = [...new Set([1, ...Array.from({ length: end - start + 1 }, (_, index) => start + index), last])];
  const firstItem = (page - 1) * limit + 1;
  const lastItem = Math.min(page * limit, total);
  const summary = firstItem <= lastItem
    ? `Hiển thị ${firstItem}–${lastItem} trong ${total} ${itemLabel}`
    : `${total} ${itemLabel}`;
  const navigationClass = "inline-flex h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent";

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-3 py-4 text-[13px] text-[#64748B] sm:px-6 xl:flex-row">
      <p>
        {summary}
        {updating && " · Đang cập nhật..."}
      </p>
      <nav aria-label={`Phân trang ${itemLabel}`} className="flex max-w-full flex-wrap items-center justify-center gap-1 sm:gap-2">
        <button type="button" aria-label="Trang trước" disabled={pending || page <= 1} onClick={() => onPage(Math.min(page - 1, last))} className={navigationClass}>
          <ChevronLeft aria-hidden="true" className="size-4" /> <span className="hidden sm:inline">Previous</span>
        </button>
        {pages.map((number, index) => (
          <span key={number} className="flex items-center gap-1 sm:gap-2">
            {index > 0 && number - pages[index - 1] > 1 && <span aria-hidden="true" className="min-w-5 text-center">…</span>}
            <button type="button" aria-label={`Trang ${number}`} aria-current={page === number ? "page" : undefined} disabled={pending} onClick={() => { if (page !== number) onPage(number); }} className={`h-10 min-w-10 cursor-pointer rounded-xl px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${page === number ? "bg-[#FF5E14] text-white" : "text-slate-700 hover:bg-slate-50"}`}>
              {number}
            </button>
          </span>
        ))}
        <button type="button" aria-label="Trang sau" disabled={pending || page >= last} onClick={() => onPage(page + 1)} className={navigationClass}>
          <span className="hidden sm:inline">Next</span> <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </nav>
    </div>
  );
}
