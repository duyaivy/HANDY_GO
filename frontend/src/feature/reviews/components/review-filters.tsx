import { RotateCcw, Search, X } from "lucide-react";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MultiSelectDropdown from "@/components/ui/multi-select-dropdown";
import PageSizeSelect from "@/components/ui/page-size-select";
import { useReviewServices } from "../hooks/use-reviews";
import { STATUS_LABELS } from "../review-utils";
import type { ReviewFilters, ReviewStatus } from "../types";
import { fieldClass, ReviewSelect } from "./review-ui";

type Option<T extends string | number> = { value: T; label: string };
const ratings: Option<number>[] = [5, 4, 3, 2, 1].map((value) => ({ value, label: `${value} sao` }));
const statuses: Option<ReviewStatus>[] = (Object.keys(STATUS_LABELS) as ReviewStatus[])
  .map((value) => ({ value, label: STATUS_LABELS[value] }));

function MultiFilter<T extends string | number>({
  label, options, values = [], onChange, footer, max, selectAllChecked, onSelectAll,
}: {
  label: string;
  options: Option<T>[];
  values?: T[];
  onChange: (values: T[] | undefined) => void;
  footer?: ReactNode;
  max?: number;
  selectAllChecked?: boolean;
  onSelectAll?: () => void;
}) {
  function remove(id: T) {
    const next = values.filter((value) => value !== id);
    onChange(next.length ? next : undefined);
  }

  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[12px] font-medium text-slate-600">{label}</span>
      <MultiSelectDropdown
        label={label}
        placeholder="Tất cả"
        value={values}
        options={options}
        maxSelections={max}
        footer={footer}
        selectAllChecked={selectAllChecked}
        onSelectAll={onSelectAll}
        onChange={(next) => onChange(next.length ? next : undefined)}
      />
      {values.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {values.map((id) => {
            const name = options.find((option) => option.value === id)?.label ?? "Dịch vụ chưa cập nhật";
            return (
              <button
                key={id}
                type="button"
                aria-label={`Xóa ${name}`}
                onClick={() => remove(id)}
                className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[12px] font-medium text-orange-800 transition-colors hover:bg-orange-100"
              >
                <span className="truncate">{name}</span>
                <X aria-hidden="true" className="size-3 shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface Props {
  filters: ReviewFilters;
  search?: string;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  onSearch?: (value: string) => void;
  onChange: (change: Partial<ReviewFilters>) => void;
  onReset: () => void;
}

export default function ReviewFilterPanel({
  filters,
  search,
  pageSize,
  onPageSizeChange,
  onSearch,
  onChange,
  onReset,
}: Props) {
  const services = useReviewServices();
  const options: Option<string>[] = (services.data?.pages.flatMap((page) => page.data) ?? [])
    .map((service) => ({ value: service.id, label: service.name }));

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onSearch ? (
          <label className="relative w-full min-w-0 sm:w-auto sm:max-w-md sm:grow">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              aria-label="Tìm kiếm"
              placeholder="Tìm tên khách hàng, tên thợ hoặc nội dung nhận xét"
              className={`${fieldClass} h-10 pl-10 md:text-[13px] focus-visible:border-[#FF5E14] focus-visible:ring-1 focus-visible:ring-[#FF5E14]`}
              value={search}
              onChange={(event) => onSearch(event.target.value)}
            />
          </label>
        ) : (
          <p className="text-[13px] font-medium text-slate-700">Bộ lọc lịch sử</p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onReset}
            className="cursor-pointer rounded-lg text-[13px] font-medium text-slate-500 hover:bg-orange-50 hover:text-[#FF5E14]"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" /> Đặt lại bộ lọc
          </Button>
          <PageSizeSelect value={pageSize} onChange={onPageSizeChange} />
        </div>
      </div>
      <div className={`grid grid-cols-2 gap-3 ${onSearch ? "md:grid-cols-4" : "sm:grid-cols-3"}`}>
        <MultiFilter
          label="Dịch vụ"
          options={options}
          values={filters.serviceId}
          max={50}
          selectAllChecked={Boolean(filters.serviceSelectAll)}
          onSelectAll={() => onChange({ serviceId: undefined, serviceSelectAll: true })}
          onChange={(serviceId) => onChange({ serviceId, serviceSelectAll: false })}
          footer={(
            <>
              {services.isFetching && <p role="status" className="p-2 text-[12px] text-slate-500">Đang tải dịch vụ…</p>}
              {services.isError && (
                <p role="alert" className="p-2 text-[12px] text-red-600">
                  Không tải được dịch vụ.{" "}
                  <button
                    type="button"
                    className="cursor-pointer font-medium underline"
                    onClick={() => void (services.isFetchNextPageError ? services.fetchNextPage() : services.refetch())}
                  >
                    Thử lại
                  </button>
                </p>
              )}
              {services.isSuccess && !options.length && <p className="p-2 text-[12px] text-slate-500">Chưa có dịch vụ</p>}
              {services.hasNextPage && !services.isError && (
                <button
                  type="button"
                  disabled={services.isFetching}
                  className="w-full cursor-pointer rounded-lg p-2 text-left text-[12px] font-medium text-[#FF5E14] hover:bg-orange-50 disabled:opacity-50"
                  onClick={() => void services.fetchNextPage()}
                >
                  Xem thêm dịch vụ
                </button>
              )}
            </>
          )}
        />
        <MultiFilter label="Số sao" options={ratings} values={filters.rating} onChange={(rating) => onChange({ rating })} />
        <MultiFilter label="Trạng thái" options={statuses} values={filters.status} onChange={(status) => onChange({ status })} />
        {onSearch && (
          <ReviewSelect
            label="Kiểm duyệt"
            value={filters.isModerated?.toString() ?? ""}
            onChange={(event) => onChange({ isModerated: event.target.value === "" ? undefined : event.target.value === "true" })}
          >
            <option value="">Tất cả</option>
            <option value="true">Đã từng kiểm duyệt</option>
            <option value="false">Chưa từng kiểm duyệt</option>
          </ReviewSelect>
        )}
      </div>
    </div>
  );
}
