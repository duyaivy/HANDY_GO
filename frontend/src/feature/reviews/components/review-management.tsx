"use client";

import { useState } from "react";
import ReviewDetailModal from "./review-detail-modal";
import ReviewList from "./review-list";

export default function ReviewManagement() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <div className="w-full min-w-0 space-y-4 font-['Inter',sans-serif] leading-[1.6] text-[#0F172A] antialiased">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] sm:text-[24px]">Quản lý đánh giá</h1>
        <p className="mt-1 text-[14px] text-[#64748B]">Theo dõi và kiểm duyệt đánh giá của khách hàng về chất lượng dịch vụ.</p>
      </header>

      <ReviewList onOpen={setSelectedId} />
      {selectedId && <ReviewDetailModal key={selectedId} id={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
