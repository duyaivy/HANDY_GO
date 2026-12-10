
import { AlertTriangle, Eye, EyeOff, Star } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useReviewStatsQuery } from "../hooks/use-reviews";
import { getReviewError } from "../review-utils";
import { ReviewError } from "./review-ui";

const numberFormat = new Intl.NumberFormat("vi-VN");

export default function ReviewStats() {
  const { data, isPending, error, refetch } = useReviewStatsQuery();
  const cards = [
    { title: "Tổng đánh giá", value: data?.total, icon: Star, color: "bg-orange-50 text-[#FF5E14]" },
    { title: "Đang công khai", value: data?.byStatus.published, icon: Eye, color: "bg-emerald-50 text-emerald-600" },
    { title: "Đánh giá nghi vấn", value: data?.byStatus.flagged, icon: AlertTriangle, color: "bg-amber-50 text-amber-600" },
    { title: "Đã ẩn / Gỡ bỏ", value: data && data.byStatus.hidden + data.byStatus.removed, icon: EyeOff, color: "bg-slate-100 text-slate-600" },
  ];

  return (
    <section aria-label="Thống kê đánh giá" aria-busy={isPending}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map(({ title, value, icon: Icon, color }) => (
          <div key={title} className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-11 ${color}`}>
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-[#64748B] sm:text-[13px]">{title}</p>
              {isPending ? <Skeleton className="mt-2 h-6 w-10 rounded-md" /> : (
                <p className="text-xl font-semibold tracking-tight text-[#0F172A] sm:text-[24px]">
                  {value === undefined ? "—" : numberFormat.format(value)}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      {error && <ReviewError message={getReviewError(error, "Không thể tải thống kê đánh giá.")} onRetry={() => void refetch()} />}
    </section>
  );
}
