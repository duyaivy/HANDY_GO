
import { ChevronDown, RotateCcw, Search } from "lucide-react";
import MultiSelectDropdown from "@/components/ui/multi-select-dropdown";
import PageSizeSelect from "@/components/ui/page-size-select";
import { hasConflictingReviewRating, SENTIMENT_LABELS, STATUS_LABELS } from "../review-utils";
import type { ReviewFilters, ReviewSentiment, ReviewSort, ReviewStatus } from "../types";
import { fieldClass, ReviewSelect } from "./review-ui";

const sortOptions = {
  newest: "Mới nhất",
  oldest: "Cũ nhất",
  highest_rating: "Sao cao nhất",
  lowest_rating: "Sao thấp nhất",
} satisfies Record<ReviewSort, string>;

const booleanFilters = [
  { key: "hasMedia", label: "Đính kèm" },
  { key: "isEdited", label: "Đã chỉnh sửa" },
  { key: "isModerated", label: "Đã kiểm duyệt" },
] as const;

const statusOptions = (Object.keys(STATUS_LABELS) as ReviewStatus[])
  .map((value) => ({ value, label: STATUS_LABELS[value] }));
const ratingOptions = [1, 2, 3, 4, 5].map((value) => ({ value, label: `${value} sao` }));
const sentimentOptions = (Object.keys(SENTIMENT_LABELS) as ReviewSentiment[])
  .map((value) => ({ value, label: SENTIMENT_LABELS[value] }));

interface Props {
  filters: ReviewFilters;
  search: string;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  onSearch: (value: string) => void;
  onChange: (change: Partial<ReviewFilters>) => void;
  onReset: () => void;
}

export default function ReviewFilterPanel({ filters, search, pageSize, onPageSizeChange, onSearch, onChange, onReset }: Props) {
  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <h2 className="text-[16px] font-semibold text-[#0F172A]">Danh sách đánh giá</h2>
        <button type="button" onClick={onReset} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-[#FF5E14]">
          <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" /> <span className="sr-only sm:not-sr-only">Đặt lại bộ lọc</span>
        </button>
        <PageSizeSelect value={pageSize} onChange={onPageSizeChange} />
      </div>
      <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-[minmax(240px,300px)_repeat(4,minmax(0,1fr))]">
        <label className="relative col-span-2 block w-full min-w-0 max-w-[300px] md:col-span-4 xl:col-span-1">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">
            Tìm kiếm
          </span>

          <span className="relative block">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
            />

            <input
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Tìm kiếm đánh giá..."
              className={`${fieldClass} h-10 pl-9`}
            />
          </span>
        </label>
        <div className="min-w-0">
          <label htmlFor="review-status-filter" className="mb-1 block text-[12px] font-medium text-slate-600">Trạng thái</label>
          <MultiSelectDropdown id="review-status-filter" label="Trạng thái" placeholder="Tất cả" value={filters.status} options={statusOptions} onChange={(status) => onChange({ status })} />
        </div>
        <div className="min-w-0">
          <label htmlFor="review-rating-filter" className="mb-1 block text-[12px] font-medium text-slate-600">Số sao</label>
          <MultiSelectDropdown id="review-rating-filter" label="Số sao" placeholder="Tất cả" value={filters.rating} options={ratingOptions} onChange={(rating) => onChange({ rating })} />
        </div>
        <div className="min-w-0">
          <label htmlFor="review-sentiment-filter" className="mb-1 block text-[12px] font-medium text-slate-600">Cảm xúc theo số sao</label>
          <MultiSelectDropdown id="review-sentiment-filter" label="Cảm xúc theo số sao" placeholder="Tất cả" value={filters.sentiment} options={sentimentOptions} onChange={(sentiment) => onChange({ sentiment })} />
        </div>
        <ReviewSelect label="Sắp xếp" value={filters.sortBy} onChange={(event) => onChange({ sortBy: event.target.value as ReviewSort })}>
          {Object.entries(sortOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </ReviewSelect>
      </div>
      {(filters.status.length > 1 || filters.rating.length > 1 || filters.sentiment.length > 1) && (
        <p role="status" className="text-xs text-slate-600">Tạm thời, các mục có nhiều lựa chọn sẽ được bỏ qua khi lọc đánh giá.</p>
      )}
      {hasConflictingReviewRating(filters) && (
        <p role="status" className="text-xs text-slate-600">Nhóm cảm xúc không khớp với số sao đã chọn. Danh sách đang lọc theo số sao.</p>
      )}
      <details className="group">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-[#FF5E14] [&::-webkit-details-marker]:hidden">
          Bộ lọc mở rộng <ChevronDown aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          {booleanFilters.map(({ key, label }) => (
            <ReviewSelect key={key} label={label} value={String(filters[key] ?? "")} onChange={({ target }) => onChange({ [key]: target.value === "" ? undefined : target.value === "true" })}>
              <option value="">Tất cả</option>
              <option value="true">Có</option>
              <option value="false">Không</option>
            </ReviewSelect>
          ))}
        </div>
      </details>
    </div>
  );
}
