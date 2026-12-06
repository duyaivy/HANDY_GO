import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ADMIN_REVIEW_STATUS_LIST,
  AdminReviewStatus,
  MODERATION_REASON_TYPE_LIST,
  ModerationReasonType,
} from '../reviews.constants.js';

export class ModerateReviewDto {
  @ApiProperty({
    description:
      'Trạng thái kiểm duyệt mới: published (công khai/khôi phục), flagged (cắm cờ nghi vấn sai sự thật), hidden (ẩn khỏi hồ sơ thợ), removed (gỡ bỏ)',
    enum: ADMIN_REVIEW_STATUS_LIST,
    example: AdminReviewStatus.HIDDEN,
  })
  @IsNotEmpty({ message: 'status không được để trống' })
  @IsIn(ADMIN_REVIEW_STATUS_LIST, {
    message: `status phải là một trong: ${ADMIN_REVIEW_STATUS_LIST.join(', ')}`,
  })
  status!: AdminReviewStatus;

  @ApiPropertyOptional({
    description:
      'Phân loại lý do kiểm duyệt (hỗ trợ phân biệt đánh giá tích cực sai sự thật / tiêu cực sai sự thật / spam)',
    enum: MODERATION_REASON_TYPE_LIST,
    example: ModerationReasonType.FALSE_POSITIVE,
  })
  @IsOptional()
  @IsIn(MODERATION_REASON_TYPE_LIST, {
    message: `reasonType phải là một trong: ${MODERATION_REASON_TYPE_LIST.join(', ')}`,
  })
  reasonType?: ModerationReasonType;

  @ApiPropertyOptional({
    description:
      'Ghi chú lý do kiểm duyệt của Admin (bắt buộc khi chuyển sang hidden, flagged hoặc removed)',
    example:
      'Đánh giá 5 sao sai sự thật (có dấu hiệu seeding/buff sao từ tài khoản liên quan).',
    maxLength: 1000,
  })
  @ValidateIf((o) => o.status !== AdminReviewStatus.PUBLISHED)
  @IsNotEmpty({
    message:
      'Vui lòng cung cấp moderationNote khi ẩn, cắm cờ hoặc gỡ bỏ đánh giá',
  })
  @IsString({ message: 'moderationNote phải là chuỗi ký tự' })
  @MaxLength(1000, { message: 'moderationNote tối đa 1000 ký tự' })
  moderationNote?: string;
}

