
export type ReviewStatus = "published" | "flagged" | "hidden" | "removed";
export type ReviewSentiment = "positive" | "neutral" | "negative";
export type ReviewCriterionRating = "good" | "neutral" | "bad";
export type ReviewSort = "newest" | "oldest" | "highest_rating" | "lowest_rating";
export type ModerationReason =
  | "false_positive" | "false_negative" | "spam_seeding" | "abusive_content"
  | "irrelevant" | "verified_legitimate" | "other";
export type SuspiciousFlag =
  | "rating_text_mismatch" | "possible_seeding" | "contains_contact_or_link" | "gibberish_or_spam";

export interface ReviewFilters {
  status?: ReviewStatus[];
  rating?: number[];
  serviceId?: string[];
  serviceSelectAll?: boolean;
  isModerated?: boolean;
  sortBy: ReviewSort;
}

export interface ReviewQuery extends Omit<ReviewFilters, "serviceSelectAll"> {
  page: number;
  limit: number;
  search?: string;
  customerUserId?: string;
  workerUserId?: string;
}

export interface ReviewAnalysis {
  textSentiment: ReviewSentiment;
  starSentiment: ReviewSentiment;
  score: number;
  confidence: number;
  matchedPositiveTerms: string[];
  matchedNegativeTerms: string[];
  negatedTerms: string[];
  suspiciousFlags: SuspiciousFlag[];
  isSuspicious: boolean;
  suggestedReasonType: ModerationReason | null;
}

export interface ReviewPerson {
  id: string;
  fullName: string;
  avatarUrl: string | null;
}

export interface ReviewMedia {
  id: string;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface ReviewItem {
  id: string;
  orderId: string;
  serviceId?: string | null;
  serviceName?: string | null;
  customerUserId: string;
  workerUserId: string;
  customer: ReviewPerson | null;
  worker: ReviewPerson | null;
  moderator: ReviewPerson | null;
  rating: number;
  sentiment: ReviewSentiment;
  analysis: ReviewAnalysis;
  attitudeRating: string | null;
  qualityRating: string | null;
  speedRating: string | null;
  comment: string | null;
  status: ReviewStatus;
  isEdited: boolean;
  editedAt: string | null;
  moderatedByUserId: string | null;
  moderationNote: string | null;
  createdAt: string;
  updatedAt: string;
  media: ReviewMedia[];
}

interface WorkerReviewStats {
  averageRating: number;
  ratingCount: number;
}

export interface ReviewDetail extends ReviewItem {
  workerProfile: (WorkerReviewStats & { id: string; status: string }) | null;
}

export interface ReviewStats {
  total: number;
  byStatus: Record<ReviewStatus, number>;
  bySentiment: Record<ReviewSentiment, number>;
  ratingDistribution: Record<number, number>;
  editedCount: number;
  withMediaCount: number;
  moderatedCount: number;
}

export interface ModerateReviewInput {
  status: ReviewStatus;
  reasonType?: ModerationReason;
  moderationNote?: string;
}

export interface ReviewModerationDraft {
  status: ReviewStatus | "";
  reasonType: ModerationReason | "";
  note: string;
}

export interface ReviewResponse<T> {
  statusCode: number;
  data: T;
}

export interface ModerateReviewResponse extends ReviewResponse<ReviewItem> {
  message: string;
  workerStats: WorkerReviewStats;
}
