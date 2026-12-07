import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsOptional, IsUUID } from 'class-validator';
import { parseMultiSelectQuery } from '@app/common';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export class QueryServiceDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Filter services by one or more category UUIDs (supports comma-separated values or repeated query parameters)',
    type: String,
    isArray: true,
    format: 'uuid',
    example: [
      '123e4567-e89b-42d3-a456-426614174000',
      '223e4567-e89b-42d3-a456-426614174001',
    ],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray({ message: 'Category ID must be a valid UUID v4' })
  @ArrayNotEmpty({ message: 'categoryId must not be empty when provided' })
  @IsUUID('4', { each: true, message: 'Category ID must be a valid UUID v4' })
  categoryId?: string[];
}
