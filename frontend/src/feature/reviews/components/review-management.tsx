
"use client";

import { useEffect, useState } from "react";
import AdminPagination from "@/components/ui/admin-pagination";
import { useReviewListQuery } from "../hooks/use-reviews";
import { getReviewError } from "../review-utils";
import type { ReviewFilters } from "../types";
import ReviewDetailModal from "./review-detail-modal";
import ReviewFilterPanel from "./review-filters";
import ReviewTable from "./review-table";
import { ReviewError } from "./review-ui";

const defaultFilters: ReviewFilters = {
  status: [], rating: [], sentiment: [], sortBy: "newest",
};

export default function ReviewManagement() {
  const [filters, setFilters] = useState<ReviewFilters>(defaultFilters);
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const trimmedSearch = search.trim();
  const isDebouncing = trimmedSearch !== searchTerm;

  useEffect(() => {
    if (!isDebouncing) return;
    const timer = window.setTimeout(() => setSearchTerm(trimmedSearch), 300);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch, isDebouncing]);

  const list = useReviewListQuery({ ...filters, page, limit: pageSize, search: searchTerm || undefined }, !isDebouncing);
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

  return (
    <div className="w-full min-w-0 space-y-4 font-['Inter',sans-serif] leading-[1.6] text-[#0F172A] antialiased">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] sm:text-[24px]">Quản lý đánh giá</h1>
        <p className="mt-1 text-[14px] text-[#64748B]">Theo dõi và kiểm duyệt đánh giá của khách hàng về chất lượng dịch vụ.</p>
      </header>

      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <ReviewFilterPanel filters={filters} search={search} onReset={reset} pageSize={pageSize} onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }} onSearch={(value) => {
          setSearch(value);
          if (value.trim() !== trimmedSearch) setPage(1);
        }} onChange={(change) => {
          setFilters((previous) => ({ ...previous, ...change }));
          setPage(1);
        }} />
        {list.error && <ReviewError message={getReviewError(list.error, "Không thể tải danh sách đánh giá.")} onRetry={() => void list.refetch()} />}
        {(!list.error || list.data) && <ReviewTable rows={list.data?.data ?? []} loading={list.isPending || outOfRange} updating={list.isFetching} changingResults={changingResults} onOpen={setSelectedId} />}
        {meta && !outOfRange && <AdminPagination meta={meta} itemLabel="đánh giá" pending={changingResults} onPage={setPage} />}
      </section>
      {selectedId && <ReviewDetailModal key={selectedId} id={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
