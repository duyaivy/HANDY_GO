import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class AcknowledgeInspectionDto {
  @ApiProperty({ type: String, example: '50000' })
  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,9})$/)
  inspectionFeeSnapshot!: string;

  @ApiProperty({ example: 'inspection-v1' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  policyVersion!: string;
}
