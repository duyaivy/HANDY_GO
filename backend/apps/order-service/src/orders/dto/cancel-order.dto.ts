import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose, Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class CancelOrderDto {
  @ApiProperty({
    description: 'Detailed reason for cancelling the order',
    example: 'Khách hàng có việc bận đột xuất phải đổi ngày',
  })
  @Expose()
  @Transform(({ value, obj }) => value ?? obj.cancelReason)
  @IsNotEmpty({ message: 'Cancellation reason is strictly required' })
  @IsString()
  @MinLength(5, {
    message: 'Cancellation reason must be at least 5 characters long',
  })
  reason: string;

  @ApiPropertyOptional({ description: 'Backward-compatible alias for old Mobile clients' })
  @IsOptional()
  @IsString()
  @MinLength(5)
  cancelReason?: string;

  @ApiPropertyOptional({ description: 'Current report ID explicitly acknowledged for a fee-bearing cancellation' })
  @IsOptional()
  @IsUUID()
  inspectionReportId?: string;
}
