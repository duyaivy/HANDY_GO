import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { parseMultiSelectQuery } from '@app/common';

export const RECONCILIATION_STATUS_VALUES = [
  'pending_reconciliation',
  'quarantined',
  'replayed',
  'reconciled_late',
] as const;

export type ReconciliationStatus =
  (typeof RECONCILIATION_STATUS_VALUES)[number];

export class AdminQueryReconciliationsDto {
  @ApiPropertyOptional({
    description:
      'Filter by reconciliation status (supports single value, comma-separated values, or repeated query parameters)',
    enum: RECONCILIATION_STATUS_VALUES,
    isArray: true,
    example: ['pending_reconciliation', 'quarantined'],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray()
  @ArrayNotEmpty({ message: 'status must not be empty when provided' })
  @IsIn(RECONCILIATION_STATUS_VALUES, { each: true })
  status?: ReconciliationStatus[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
