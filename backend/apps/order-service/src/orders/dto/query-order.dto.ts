import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { OrderStatus } from '@prisma/order-client';
import { parseMultiSelectQuery } from '@app/common';

export const PAYMENT_STATE_VALUES = [
  'unpaid',
  'pending',
  'paid',
  'partially_refunded',
  'refunded',
  'failed',
] as const;

export type PaymentStateFilterValue = (typeof PAYMENT_STATE_VALUES)[number];

export const ORDER_PARTICIPANT_ROLE_VALUES = ['customer', 'worker'] as const;
export type OrderParticipantRole = (typeof ORDER_PARTICIPANT_ROLE_VALUES)[number];

export class QueryOrderDto {
  @ApiPropertyOptional({
    description: 'Page number (1-based)',
    default: 1,
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Number of items per page',
    default: 10,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;

  @ApiPropertyOptional({
    description:
      'Filter by Order Status (supports single value, comma-separated values, or repeated query parameters)',
    enum: OrderStatus,
    isArray: true,
    example: ['created', 'confirmed', 'in_progress'],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray({ message: 'status must be a valid list of order statuses' })
  @ArrayNotEmpty({ message: 'status must not be empty when provided' })
  @IsEnum(OrderStatus, {
    each: true,
    message: `status must contain only valid values (${Object.values(OrderStatus).join(', ')})`,
  })
  status?: OrderStatus[];

  @ApiPropertyOptional({
    description:
      'Filter by Payment State (supports single value, comma-separated values, or repeated query parameters)',
    enum: PAYMENT_STATE_VALUES,
    isArray: true,
    example: ['unpaid', 'pending'],
  })
  @IsOptional()
  @Transform(({ value }) => parseMultiSelectQuery(value))
  @IsArray({ message: 'paymentState must be a valid list of payment states' })
  @ArrayNotEmpty({ message: 'paymentState must not be empty when provided' })
  @IsIn(PAYMENT_STATE_VALUES, {
    each: true,
    message:
      'paymentState must contain only valid values (unpaid, pending, paid, partially_refunded, refunded, failed)',
  })
  paymentState?: PaymentStateFilterValue[];

  @ApiPropertyOptional({
    description: 'Filter orders by participant role: customer or worker',
    enum: ORDER_PARTICIPANT_ROLE_VALUES,
  })
  @IsOptional()
  @IsEnum(ORDER_PARTICIPANT_ROLE_VALUES)
  role?: OrderParticipantRole;

  @ApiPropertyOptional({
    description: 'Search orders by code, address, or agreed scope',
  })
  @IsOptional()
  @IsString()
  search?: string;
}
