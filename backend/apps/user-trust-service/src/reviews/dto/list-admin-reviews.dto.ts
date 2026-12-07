import {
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
    description: 'Lọc theo trạng thái kiểm duyệt của đánh giá',
    enum: ADMIN_REVIEW_STATUS_LIST,
    example: AdminReviewStatus.PUBLISHED,
  })
  @IsOptional()
  @IsIn(ADMIN_REVIEW_STATUS_LIST, {
    message: `status phải là một trong: ${ADMIN_REVIEW_STATUS_LIST.join(', ')}`,
  })
  status?: AdminReviewStatus;

  @ApiPropertyOptional({
    description:
      'Lọc theo nhóm cảm xúc: negative (1-2 sao), neutral (3 sao), positive (4-5 sao)',
    enum: REVIEW_SENTIMENT_LIST,
    example: ReviewSentiment.NEGATIVE,
  })
  @IsOptional()
  @IsIn(REVIEW_SENTIMENT_LIST, {
    message: `sentiment phải là một trong: ${REVIEW_SENTIMENT_LIST.join(', ')}`,
  })
  sentiment?: ReviewSentiment;

  @ApiPropertyOptional({
    description: 'Lọc chính xác theo số sao (1-5)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'rating phải là số nguyên' })
  @Min(MIN_RATING_STAR, { message: `rating tối thiểu là ${MIN_RATING_STAR}` })
  @Max(MAX_RATING_STAR, { message: `rating tối đa là ${MAX_RATING_STAR}` })
  rating?: number;

  @ApiPropertyOptional({
    description: 'Lọc số sao tối thiểu (1-5)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'minRating phải là số nguyên' })
  @Min(MIN_RATING_STAR, { message: `minRating tối thiểu là ${MIN_RATING_STAR}` })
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
  @Min(MIN_RATING_STAR, { message: `maxRating tối thiểu là ${MIN_RATING_STAR}` })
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

