import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class DecideInspectionDto {
  @ApiProperty()
  @IsUUID()
  reportId: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]+$/)
  @MaxLength(100)
  requestId: string;

  @ApiProperty({
    enum: ['accept_original', 'accept_extra_cost', 'reject_repair'],
  })
  @IsIn(['accept_original', 'accept_extra_cost', 'reject_repair'])
  decision: 'accept_original' | 'accept_extra_cost' | 'reject_repair';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  inspectionPerformed?: boolean;
}
