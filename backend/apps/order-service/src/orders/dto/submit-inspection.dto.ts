import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  IsInt,
  Min,
  Max,
  ValidateIf,
  ValidateNested,
  IsDefined,
} from 'class-validator';

export class InspectionPhotoDto {
  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/)
  @MaxLength(512)
  publicId: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  uploadReceipt: string;
}

// The existing Extra Cost storage is NUMERIC(12,2). Keep this boundary strict
// and do not coerce arbitrary JSON values (including booleans) into amounts.
export class InspectionExtraCostDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  itemName: string;

  @ApiProperty({ minimum: 1, maximum: 9_999_999_999 })
  @IsInt()
  @Min(1)
  @Max(9_999_999_999)
  amount: number;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  reason: string;
}

export class SubmitInspectionDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  clientReportId: string;

  @ApiProperty()
  @Equals(true)
  arrivalConfirmed: boolean;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  actualCondition: string;

  @ApiProperty({ type: [InspectionPhotoDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => InspectionPhotoDto)
  photos: InspectionPhotoDto[];

  @ApiProperty({ enum: ['retain_price', 'additional_cost'] })
  @IsIn(['retain_price', 'additional_cost'])
  recommendation: 'retain_price' | 'additional_cost';

  @ApiPropertyOptional({ type: InspectionExtraCostDto })
  @ValidateIf(
    (dto) =>
      dto.recommendation === 'additional_cost' || dto.extraCost !== undefined,
  )
  @IsDefined()
  @ValidateNested()
  @Type(() => InspectionExtraCostDto)
  extraCost?: InspectionExtraCostDto;
}
