"use client";

import { ChevronDown } from "lucide-react";

const PAGE_SIZES: readonly number[] = [5, 10, 20, 50, 100];

export default function PageSizeSelect({ value, onChange }: {
  value: number;
  onChange: (size: number) => void;
}) {
  return (
    <label className="ml-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-slate-600 dark:rounded-lg dark:bg-slate-900 dark:text-slate-300 min-[420px]:dark:pl-2">
      <span className="hidden min-[420px]:inline">Hiển thị</span>
      <span className="relative">
        <select
          aria-label="Số bản ghi mỗi trang"
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-8 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white pr-7 pl-2 text-xs font-medium text-slate-900 outline-none scheme-light focus-visible:border-[#FF5E14] focus-visible:ring-2 focus-visible:ring-[#FF5E14]/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:scheme-dark"
        >
          {!PAGE_SIZES.includes(value) && <option value={value} hidden>{value} bản ghi</option>}
          {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} bản ghi</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
      </span>
    </label>
  );
}
