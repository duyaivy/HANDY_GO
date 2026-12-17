
import queryString from "query-string";
import http from "@/shared/api/http";
import type { PaginationResponse } from "@/shared/constants/type";
import type {
  ModerateReviewInput, ModerateReviewResponse, ReviewAnalysis, ReviewDetail, ReviewItem,
  ReviewQuery, ReviewResponse, ReviewStats,
} from "../types";

const path = "/api/reviews";
const options = { baseUrl: "", cache: "no-store", skipForbiddenToast: true } as const;

// Bound the browser wait even when shared auth refresh is still pending.
async function withReviewTimeout<T>(
  timeoutMs: number, send: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  signal.throwIfAborted();
  const timer = setTimeout(() => controller.abort(new DOMException("Review request timed out", "TimeoutError")), timeoutMs);
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([aborted, send(signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

const reviewsApi = {
  async list(query: ReviewQuery, signal: AbortSignal) {
    const { payload } = await http.get<PaginationResponse<ReviewItem> & { statusCode: number }>(
      `${path}?${queryString.stringify(query, { arrayFormat: "none" })}`, { ...options, signal },
    );
    return payload;
  },
  async stats(signal: AbortSignal) {
    const { payload } = await http.get<ReviewResponse<ReviewStats>>(`${path}/stats`, { ...options, signal });
    return payload.data;
  },
  async detail(id: string, signal: AbortSignal) {
    const { payload } = await withReviewTimeout(12_000, (signal) =>
      http.get<ReviewResponse<ReviewDetail>>(`${path}/${encodeURIComponent(id)}`, { ...options, signal }),
      signal,
    );
    if (payload?.data?.id !== id) throw new Error("Dữ liệu chi tiết không hợp lệ.");
    return payload.data;
  },
  async analyze(rating: number, comment: string | null) {
    const { payload } = await http.post<ReviewResponse<ReviewAnalysis>>(
      `${path}/analyze`, { rating, comment: comment ?? undefined }, options,
    );
    return payload.data;
  },
  async moderate(id: string, input: ModerateReviewInput, idempotencyKey?: string) {
    const { payload } = await withReviewTimeout(20_000, (signal) => http.patch<ModerateReviewResponse>(
      `${path}/${encodeURIComponent(id)}/moderate`, input, {
        ...options,
        signal,
        ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
      },
    ),
    );
    if (payload?.data?.id !== id) throw new Error("Phản hồi kiểm duyệt không hợp lệ.");
    return payload.data;
  },
};

export default reviewsApi;
