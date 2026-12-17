"use client";

import { Popover } from "@base-ui/react/popover";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import AdminPagination from "@/components/ui/admin-pagination";
import { useReviewListQuery } from "../hooks/use-reviews";
import { getReviewError, SORT_OPTIONS } from "../review-utils";
import type { ReviewFilters, ReviewSort } from "../types";
import ReviewFilterPanel from "./review-filters";
import ReviewTable from "./review-table";
import { ReviewError } from "./review-ui";

const defaultFilters: ReviewFilters = { sortBy: "newest" };

function SortMenu({ value, disabled, onChange }: {
  value: ReviewSort;
  disabled: boolean;
  onChange: (sortBy: ReviewSort) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        type="button"
        disabled={disabled}
        className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#FF5E14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {SORT_OPTIONS[value].trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={4} className="z-[110]">
          <Popover.Popup
            aria-label="Sắp xếp đánh giá"
            className="w-44 rounded-xl border border-slate-200 bg-white p-1 text-[13px] text-slate-700 shadow-lg"
          >
            {(Object.keys(SORT_OPTIONS) as ReviewSort[]).map((option) => {
              const selected = option === value;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-orange-50/70 ${
                    selected ? "bg-orange-50 font-medium text-[#FF5E14]" : ""
                  }`}
                >
                  <span>{SORT_OPTIONS[option].label}</span>
                  {selected && <Check aria-hidden="true" className="size-3.5" />}
                </button>
              );
            })}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export default function ReviewList({ scope, onOpen }: {
  scope?: { customerUserId: string } | { workerUserId: string };
  onOpen?: (id: string) => void;
}) {
  const [pageSize, setPageSize] = useState(10);
  const [filters, setFilters] = useState<ReviewFilters>(defaultFilters);
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const trimmedSearch = search.trim();
  const isDebouncing = trimmedSearch !== searchTerm;

  useEffect(() => {
    if (!isDebouncing) return;
    const timer = window.setTimeout(() => setSearchTerm(trimmedSearch), 300);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch, isDebouncing]);

  const list = useReviewListQuery({ ...filters, ...scope, page, limit: pageSize, search: searchTerm || undefined }, !isDebouncing);
  const meta = list.data?.meta;
  const lastPage = Math.max(1, meta?.totalPages ?? 1);
  const outOfRange = !isDebouncing && !list.isPlaceholderData && list.isSuccess && meta?.page === page && page > lastPage;
  const changingResults = isDebouncing || list.isPlaceholderData || outOfRange;

  if (outOfRange) setPage(lastPage);

  function reset() {
    setFilters(defaultFilters);
    setSearch("");
    setSearchTerm("");
    setPage(1);
  }

  function updateFilters(change: Partial<ReviewFilters>) {
    setFilters((previous) => ({ ...previous, ...change }));
    setPage(1);
  }

  const historyRole = scope ? ("customerUserId" in scope ? "customer" : "worker") : undefined;

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <ReviewFilterPanel
        filters={filters}
        search={search}
        pageSize={pageSize}
        onPageSizeChange={(limit) => {
          setPageSize(limit);
          setPage(1);
        }}
        onReset={reset}
        onSearch={onOpen && ((value) => {
          setSearch(value);
          if (value.trim() !== trimmedSearch) setPage(1);
        })}
        onChange={updateFilters}
      />
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/40 px-4 py-2 sm:px-5">
        <p className="text-[12px] font-medium text-slate-500">Danh sách đánh giá</p>
        <SortMenu value={filters.sortBy} disabled={changingResults} onChange={(sortBy) => updateFilters({ sortBy })} />
      </div>
      {list.error && <ReviewError message={getReviewError(list.error, "Không thể tải danh sách đánh giá.")} onRetry={() => void list.refetch()} />}
      {(!list.error || list.data) && (
        <ReviewTable
          rows={list.data?.data ?? []}
          loading={list.isPending || outOfRange}
          updating={list.isFetching}
          changingResults={changingResults}
          historyRole={historyRole}
          onOpen={onOpen}
        />
      )}
      {meta && !outOfRange && (
        <AdminPagination
          meta={meta}
          itemLabel="đánh giá"
          pending={changingResults}
          updating={list.isFetching && !list.isPending}
          onPage={setPage}
        />
      )}
    </section>
  );
}
