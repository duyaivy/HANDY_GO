import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CancelSettlementOperationDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  paymentId!: string;

  @ApiProperty({
    description:
      'Target settlement operationId (settlement:<paymentId> or settlement:<paymentId>:<attemptNo>)',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  operationId!: string;

  @ApiProperty({ description: 'Integer Point amount encoded as a decimal string' })
  @Matches(/^[1-9]\d*$/)
  grossAmount!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9_]{3,64}$/)
  failureCode?: string;
}
