import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const PUBLIC_WORKER_SORT_FIELDS = [
  'rating',
  'experience',
  'completedOrders',
] as const;
export type PublicWorkerSortBy = (typeof PUBLIC_WORKER_SORT_FIELDS)[number];

export const PUBLIC_SORT_ORDERS = ['asc', 'desc'] as const;
export type PublicSortOrder = (typeof PUBLIC_SORT_ORDERS)[number];

export class ListPublicServiceWorkersDto {
  @ApiPropertyOptional({
    description: 'Lọc theo tên khu vực (quận/huyện, tỉnh/thành phố)',
    example: 'Quận 1',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Khu vực phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Khu vực tối đa 100 ký tự' })
  area?: string;

  @ApiPropertyOptional({
    description: 'Vĩ độ để lọc thợ phục vụ khu vực này (tùy chọn)',
    example: 10.7769,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'latitude phải là số' })
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({
    description: 'Kinh độ để lọc thợ phục vụ khu vực này (tùy chọn)',
    example: 106.7009,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'longitude phải là số' })
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({
    description: 'Lọc theo điểm đánh giá trung bình tối thiểu (1-5)',
    minimum: 1,
    maximum: 5,
    example: 4,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'minRating phải là số' })
  @Min(1, { message: 'minRating tối thiểu là 1' })
  @Max(5, { message: 'minRating tối đa là 5' })
  minRating?: number;

  @ApiPropertyOptional({
    description: 'Tiêu chí sắp xếp: rating, experience, completedOrders',
    enum: PUBLIC_WORKER_SORT_FIELDS,
    default: 'rating',
  })
  @IsOptional()
  @IsIn(PUBLIC_WORKER_SORT_FIELDS, {
    message: 'sortBy phải là một trong các giá trị: rating, experience, completedOrders',
  })
  sortBy?: PublicWorkerSortBy = 'rating';

  @ApiPropertyOptional({
    description: 'Thứ tự sắp xếp: desc hoặc asc',
    enum: PUBLIC_SORT_ORDERS,
    default: 'desc',
  })
  @IsOptional()
  @IsIn(PUBLIC_SORT_ORDERS, {
    message: 'sortOrder phải là asc hoặc desc',
  })
  sortOrder?: PublicSortOrder = 'desc';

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
    description: 'Số lượng thợ mỗi trang (tối đa 50)',
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  limit?: number = 10;
}

