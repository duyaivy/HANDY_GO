import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

export class DisburseSettlementDto {
  @ApiProperty()
  @IsString()
  @MaxLength(160)
  paymentId!: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    description: 'Optional 1-based settlement disbursement attempt number',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  attemptNo?: number;

  @ApiProperty()
  @IsString()
  workerUserId!: string;

  @ApiProperty({ description: 'Integer Point amount encoded as a decimal string' })
  @Matches(/^[1-9]\d*$/)
  grossAmount!: string;

  @ApiProperty()
  @Matches(/^(0|[1-9]\d*)$/)
  workerEarning!: string;

  @ApiProperty()
  @Matches(/^(0|[1-9]\d*)$/)
  platformFee!: string;
}
