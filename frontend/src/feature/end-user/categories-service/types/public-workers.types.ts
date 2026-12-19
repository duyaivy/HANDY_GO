export type PublicWorkerSortBy = "rating" | "experience" | "completedOrders";
export type PublicSortOrder = "asc" | "desc";
export type PublicReviewSortBy =
  | "newest"
  | "highest_rating"
  | "lowest_rating"
  | "oldest";

export interface PublicWorkerArea {
  areaLabel: string | null;
  radiusKm: number;
}

export interface PublicServiceWorkerCountsItem {
  serviceId: string;
  workerCount: number;
}

export interface PublicServiceWorkerCountsResponse {
  statusCode: number;
  message: string;
  data: {
    counts: Record<string, number>;
    items: PublicServiceWorkerCountsItem[];
  };
}

export interface PublicServiceWorkersQueryParams {
  latitude?: number;
  longitude?: number;
  minRating?: number;
  sortBy?: PublicWorkerSortBy;
  sortOrder?: PublicSortOrder;
  page?: number;
  limit?: number;
}

export interface PublicServiceWorkerItem {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string;
  isVerified: boolean;
  experienceYears: number;
  completedOrderCount: number;
  averageRating: number;
  ratingCount: number;
  serviceAreas: PublicWorkerArea[];
}

export interface PublicPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PublicServiceWorkersResponse {
  statusCode: number;
  message: string;
  data: {
    serviceId: string;
    total: number;
    items: PublicServiceWorkerItem[];
    pagination: PublicPaginationMeta;
  };
}

export interface PublicWorkerServiceItem {
  id: string;
  serviceId: string;
  title: string | null;
  description: string | null;
  experienceYears: number;
  isActive: boolean;
}

export interface PublicWorkerStats {
  averageRating: number;
  ratingCount: number;
  completedOrderCount: number;
  ratingDistribution: Record<string, number>;
}

export interface PublicWorkerProfile {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string;
  bio: string | null;
  isVerified: boolean;
  verifiedAt: string | null;
  memberSince: string;
  stats: PublicWorkerStats;
  services: PublicWorkerServiceItem[];
  serviceAreas: PublicWorkerArea[];
}

export interface PublicWorkerProfileResponse {
  statusCode: number;
  message: string;
  data: PublicWorkerProfile;
}

export interface PublicWorkerReviewsQueryParams {
  rating?: number;
  serviceId?: string;
  hasMedia?: boolean;
  sortBy?: PublicReviewSortBy;
  page?: number;
  limit?: number;
}

export interface PublicReviewMedia {
  id: string;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface PublicWorkerReviewItem {
  id: string;
  serviceId: string | null;
  serviceName: string | null;
  rating: number;
  attitudeRating: string;
  qualityRating: string;
  speedRating: string;
  comment: string | null;
  isEdited: boolean;
  editedAt: string | null;
  createdAt: string;
  reviewer: {
    displayName: string;
  };
  media: PublicReviewMedia[];
}

export interface PublicWorkerReviewsResponse {
  statusCode: number;
  message: string;
  worker: {
    id: string;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
  };
  stats: PublicWorkerStats;
  data: PublicWorkerReviewItem[];
  pagination: PublicPaginationMeta;
}
