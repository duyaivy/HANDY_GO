import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown, RotateCcw, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useReviewServices } from "../hooks/use-reviews";
import { STATUS_LABELS } from "../review-utils";
import type { ReviewFilters, ReviewStatus } from "../types";
import { fieldClass, ReviewSelect } from "./review-ui";

type Option<T> = { id: T; name: string };
const ratings = [5, 4, 3, 2, 1].map((id) => ({ id, name: `${id} sao` }));
const statuses = (Object.keys(STATUS_LABELS) as ReviewStatus[]).map((id) => ({ id, name: STATUS_LABELS[id] }));

function MultiFilter<T extends string | number>({ label, options, values = [], onChange, children, max }: {
  label: string;
  options: Option<T>[];
  values?: T[];
  onChange: (values: T[] | undefined) => void;
  children?: ReactNode;
  max?: number;
}) {
  const [open, setOpen] = useState(false);

  function toggle(id: T) {
    const next = values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
    onChange(next.length ? next : undefined);
  }

  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[12px] font-medium text-slate-600">{label}</span>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={label}
          className={`${fieldClass} flex h-10 cursor-pointer items-center justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] ${
            open ? "border-[#FF5E14] ring-1 ring-[#FF5E14]" : ""
          }`}
        >
          <span className="min-w-0 flex-1 truncate">
            {values.length ? `Đã chọn (${values.length})` : "Tất cả"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner align="start" sideOffset={6} className="z-[110]">
            <Popover.Popup
              aria-label={label}
              className="w-[max(14.5rem,var(--anchor-width))] max-w-[min(300px,calc(100vw-32px))] overflow-hidden rounded-xl border border-slate-200 bg-white text-[13px] text-slate-800 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5">
                <span className="text-[12px] font-semibold text-slate-700">Chọn {label.toLowerCase()}</span>
                <button
                  type="button"
                  disabled={values.length === 0}
                  onClick={() => onChange(undefined)}
                  className="cursor-pointer text-[12px] font-medium text-[#FF5E14] hover:text-orange-700 disabled:cursor-not-allowed disabled:text-slate-300"
                >
                  Xóa chọn
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto overscroll-contain p-1.5">
                {options.map(({ id, name }) => {
                  const checked = values.includes(id);
                  return (
                    <label
                      key={id}
                      className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 wrap-anywhere text-[13px] transition-colors hover:bg-orange-50 ${
                        checked ? "bg-orange-50/60 font-medium text-slate-900" : "text-slate-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 cursor-pointer accent-[#FF5E14]"
                        checked={checked}
                        disabled={Boolean(max && values.length >= max && !checked)}
                        onChange={() => toggle(id)}
                      />
                      <span className="min-w-0 flex-1">{name}</span>
                      {checked && <Check aria-hidden="true" className="size-3.5 shrink-0 text-[#FF5E14]" />}
                    </label>
                  );
                })}
                {max && values.length >= max && (
                  <p className="px-2.5 py-1.5 text-[12px] text-slate-500">Chọn tối đa {max} dịch vụ.</p>
                )}
                {children}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
                <span className="text-[11px] text-slate-500">
                  {values.length === 0 ? "Hiển thị tất cả" : `${values.length} lựa chọn`}
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="cursor-pointer rounded-lg bg-[#FF5E14] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#E65310] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]"
                >
                  Xong
                </button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {values.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {values.map((id) => {
            const name = options.find((option) => option.id === id)?.name ?? "Dịch vụ chưa cập nhật";
            return (
              <button
                key={id}
                type="button"
                aria-label={`Xóa ${name}`}
                onClick={() => toggle(id)}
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
  onSearch?: (value: string) => void;
  onChange: (change: Partial<ReviewFilters>) => void;
  onReset: () => void;
}

export default function ReviewFilterPanel({ filters, search, onSearch, onChange, onReset }: Props) {
  const services = useReviewServices();
  const options = services.data?.pages.flatMap((page) => page.data) ?? [];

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
        <Button
          type="button"
          variant="ghost"
          onClick={onReset}
          className="ml-auto cursor-pointer rounded-lg text-[13px] font-medium text-slate-500 hover:bg-orange-50 hover:text-[#FF5E14]"
        >
          <RotateCcw aria-hidden="true" className="size-3.5" /> Đặt lại bộ lọc
        </Button>
      </div>
      <div className={`grid grid-cols-2 gap-3 ${onSearch ? "md:grid-cols-4" : "sm:grid-cols-3"}`}>
        <MultiFilter label="Dịch vụ" options={options} values={filters.serviceId} max={50} onChange={(serviceId) => onChange({ serviceId })}>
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
        </MultiFilter>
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
