import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_RATING_STAR, MIN_RATING_STAR } from '../reviews.constants.js';

export class AnalyzeReviewDto {
  @ApiProperty({
    description: 'Số sao đánh giá (1-5)',
    minimum: MIN_RATING_STAR,
    maximum: MAX_RATING_STAR,
    example: 5,
  })
  @IsNotEmpty({ message: 'rating không được để trống' })
  @Type(() => Number)
  @IsInt({ message: 'rating phải là số nguyên' })
  @Min(MIN_RATING_STAR, { message: `rating tối thiểu là ${MIN_RATING_STAR}` })
  @Max(MAX_RATING_STAR, { message: `rating tối đa là ${MAX_RATING_STAR}` })
  rating!: number;

  @ApiPropertyOptional({
    description: 'Nội dung bình luận cần phân tích cảm xúc và dấu hiệu bất thường',
    example: 'Thợ đến trễ giờ, làm rất ẩu và còn đòi thêm tiền.',
  })
  @IsOptional()
  @IsString({ message: 'comment phải là chuỗi ký tự' })
  comment?: string;
}

