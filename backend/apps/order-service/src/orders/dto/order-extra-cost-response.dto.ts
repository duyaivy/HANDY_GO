import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class OrderExtraCostResponseDto {
  @ApiProperty({ description: 'Extra cost UUID' })
  id: string;

  @ApiProperty({ description: 'Parent Order UUID' })
  orderId: string;

  @ApiProperty({ description: 'Extra work/material item name' })
  itemName: string;

  @ApiProperty({ description: 'Exact VND amount as decimal string', example: '150000' })
  amount: string;

  @ApiProperty({ description: 'Reason why extra cost arose' })
  reason: string;

  @ApiProperty({ description: 'Worker user UUID who created this extra cost' })
  createdByUserId: string;

  @ApiProperty({
    description: 'Extra cost approval lifecycle status',
    enum: ['pending_approval', 'approved', 'rejected', 'cancelled'],
  })
  status: string;

  @ApiProperty({
    description: 'Upfront payment state of this extra cost',
    enum: ['unpaid', 'pending', 'paid', 'partially_refunded', 'refunded', 'failed'],
  })
  paymentState: string;

  @ApiPropertyOptional({ description: 'Timestamp customer approved this extra cost', nullable: true })
  approvedAt?: Date | null;

  @ApiPropertyOptional({ description: 'Timestamp customer rejected this extra cost', nullable: true })
  rejectedAt?: Date | null;

  @ApiPropertyOptional({ description: 'Customer note when rejecting', nullable: true })
  rejectionNote?: string | null;

  @ApiPropertyOptional({ description: 'Timestamp extra cost was paid into escrow', nullable: true })
  paidAt?: Date | null;

  @ApiPropertyOptional({ description: 'Timestamp extra cost was cancelled', nullable: true })
  cancelledAt?: Date | null;

  @ApiProperty({ description: 'Creation timestamp' })
  createdAt: Date;

  @ApiProperty({ description: 'Last update timestamp' })
  updatedAt: Date;
}
