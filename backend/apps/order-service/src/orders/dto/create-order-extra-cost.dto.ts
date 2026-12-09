import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateOrderExtraCostDto {
  @ApiProperty({
    description: 'Extra work or material item name (2..200 characters)',
    example: 'Thay thêm ống đồng điều hòa 2m',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  itemName: string;

  @ApiProperty({
    description: 'Positive whole VND amount (> 0)',
    example: 150000,
  })
  @Type(() => Number)
  @IsInt({ message: 'amount must be an exact whole number of VND' })
  @Min(1, { message: 'amount must be greater than 0 VND' })
  @Max(999_999_999_999)
  amount: number;

  @ApiProperty({
    description: 'Detailed reason why the extra cost arose during execution (3..2000 characters)',
    example: 'Ống đồng cũ bị gập gãy âm tường cần thay mới để đảm bảo kín gas',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(2000)
  reason: string;
}
