import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RejectOrderExtraCostDto {
  @ApiPropertyOptional({
    description: 'Optional customer note explaining why the extra cost was rejected',
    example: 'Chưa cần thay hạng mục này ngay',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejectionNote?: string;
}
