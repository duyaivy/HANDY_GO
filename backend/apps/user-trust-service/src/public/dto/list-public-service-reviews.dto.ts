import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { ListPublicWorkerReviewsDto } from './list-public-worker-reviews.dto.js';

export class ListPublicServiceReviewsDto extends OmitType(
  ListPublicWorkerReviewsDto,
  ['serviceId'] as const,
) {
  @ApiPropertyOptional({
    description: 'Lọc đánh giá có (true) hoặc không có (false) tệp đính kèm công khai',
    type: Boolean,
  })
  declare hasMedia?: boolean;

  @ApiPropertyOptional({
    description:
      'Lọc đánh giá có (true) hoặc không có (false) nhận xét công khai',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    return value;
  })
  @IsBoolean({ message: 'hasComment phải là boolean (true/false)' })
  hasComment?: boolean;
}
