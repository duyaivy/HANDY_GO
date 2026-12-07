import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsOptional, IsUUID } from 'class-validator';
import { parseMultiSelectQuery } from '@app/common';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export class QueryCategoryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Filter categories by one or more parent UUIDs (supports comma-separated values or repeated query parameters). Omit to get all.',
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
  @IsArray({ message: 'Parent ID must be a valid UUID v4' })
  @ArrayNotEmpty({ message: 'parentId must not be empty when provided' })
  @IsUUID('4', { each: true, message: 'Parent ID must be a valid UUID v4' })
  parentId?: string[];
}
