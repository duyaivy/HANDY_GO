
import queryString from "query-string";
import http from "@/shared/api/http";
import type { PaginationResponse } from "@/shared/constants/type";
import type {
  ModerateReviewInput, ModerateReviewResponse, ReviewAnalysis, ReviewDetail, ReviewItem,
  ReviewQuery, ReviewResponse, ReviewStats,
} from "../types";

const path = "/api/reviews";
const options = { baseUrl: "", cache: "no-store", skipForbiddenToast: true } as const;

const reviewsApi = {
  async list(query: ReviewQuery, signal: AbortSignal) {
    const { payload } = await http.get<PaginationResponse<ReviewItem> & { statusCode: number }>(
      `${path}?${queryString.stringify(query)}`, { ...options, signal },
    );
    return payload;
  },
  async stats(signal: AbortSignal) {
    const { payload } = await http.get<ReviewResponse<ReviewStats>>(`${path}/stats`, { ...options, signal });
    return payload.data;
  },
  async detail(id: string, signal: AbortSignal) {
    const { payload } = await http.get<ReviewResponse<ReviewDetail>>(
      `${path}/${encodeURIComponent(id)}`, { ...options, signal },
    );
    return payload.data;
  },
  async analyze(rating: number, comment: string | null) {
    const { payload } = await http.post<ReviewResponse<ReviewAnalysis>>(
      `${path}/analyze`, { rating, comment: comment ?? undefined }, options,
    );
    return payload.data;
  },
  async moderate(id: string, input: ModerateReviewInput) {
    const { payload } = await http.patch<ModerateReviewResponse>(
      `${path}/${encodeURIComponent(id)}/moderate`, input, options,
    );
    return payload.data;
  },
};

export default reviewsApi;
