import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { parseMultiSelectQuery } from '@app/common';
import {
  ADMIN_REVIEW_SORT_BY_LIST,
  ADMIN_REVIEW_STATUS_LIST,
  ADMIN_REVIEWS_DEFAULT_LIMIT,
  ADMIN_REVIEWS_DEFAULT_PAGE,
  ADMIN_REVIEWS_MAX_LIMIT,
  AdminReviewSortBy,
  AdminReviewStatus,
  MAX_RATING_STAR,
  MIN_RATING_STAR,
  REVIEW_SENTIMENT_LIST,
  ReviewSentiment,
} from '../reviews.constants.js';

function parseOptionalBoolean(value: unknown): unknown {
  if (value === 'true' || value === true || value === 1 || value === '1') {
    return true;
  }
  if (value === 'false' || value === false || value === 0 || value === '0') {
    return false;
  }
  return value;
}

function parseRatingQuery(value: unknown): unknown {
  const parsed = parseMultiSelectQuery(value);
  return Array.isArray(parsed)
    ? parsed.map((item) => (typeof item === 'string' ? Number(item) : item))
    : parsed;
}

export class ListAdminReviewsDto {
  @ApiPropertyOptional({
    description: 'Số trang (mặc định: 1)',
    default: ADMIN_REVIEWS_DEFAULT_PAGE,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page tối thiểu là 1' })
  page?: number = ADMIN_REVIEWS_DEFAULT_PAGE;

  @ApiPropertyOptional({
    description: 'Số bản ghi trên mỗi trang (mặc định: 10, tối đa: 100)',
    default: ADMIN_REVIEWS_DEFAULT_LIMIT,
    example: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(ADMIN_REVIEWS_MAX_LIMIT, {
    message: `limit tối đa là ${ADMIN_REVIEWS_MAX_LIMIT}`,
  })
  limit?: number = ADMIN_REVIEWS_DEFAULT_LIMIT;

  @ApiPropertyOptional({
    description:
      'Lọc theo một hoặc nhiều trạng thái kiểm duyệt (phân tách bằng dấu phẩy hoặc lặp query param)',
    enum: ADMIN_REVIEW_STATUS_LIST,
    isArray: true,
    example: [AdminReviewStatus.PUBLISHED, AdminReviewStatus.HIDDEN],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(ADMIN_REVIEW_STATUS_LIST.length)
  @IsIn(ADMIN_REVIEW_STATUS_LIST, {
    each: true,
    message: `status phải là một hoặc nhiều giá trị trong: ${ADMIN_REVIEW_STATUS_LIST.join(', ')}`,
  })
  status?: AdminReviewStatus[];

  @ApiPropertyOptional({
    description:
      'Lọc theo một hoặc nhiều nhóm cảm xúc (phân tách bằng dấu phẩy hoặc lặp query param)',
    enum: REVIEW_SENTIMENT_LIST,
    isArray: true,
    example: [ReviewSentiment.NEGATIVE, ReviewSentiment.POSITIVE],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(REVIEW_SENTIMENT_LIST.length)
  @IsIn(REVIEW_SENTIMENT_LIST, {
    each: true,
    message: `sentiment phải là một hoặc nhiều giá trị trong: ${REVIEW_SENTIMENT_LIST.join(', ')}`,
  })
  sentiment?: ReviewSentiment[];

  @ApiPropertyOptional({
    description:
      'Lọc theo một hoặc nhiều mức sao chính xác (1-5; phân tách bằng dấu phẩy hoặc lặp query param)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
    isArray: true,
    example: [1, 5],
  })
  @IsOptional()
  @Transform(({ value }) => parseRatingQuery(value))
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_RATING_STAR)
  @IsInt({ each: true, message: 'rating phải là số nguyên' })
  @Min(MIN_RATING_STAR, {
    each: true,
    message: `rating tối thiểu là ${MIN_RATING_STAR}`,
  })
  @Max(MAX_RATING_STAR, {
    each: true,
    message: `rating tối đa là ${MAX_RATING_STAR}`,
  })
  rating?: number[];

  @ApiPropertyOptional({
    description:
      'Lọc theo một hoặc nhiều dịch vụ (UUID v4; phân tách bằng dấu phẩy hoặc lặp query param)',
    type: String,
    isArray: true,
    format: 'uuid',
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true, message: 'serviceId phải là UUID v4 hợp lệ' })
  serviceId?: string[];

  @ApiPropertyOptional({
    description: 'Lọc số sao tối thiểu (1-5)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'minRating phải là số nguyên' })
  @Min(MIN_RATING_STAR, {
    message: `minRating tối thiểu là ${MIN_RATING_STAR}`,
  })
  @Max(MAX_RATING_STAR, { message: `minRating tối đa là ${MAX_RATING_STAR}` })
  minRating?: number;

  @ApiPropertyOptional({
    description: 'Lọc số sao tối đa (1-5)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'maxRating phải là số nguyên' })
  @Min(MIN_RATING_STAR, {
    message: `maxRating tối thiểu là ${MIN_RATING_STAR}`,
  })
  @Max(MAX_RATING_STAR, { message: `maxRating tối đa là ${MAX_RATING_STAR}` })
  maxRating?: number;

  @ApiPropertyOptional({
    description: 'Lọc theo ID người dùng thợ (UUID v4)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'workerUserId phải là UUID v4 hợp lệ' })
  workerUserId?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo ID người dùng khách hàng (UUID v4)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'customerUserId phải là UUID v4 hợp lệ' })
  customerUserId?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo ID đơn hàng (UUID v4)',
  })
  @IsOptional()
  @IsUUID('4', { message: 'orderId phải là UUID v4 hợp lệ' })
  orderId?: string;

  @ApiPropertyOptional({
    description: 'Lọc đánh giá có đính kèm hình ảnh/video hay không',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: 'hasMedia phải là boolean' })
  hasMedia?: boolean;

  @ApiPropertyOptional({
    description: 'Lọc đánh giá đã từng được khách hàng chỉnh sửa hay chưa',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: 'isEdited phải là boolean' })
  isEdited?: boolean;

  @ApiPropertyOptional({
    description: 'Lọc đánh giá đã qua kiểm duyệt của admin hay chưa',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean({ message: 'isModerated phải là boolean' })
  isModerated?: boolean;

  @ApiPropertyOptional({
    description:
      'Tìm kiếm theo nội dung nhận xét, ghi chú kiểm duyệt, tên khách hàng hoặc tên thợ',
    example: 'làm ẩu',
  })
  @IsOptional()
  @IsString({ message: 'search phải là chuỗi ký tự' })
  search?: string;

  @ApiPropertyOptional({
    description: 'Tiêu chí sắp xếp',
    enum: ADMIN_REVIEW_SORT_BY_LIST,
    default: AdminReviewSortBy.NEWEST,
  })
  @IsOptional()
  @IsIn(ADMIN_REVIEW_SORT_BY_LIST, {
    message: `sortBy phải là một trong: ${ADMIN_REVIEW_SORT_BY_LIST.join(', ')}`,
  })
  sortBy?: AdminReviewSortBy = AdminReviewSortBy.NEWEST;
}
