import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';
import { parseMultiSelectQuery } from '@app/common';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export const MAX_SERVICE_CATEGORY_IDS = 50;

export class QueryServiceDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Filter services by one or more category UUIDs (supports comma-separated values or repeated query parameters, max 50 unique UUIDs)',
    type: String,
    isArray: true,
    format: 'uuid',
    maxItems: MAX_SERVICE_CATEGORY_IDS,
    example: [
      '123e4567-e89b-42d3-a456-426614174000',
      '223e4567-e89b-42d3-a456-426614174001',
    ],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray({ message: 'Category ID must be a valid UUID v4' })
  @ArrayNotEmpty({ message: 'categoryId must not be empty when provided' })
  @ArrayMaxSize(MAX_SERVICE_CATEGORY_IDS, {
    message: `categoryId must contain at most ${MAX_SERVICE_CATEGORY_IDS} UUIDs`,
  })
  @IsUUID('4', { each: true, message: 'Category ID must be a valid UUID v4' })
  categoryId?: string[];
}
