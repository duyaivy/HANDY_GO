import { z } from "zod";
import type { PublicReviewSortBy } from "./public-workers.types";

export interface ServiceReviewParams {
  page: number;
  limit: number;
  rating?: 1 | 2 | 3 | 4 | 5;
  hasComment?: true;
  sortBy: PublicReviewSortBy;
}

const criterion = z.enum(["good", "neutral", "bad"]).nullable();
const count = z.int().nonnegative();

export const serviceReviewsSchema = z.object({
  stats: z.object({
    averageRating: z.number().min(0).max(5),
    ratingCount: count,
    ratingDistribution: z.record(z.enum(["1", "2", "3", "4", "5"]), count),
    commentCount: count,
  }),
  data: z.array(z.object({
    id: z.string(),
    serviceId: z.string(),
    rating: z.int().min(1).max(5),
    attitudeRating: criterion,
    qualityRating: criterion,
    speedRating: criterion,
    comment: z.string().nullable(),
    worker: z.object({ displayName: z.string(), isVerified: z.boolean() }),
    reviewer: z.object({ displayName: z.string() }),
    isEdited: z.boolean(),
    createdAt: z.iso.datetime({ offset: true }),
  })),
  pagination: z.object({
    page: z.int().positive(),
    limit: z.int().positive(),
    total: count,
    totalPages: count,
  }),
});

export type ServiceReview = z.infer<typeof serviceReviewsSchema>["data"][number];
