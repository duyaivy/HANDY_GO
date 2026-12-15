export const AdminReviewStatus = {
  PUBLISHED: 'published',
  HIDDEN: 'hidden',
  FLAGGED: 'flagged',
  REMOVED: 'removed',
} as const;

export type AdminReviewStatus =
  (typeof AdminReviewStatus)[keyof typeof AdminReviewStatus];

export const ADMIN_REVIEW_STATUS_LIST = Object.values(AdminReviewStatus);

export const ReviewSentiment = {
  NEGATIVE: 'negative',
  NEUTRAL: 'neutral',
  POSITIVE: 'positive',
} as const;

export type ReviewSentiment =
  (typeof ReviewSentiment)[keyof typeof ReviewSentiment];

export const REVIEW_SENTIMENT_LIST = Object.values(ReviewSentiment);

export const ModerationReasonType = {
  FALSE_POSITIVE: 'false_positive',
  FALSE_NEGATIVE: 'false_negative',
  SPAM_SEEDING: 'spam_seeding',
  ABUSIVE_CONTENT: 'abusive_content',
  IRRELEVANT: 'irrelevant',
  VERIFIED_LEGITIMATE: 'verified_legitimate',
  OTHER: 'other',
} as const;

export type ModerationReasonType =
  (typeof ModerationReasonType)[keyof typeof ModerationReasonType];

export const MODERATION_REASON_TYPE_LIST = Object.values(ModerationReasonType);

export const AdminReviewSortBy = {
  NEWEST: 'newest',
  OLDEST: 'oldest',
  HIGHEST_RATING: 'highest_rating',
  LOWEST_RATING: 'lowest_rating',
} as const;

export type AdminReviewSortBy =
  (typeof AdminReviewSortBy)[keyof typeof AdminReviewSortBy];

export const ADMIN_REVIEW_SORT_BY_LIST = Object.values(AdminReviewSortBy);

export const ADMIN_REVIEWS_DEFAULT_PAGE = 1;
export const ADMIN_REVIEWS_DEFAULT_LIMIT = 10;
export const ADMIN_REVIEWS_MAX_LIMIT = 100;

export const MIN_RATING_STAR = 1;
export const MAX_RATING_STAR = 5;
export const NEGATIVE_MAX_RATING = 2;
export const NEUTRAL_RATING = 3;
export const POSITIVE_MIN_RATING = 4;

export const REVIEW_MODERATED_EVENT_TYPE = 'review.moderated';
export const REVIEW_MODERATION_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const REVIEW_MODERATION_IDEMPOTENCY_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;
