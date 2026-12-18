import { ApiProperty } from '@nestjs/swagger';
import { ApiResponseDto } from '@app/common';
import type {
  PublicReviewMediaDto,
  PublicWorkerReviewItemDto,
} from './public-worker-response.dto.js';

class PublicReviewAuthorDto {
  @ApiProperty({ example: 'Khách hàng ẩn danh' })
  displayName!: string;
}

class PublicReviewWorkerDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'N*** V*** A***' })
  displayName!: string;

  @ApiProperty({ example: true })
  isVerified!: boolean;
}

class PublicServiceReviewMediaDto implements PublicReviewMediaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['image', 'video'] })
  mediaType!: string;

  @ApiProperty({ format: 'uri' })
  mediaUrl!: string;

  @ApiProperty({ type: String, format: 'uri', nullable: true })
  thumbnailUrl!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class PublicServiceReviewItemDto implements Omit<
  PublicWorkerReviewItemDto,
  'attitudeRating' | 'qualityRating' | 'speedRating'
> {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  serviceId!: string;

  @ApiProperty()
  serviceName!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ enum: ['good', 'neutral', 'bad'], nullable: true })
  attitudeRating!: string | null;

  @ApiProperty({ enum: ['good', 'neutral', 'bad'], nullable: true })
  qualityRating!: string | null;

  @ApiProperty({ enum: ['good', 'neutral', 'bad'], nullable: true })
  speedRating!: string | null;

  @ApiProperty({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({ type: PublicReviewWorkerDto })
  worker!: PublicReviewWorkerDto;

  @ApiProperty({ type: PublicReviewAuthorDto })
  reviewer!: PublicReviewAuthorDto;

  @ApiProperty({
    type: [PublicServiceReviewMediaDto],
    description: 'Tệp đính kèm đủ điều kiện công khai. Hiện trả về mảng rỗng.',
  })
  media!: PublicServiceReviewMediaDto[];

  @ApiProperty()
  isEdited!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  editedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

class PublicServiceReviewStatsDto {
  @ApiProperty({ example: 4.8, minimum: 0, maximum: 5 })
  averageRating!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  ratingCount!: number;

  @ApiProperty({
    type: 'object',
    required: ['1', '2', '3', '4', '5'],
    properties: Object.fromEntries(
      [1, 2, 3, 4, 5].map((rating) => [
        rating,
        { type: 'integer', minimum: 0 },
      ]),
    ),
    example: { 1: 0, 2: 0, 3: 2, 4: 16, 5: 82 },
  })
  ratingDistribution!: Record<number, number>;

  @ApiProperty({ type: 'integer', minimum: 0 })
  commentCount!: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 0 })
  mediaCount!: number;
}

class PublicServiceReviewPaginationDto {
  @ApiProperty({ type: 'integer', minimum: 1, example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 50, example: 10 })
  limit!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  totalPages!: number;
}

export class PublicServiceReviewsResponseDto extends ApiResponseDto<
  PublicServiceReviewItemDto[]
> {
  @ApiProperty({ type: PublicServiceReviewStatsDto })
  stats!: PublicServiceReviewStatsDto;

  @ApiProperty({ type: [PublicServiceReviewItemDto], nullable: false })
  declare data: PublicServiceReviewItemDto[];

  @ApiProperty({ type: PublicServiceReviewPaginationDto })
  pagination!: PublicServiceReviewPaginationDto;
}
