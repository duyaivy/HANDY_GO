import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const PUBLIC_REVIEW_SORT_FIELDS = [
  'newest',
  'highest_rating',
  'lowest_rating',
  'oldest',
] as const;
export type PublicReviewSortBy = (typeof PUBLIC_REVIEW_SORT_FIELDS)[number];

export class ListPublicWorkerReviewsDto {
  @ApiPropertyOptional({
    description: 'Lọc đánh giá theo số sao (1-5)',
    minimum: 1,
    maximum: 5,
    example: 5,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'rating phải là số nguyên' })
  @Min(1, { message: 'rating tối thiểu là 1' })
  @Max(5, { message: 'rating tối đa là 5' })
  rating?: number;

  @ApiPropertyOptional({
    description: 'Lọc đánh giá theo ID dịch vụ',
    example: '00000000-0000-4000-8000-000000000001',
  })
  @IsOptional()
  @IsUUID('all', { message: 'serviceId phải đúng định dạng UUID' })
  serviceId?: string;

  @ApiPropertyOptional({
    description: 'Chỉ lấy đánh giá có hình ảnh/video',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true || value === 1 || value === '1') {
      return true;
    }
    if (value === 'false' || value === false || value === 0 || value === '0') {
      return false;
    }
    return value;
  })
  @IsBoolean({ message: 'hasMedia phải là boolean (true/false)' })
  hasMedia?: boolean;

  @ApiPropertyOptional({
    description: 'Tiêu chí sắp xếp: newest, highest_rating, lowest_rating, oldest',
    enum: PUBLIC_REVIEW_SORT_FIELDS,
    default: 'newest',
  })
  @IsOptional()
  @IsIn(PUBLIC_REVIEW_SORT_FIELDS, {
    message:
      'sortBy phải là một trong các giá trị: newest, highest_rating, lowest_rating, oldest',
  })
  sortBy?: PublicReviewSortBy = 'newest';

  @ApiPropertyOptional({
    description: 'Số trang (bắt đầu từ 1)',
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page tối thiểu là 1' })
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Số lượng đánh giá mỗi trang (tối đa 50)',
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  limit?: number = 10;
}

