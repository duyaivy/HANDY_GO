import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class DebitPaymentDto {
  @ApiProperty()
  @IsString()
  @MaxLength(160)
  paymentId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  attemptId!: string;

  @ApiProperty()
  @IsString()
  workerUserId!: string;

  @ApiProperty({ description: 'Integer Point amount encoded as a decimal string' })
  @Matches(/^[1-9]\d*$/)
  grossAmount!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(0|[1-9]\d*)$/)
  workerEarning?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(0|[1-9]\d*)$/)
  platformFee?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isExtraCost?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  extraCostId?: string;
}
