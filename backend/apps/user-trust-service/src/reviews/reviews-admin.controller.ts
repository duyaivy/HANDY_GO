import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  StandardPermissions,
  type AuthenticatedUser,
} from '@app/auth';
import { ReviewsAdminService } from './reviews-admin.service.js';
import { AnalyzeReviewDto } from './dto/analyze-review.dto.js';
import { ListAdminReviewsDto } from './dto/list-admin-reviews.dto.js';
import { ModerateReviewDto } from './dto/moderate-review.dto.js';

@ApiTags('Admin Review Management')
@Controller('admin/reviews')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(StandardPermissions.USER_MANAGE)
export class ReviewsAdminController {
  constructor(private readonly reviewsAdminService: ReviewsAdminService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin lấy danh sách đánh giá để kiểm duyệt',
    description:
      'Hỗ trợ chọn nhiều dịch vụ, cảm xúc, trạng thái và mức sao (các giá trị cùng bộ lọc xử lý theo OR; các bộ lọc khác nhau xử lý theo AND), kết hợp với người đánh giá, thợ, có media, đã chỉnh sửa và tìm kiếm.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lấy danh sách đánh giá thành công',
  })
  @ApiResponse({ status: 401, description: 'Chưa xác thực' })
  @ApiResponse({
    status: 403,
    description: 'Không đủ quyền Admin (yêu cầu user:manage)',
  })
  async listReviews(@Query() query: ListAdminReviewsDto) {
    return this.reviewsAdminService.listReviews(query);
  }

  @Get('stats')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin xem thống kê tổng quan đánh giá',
    description:
      'Trả về số lượng đánh giá theo trạng thái kiểm duyệt, nhóm cảm xúc (tiêu cực/trung tính/tích cực) và phân bố số sao.',
  })
  @ApiResponse({ status: 200, description: 'Lấy thống kê đánh giá thành công' })
  @ApiResponse({ status: 401, description: 'Chưa xác thực' })
  @ApiResponse({
    status: 403,
    description: 'Không đủ quyền Admin (yêu cầu user:manage)',
  })
  async getReviewStats() {
    return this.reviewsAdminService.getReviewStats();
  }

  @Post('analyze')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Phân tích cảm xúc câu chữ đánh giá bằng bộ từ điển rule-based',
    description:
      'Kiểm tra câu từ tích cực/tiêu cực, xử lý phủ định tiếng Việt, teencode và phát hiện mâu thuẫn số sao - nội dung hoặc dấu hiệu seeding/spam.',
  })
  @ApiResponse({ status: 200, description: 'Phân tích đánh giá thành công' })
  @ApiResponse({ status: 400, description: 'Dữ liệu đầu vào không hợp lệ' })
  async analyzeReviewText(@Body() dto: AnalyzeReviewDto) {
    return this.reviewsAdminService.analyzeReviewText(dto);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin xem chi tiết một đánh giá',
    description:
      'Xem đầy đủ thông tin đánh giá (kể cả đã ẩn/cắm cờ/gỡ bỏ), media đính kèm, hồ sơ thợ và lịch sử kiểm duyệt.',
  })
  @ApiParam({ name: 'id', description: 'ID đánh giá (UUID v4)' })
  @ApiResponse({ status: 200, description: 'Lấy chi tiết đánh giá thành công' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy đánh giá' })
  async getReviewDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.reviewsAdminService.getReviewDetail(id);
  }

  @Patch(':id/moderate')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Khóa chống xử lý trùng khi retry trong 24 giờ sau timeout/lỗi mạng (tối đa 128 ký tự); dữ liệu hết hạn được dọn mỗi 15 phút',
  })
  @ApiOperation({
    summary: 'Admin kiểm duyệt đánh giá (ẩn, cắm cờ, gỡ bỏ hoặc khôi phục)',
    description:
      'Dùng để xử lý đánh giá tiêu cực sai sự thật, đánh giá tích cực sai sự thật (seeding/buff sao) hoặc khôi phục đánh giá hợp lệ. Tự động tính lại điểm trung bình của thợ. Hỗ trợ Idempotency-Key để retry an toàn trong 24 giờ; dữ liệu hết hạn được dọn mỗi 15 phút.',
  })
  @ApiParam({ name: 'id', description: 'ID đánh giá (UUID v4)' })
  @ApiResponse({ status: 200, description: 'Kiểm duyệt đánh giá thành công' })
  @ApiResponse({
    status: 400,
    description:
      'Thiếu ghi chú kiểm duyệt, dữ liệu không hợp lệ hoặc Idempotency-Key không hợp lệ',
  })
  @ApiResponse({
    status: 409,
    description:
      'Idempotency-Key đã được sử dụng với admin hoặc nội dung yêu cầu khác',
  })
  @ApiResponse({ status: 404, description: 'Không tìm thấy đánh giá' })
  async moderateReview(
    @CurrentUser() adminUser: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ModerateReviewDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.reviewsAdminService.moderateReview(
      adminUser.userId,
      id,
      dto,
      idempotencyKey,
    );
  }
}
