export interface PublicWorkerAreaDto {
  areaLabel: string | null;
  radiusKm: number;
}

export interface PublicWorkerServiceItemDto {
  id: string;
  serviceId: string;
  title: string | null;
  description: string | null;
  experienceYears: number;
  isActive: boolean;
}

export interface PublicServiceWorkerItemDto {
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
  serviceAreas: PublicWorkerAreaDto[];
}

export interface PublicWorkerStatsDto {
  averageRating: number;
  ratingCount: number;
  completedOrderCount: number;
  ratingDistribution: Record<number, number>;
}

export interface PublicWorkerProfileDto {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string;
  bio: string | null;
  isVerified: boolean;
  verifiedAt: Date | null;
  memberSince: Date;
  stats: PublicWorkerStatsDto;
  services: PublicWorkerServiceItemDto[];
  serviceAreas: PublicWorkerAreaDto[];
}

export interface PublicReviewMediaDto {
  id: string;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string | null;
  createdAt: Date;
}

export interface PublicWorkerReviewItemDto {
  id: string;
  serviceId: string | null;
  serviceName: string | null;
  rating: number;
  attitudeRating: string;
  qualityRating: string;
  speedRating: string;
  comment: string | null;
  isEdited: boolean;
  editedAt: Date | null;
  createdAt: Date;
  reviewer: {
    displayName: string;
  };
  media: PublicReviewMediaDto[];
}

