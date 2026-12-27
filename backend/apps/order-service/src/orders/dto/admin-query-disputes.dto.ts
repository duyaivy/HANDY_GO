import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { parseMultiSelectQuery } from '@app/common';

export enum DisputePreviousStatus {
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
  IN_PROGRESS = 'in_progress',
  AWAITING_CUSTOMER_CONFIRMATION = 'awaiting_customer_confirmation',
  COMPLETED = 'completed',
}

export enum DisputeSortBy {
  DISPUTED_AT = 'disputedAt',
  COMPLETED_AT = 'completedAt',
  CREATED_AT = 'createdAt',
  AGREED_PRICE = 'agreedPrice',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class AdminQueryDisputesDto {
  @ApiPropertyOptional({
    description: 'Page number, starting at 1',
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({
    description: 'Items per page',
    default: 10,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 10;

  @ApiPropertyOptional({ description: 'Order code or dispute reason keyword' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description:
      'Order status immediately before the dispute (supports single value, comma-separated values, or repeated query parameters)',
    enum: DisputePreviousStatus,
    isArray: true,
    example: [
      DisputePreviousStatus.IN_PROGRESS,
      DisputePreviousStatus.COMPLETED,
    ],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray()
  @ArrayNotEmpty({ message: 'previousStatus must not be empty when provided' })
  @IsEnum(DisputePreviousStatus, { each: true })
  previousStatus?: DisputePreviousStatus[];

  @ApiPropertyOptional({
    description: 'Disputed on or after this ISO date/time',
  })
  @IsOptional()
  @IsDateString()
  disputedFrom?: string;

  @ApiPropertyOptional({
    description: 'Disputed on or before this ISO date/time',
  })
  @IsOptional()
  @IsDateString()
  disputedTo?: string;

  @ApiPropertyOptional({
    description: 'Sort field',
    enum: DisputeSortBy,
    default: DisputeSortBy.DISPUTED_AT,
  })
  @IsOptional()
  @IsEnum(DisputeSortBy)
  sortBy: DisputeSortBy = DisputeSortBy.DISPUTED_AT;

  @ApiPropertyOptional({
    description: 'Sort direction',
    enum: SortOrder,
    default: SortOrder.DESC,
  })
  @IsOptional()
  @IsEnum(SortOrder)
  sortOrder: SortOrder = SortOrder.DESC;
}
