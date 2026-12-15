import { Check, ChevronDown, Copy, Star } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { STATUS_LABELS, shortUuid } from "../review-utils";
import type { ReviewPerson, ReviewStatus } from "../types";

const statusColors = {
  published: "border-emerald-200 bg-emerald-50 text-emerald-700",
  flagged: "border-amber-200 bg-amber-50 text-amber-700",
  hidden: "border-slate-200 bg-slate-100 text-slate-600",
  removed: "border-red-200 bg-red-50 text-red-700",
} satisfies Record<ReviewStatus, string>;

export const fieldClass =
  "w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-[#0F172A] outline-none transition-colors placeholder:text-slate-400 focus:border-[#FF5E14] focus:ring-1 focus:ring-[#FF5E14] disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#FF5E14] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#E65310] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500";

export function ReviewSelect({ label, children, ...props }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[12px] font-medium text-slate-600">{label}</span>
      <span className="relative block">
        <select
          className={`${fieldClass} h-10 cursor-pointer appearance-none truncate pl-3 pr-8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]`}
          {...props}
        >
          {children}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      </span>
    </label>
  );
}

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-medium ${statusColors[status]}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ReviewRating({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
      <span aria-hidden="true" className="inline-flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={`size-3.5 ${
              star <= rating
                ? "fill-amber-400 text-amber-500"
                : "fill-slate-100 text-slate-300"
            }`}
          />
        ))}
      </span>
      <span className="text-[13px] tabular-nums">
        {rating}/5 <span className="sr-only">sao</span>
      </span>
    </span>
  );
}

export function ReviewError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="px-5 py-6 text-center">
      <p role="alert" className="text-[13px] text-red-600">{message}</p>
      {onRetry && (
        <button type="button" className="mt-2 cursor-pointer text-[13px] font-semibold text-[#FF5E14] hover:underline" onClick={onRetry}>
          Thử lại
        </button>
      )}
    </div>
  );
}

export function ReviewAvatar({ person }: { person: ReviewPerson | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = person?.avatarUrl;
  return (
    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-orange-50 text-[13px] font-semibold text-[#FF5E14]">
      {url && url !== failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" onError={() => setFailed(url)} className="size-full object-cover" />
      ) : person?.fullName?.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export function CopyUuidValue({ value, label = "Sao chép mã" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span title={value} className="truncate font-mono text-[12px] text-slate-700">
        {shortUuid(value)}
      </span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          void handleCopy();
        }}
        title={`${label}: ${value}`}
        aria-label={`${label} ${value}`}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded p-0.5 text-slate-400 transition-colors hover:text-[#FF5E14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5E14]"
      >
        {copied ? (
          <>
            <Check aria-hidden="true" className="size-3.5 text-emerald-600" />
            <span className="text-[11px] font-medium text-emerald-600">Đã sao chép</span>
          </>
        ) : (
          <Copy aria-hidden="true" className="size-3.5" />
        )}
      </button>
    </span>
  );
}
