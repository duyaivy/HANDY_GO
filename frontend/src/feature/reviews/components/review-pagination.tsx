import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useId } from "react";
import type { PaginationResponse } from "@/shared/constants/type";

type Metadata = PaginationResponse<unknown>["meta"];

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100];

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]";

function getVisiblePages(page: number, totalPages: number) {
  const visiblePages: (number | "ellipsis-left" | "ellipsis-right")[] = [];
  const safeCurrentPage = Math.min(Math.max(1, page), totalPages);
  const windowSize = 5;

  const start = Math.max(
    1,
    Math.min(
      safeCurrentPage - Math.floor(windowSize / 2),
      totalPages - windowSize + 1,
    ),
  );
  const end = Math.min(totalPages, start + windowSize - 1);

  const pageNumbers = new Set<number>([1, totalPages]);
  for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
    pageNumbers.add(pageNumber);
  }

  const sortedPages = [...pageNumbers].sort((a, b) => a - b);
  for (let index = 0; index < sortedPages.length; index += 1) {
    const pageNumber = sortedPages[index];
    const previous = sortedPages[index - 1];

    if (previous !== undefined && pageNumber - previous === 2) {
      visiblePages.push(previous + 1);
    } else if (previous !== undefined && pageNumber - previous > 2) {
      visiblePages.push(previous === 1 ? "ellipsis-left" : "ellipsis-right");
    }

    visiblePages.push(pageNumber);
  }

  return visiblePages;
}

export default function ReviewPagination({ meta, pending, updating = false, onPage, onLimit }: {
  meta: Metadata;
  pending: boolean;
  updating?: boolean;
  onLimit: (limit: number) => void;
  onPage: (page: number) => void;
}) {
  const limitId = useId();
  const { page, total, limit } = meta;
  const totalPages = Math.max(1, meta.totalPages);
  const safeCurrentPage = Math.min(Math.max(1, page), totalPages);
  const visiblePages = getVisiblePages(safeCurrentPage, totalPages);

  return (
    <div className="border-t border-slate-100 px-3 py-4 sm:px-6">
      <div className="flex flex-col items-center justify-between gap-3 text-[13px] text-[#64748B] xl:flex-row">
        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          <span>· Tổng {total} đánh giá</span>

          {updating && <span>· Đang cập nhật...</span>}

          <div className="flex items-center gap-2">
            <label
              htmlFor={limitId}
              className="whitespace-nowrap text-[12px] text-[#64748B]"
            >
              Số dòng/trang
            </label>

            <div className="relative">
              <select
                id={limitId}
                aria-label="Số dòng/trang"
                value={limit}
                disabled={pending}
                onChange={(event) => {
                  const nextLimit = Number(event.target.value);
                  if (PAGE_SIZE_OPTIONS.includes(nextLimit)) {
                    onLimit(nextLimit);
                  }
                }}
                className={`h-9 min-w-[74px] cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white py-1.5 pl-3 pr-8 text-[13px] font-medium text-slate-700 outline-none transition-colors focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>

              <ChevronDown
                size={14}
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
            </div>
          </div>
        </div>

        <nav
          aria-label="Phân trang đánh giá"
          className="flex max-w-full flex-wrap items-center justify-center gap-1 sm:gap-2"
        >
          <button
            type="button"
            aria-label="Trang trước"
            disabled={pending || safeCurrentPage <= 1}
            onClick={() => onPage(safeCurrentPage - 1)}
            className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Previous</span>
          </button>

          {visiblePages.map((pageNumber) =>
            typeof pageNumber === "number" ? (
              <button
                key={pageNumber}
                type="button"
                aria-label={`Trang ${pageNumber}`}
                disabled={pending}
                onClick={() => onPage(pageNumber)}
                aria-current={safeCurrentPage === pageNumber ? "page" : undefined}
                className={`h-10 min-w-10 cursor-pointer rounded-xl px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  safeCurrentPage === pageNumber
                    ? "bg-[#FF5E14] text-white shadow-sm"
                    : "bg-white text-slate-900 hover:bg-slate-100"
                } ${FOCUS_RING}`}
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
            aria-label="Trang sau"
            disabled={pending || safeCurrentPage >= totalPages}
            onClick={() => onPage(safeCurrentPage + 1)}
            className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      </div>
    </div>
  );
}
