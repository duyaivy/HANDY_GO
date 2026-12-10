
import { ChevronDown, RotateCcw, Search } from "lucide-react";
import { SENTIMENT_LABELS, STATUS_LABELS } from "../review-utils";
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

const ratingGroups = {
  negative: [1, 2],
  neutral: [3],
  positive: [4, 5],
} satisfies Record<ReviewSentiment, number[]>;

interface Props {
  filters: ReviewFilters;
  search: string;
  onSearch: (value: string) => void;
  onChange: (change: Partial<ReviewFilters>) => void;
  onReset: () => void;
}

export default function ReviewFilterPanel({ filters, search, onSearch, onChange, onReset }: Props) {
  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold text-[#0F172A]">Danh sách đánh giá</h2>
        <button type="button" onClick={onReset} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:text-[#FF5E14]">
          <RotateCcw aria-hidden="true" className="size-3.5" /> Đặt lại bộ lọc
        </button>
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
        <ReviewSelect label="Trạng thái" value={filters.status ?? ""} onChange={(event) => onChange({ status: (event.target.value || undefined) as ReviewStatus | undefined })}>
          <option value="">Tất cả</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </ReviewSelect>
        <ReviewSelect label="Số sao" value={filters.rating ?? ""} onChange={(event) => onChange({ rating: Number(event.target.value) || undefined })}>
          <option value="">Tất cả</option>
          {[1, 2, 3, 4, 5].map((rating) => (
            <option key={rating} value={rating} disabled={Boolean(filters.sentiment && !ratingGroups[filters.sentiment].includes(rating))}>
              {rating} sao
            </option>
          ))}
        </ReviewSelect>
        <ReviewSelect label="Cảm xúc theo số sao" value={filters.sentiment ?? ""} onChange={(event) => onChange({ sentiment: (event.target.value || undefined) as ReviewSentiment | undefined })}>
          <option value="">Tất cả</option>
          {(Object.keys(SENTIMENT_LABELS) as ReviewSentiment[]).map((sentiment) => (
            <option key={sentiment} value={sentiment} disabled={Boolean(filters.rating && !ratingGroups[sentiment].includes(filters.rating))}>
              {SENTIMENT_LABELS[sentiment]}
            </option>
          ))}
        </ReviewSelect>
        <ReviewSelect label="Sắp xếp" value={filters.sortBy} onChange={(event) => onChange({ sortBy: event.target.value as ReviewSort })}>
          {Object.entries(sortOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </ReviewSelect>
      </div>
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
