import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ADMIN_REVIEW_STATUS_LIST,
  AdminReviewStatus,
  MODERATION_REASON_TYPE_LIST,
  ModerationReasonType,
} from '../reviews.constants.js';

export const MODERATION_NOTE_MAX_LENGTH = 1000;

@ValidatorConstraint({ name: 'moderateReviewNote', async: false })
export class ModerateReviewNoteConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown, args: ValidationArguments): boolean {
    const obj = args.object as ModerateReviewDto;
    const isPublished = obj.status === AdminReviewStatus.PUBLISHED;

    if (value === undefined || value === null) {
      return isPublished;
    }

    if (typeof value !== 'string') {
      return false;
    }

    if (value.length > MODERATION_NOTE_MAX_LENGTH) {
      return false;
    }

    if (!isPublished && value.trim().length === 0) {
      return false;
    }

    return true;
  }

  defaultMessage(args: ValidationArguments): string {
    const obj = args.object as ModerateReviewDto;
    const value = args.value;

    if (value !== undefined && value !== null) {
      if (typeof value !== 'string') {
        return 'moderationNote phải là chuỗi ký tự';
      }
      if (value.length > MODERATION_NOTE_MAX_LENGTH) {
        return `moderationNote tối đa ${MODERATION_NOTE_MAX_LENGTH} ký tự`;
      }
    }

    if (obj.status !== AdminReviewStatus.PUBLISHED) {
      return 'Vui lòng cung cấp moderationNote hợp lệ khi ẩn, cắm cờ hoặc gỡ bỏ đánh giá';
    }

    return 'moderationNote không hợp lệ';
  }
}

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
      'Ghi chú lý do kiểm duyệt của Admin (bắt buộc khi chuyển sang hidden, flagged hoặc removed; tối đa 1000 ký tự)',
    example:
      'Đánh giá 5 sao sai sự thật (có dấu hiệu seeding/buff sao từ tài khoản liên quan).',
    maxLength: MODERATION_NOTE_MAX_LENGTH,
  })
  @Validate(ModerateReviewNoteConstraint)
  moderationNote?: string;
}
