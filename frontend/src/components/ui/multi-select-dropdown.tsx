"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

type Option<T> = { value: T; label: string };

type Props<T> = {
  id?: string;
  label: string;
  placeholder: string;
  value: readonly T[];
  options: readonly Option<T>[];
  onChange: (value: T[]) => void;
  maxSelections?: number;
  size?: "default" | "lg";
  footer?: ReactNode;
  selectAllChecked?: boolean;
  onSelectAll?: () => void;
};

export default function MultiSelectDropdown<T extends string | number>({
  id,
  label,
  placeholder,
  value,
  options,
  onChange,
  maxSelections = Infinity,
  size = "default",
  footer,
  selectAllChecked = false,
  onSelectAll,
}: Props<T>) {
  const selected = new Set(value);
  const usesUnfilteredSelectAll = Boolean(onSelectAll);
  const isSelectAllActive = usesUnfilteredSelectAll && selectAllChecked;
  const exceedsLimit = options.length > maxSelections;
  const allSelected = usesUnfilteredSelectAll
    ? isSelectAllActive || options.length === 0
    : exceedsLimit
      ? selected.size === 0
      : options.every((option) => selected.has(option.value));
  const cannotUncheckInSelectAll = isSelectAllActive && options.length - 1 > maxSelections;
  let summary = placeholder;
  if (isSelectAllActive) {
    if (options.length === 1) {
      summary = options[0].label;
    } else if (options.length > 1) {
      summary = `${options.length} lựa chọn`;
    }
  } else if (value.length === 1) {
    summary = options.find((option) => option.value === value[0])?.label ?? String(value[0]);
  } else if (value.length > 1) {
    summary = `${value.length} lựa chọn`;
  }

  return (
    <Popover.Root>
      <Popover.Trigger
        id={id}
        type="button"
        aria-label={label}
        aria-description={summary}
        className={`group flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-[13px] text-slate-900 outline-none hover:bg-slate-50 focus-visible:border-[#FF5E14] focus-visible:ring-2 focus-visible:ring-[#FF5E14]/20 data-popup-open:border-[#FF5E14] ${size === "lg" ? "h-11" : "h-10"}`}
      >
        <span className="truncate" title={summary}>{summary}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-slate-400 transition-transform group-data-popup-open:rotate-180" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={6} collisionPadding={8} className="z-[120]">
          <Popover.Popup className="flex max-h-[min(20rem,var(--available-height))] w-[max(15rem,var(--anchor-width))] max-w-(--available-width) flex-col rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
            <Popover.Title className="sr-only">{label}</Popover.Title>
            <div className="flex flex-wrap justify-between gap-2 border-b border-slate-100 px-2 pb-2 text-xs font-medium">
              <button
                type="button"
                disabled={allSelected}
                onClick={() => {
                  if (onSelectAll) {
                    onSelectAll();
                    return;
                  }
                  onChange(exceedsLimit ? [] : options.map((option) => option.value));
                }}
                className="rounded text-orange-700 hover:text-orange-800 focus-visible:outline-[#FF5E14] disabled:text-slate-400"
              >
                Chọn tất cả
              </button>
              <button
                type="button"
                disabled={isSelectAllActive ? options.length === 0 : selected.size === 0}
                onClick={() => onChange([])}
                className="rounded text-orange-700 hover:text-orange-800 focus-visible:outline-[#FF5E14] disabled:text-slate-400"
              >
                Bỏ chọn tất cả
              </button>
            </div>
            {exceedsLimit && (
              <p className="px-2 pt-2 text-xs text-slate-600">
                {cannotUncheckInSelectAll
                  ? `Danh sách có hơn ${maxSelections} mục. Hãy bấm Bỏ chọn tất cả để chọn tối đa ${maxSelections} mục cụ thể.`
                  : `Chọn tối đa ${maxSelections} mục cụ thể hoặc chọn tất cả để hiển thị mọi kết quả.`}
              </p>
            )}
            <div className="min-h-0 overflow-y-auto pt-1">
              {options.map((option) => {
                const checked = isSelectAllActive || selected.has(option.value);
                const checkboxDisabled = isSelectAllActive
                  ? cannotUncheckInSelectAll
                  : selected.size >= maxSelections && !selected.has(option.value);
                return (
                  <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-orange-50 has-disabled:cursor-not-allowed has-disabled:opacity-50">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={checkboxDisabled}
                      onChange={(event) => {
                        if (isSelectAllActive) {
                          if (cannotUncheckInSelectAll) return;
                          onChange(options.filter((item) => item.value !== option.value).map((item) => item.value));
                          return;
                        }
                        onChange(event.target.checked
                          ? [...value, option.value]
                          : value.filter((item) => item !== option.value));
                      }}
                      className="size-4 shrink-0 accent-[#FF5E14] focus-visible:outline-[#FF5E14]"
                    />
                    <span className="min-w-0 wrap-break-word">{option.label}</span>
                  </label>
                );
              })}
              {footer}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
