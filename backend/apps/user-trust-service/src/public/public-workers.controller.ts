import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { Public } from '@app/auth';
import { ApiErrorResponseDto } from '@app/common';
import {
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PublicWorkersService } from './public-workers.service.js';
import { ListPublicServiceWorkersDto } from './dto/list-public-service-workers.dto.js';
import { ListPublicWorkerReviewsDto } from './dto/list-public-worker-reviews.dto.js';
import { ListPublicServiceReviewsDto } from './dto/list-public-service-reviews.dto.js';
import { PublicServiceWorkerCountsDto } from './dto/public-service-worker-counts.dto.js';
import { PublicServiceReviewsResponseDto } from './dto/public-service-review-response.dto.js';

@ApiTags('Public Workers (Guest)')
@Public()
@Controller('public')
export class PublicWorkersController {
  constructor(private readonly publicWorkersService: PublicWorkersService) {}

  @Get('services/worker-counts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Thống kê số lượng thợ đủ điều kiện theo nhiều dịch vụ (batch)',
    description:
      'Cho phép khách vãng lai lấy số lượng thợ đã xác minh, đang hoạt động và có đăng ký dịch vụ hợp lệ cho nhiều serviceId trong một request.',
  })
  @ApiResponse({ status: 200, description: 'Lấy thống kê thành công' })
  @ApiResponse({ status: 400, description: 'Tham số serviceIds không hợp lệ' })
  async getServiceWorkerCounts(@Query() query: PublicServiceWorkerCountsDto) {
    return this.publicWorkersService.getPublicServiceWorkerCounts(query.serviceIds);
  }

  @Get('services/:serviceId/workers')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Danh sách thợ công khai theo dịch vụ',
    description:
      'Trả về danh sách và tổng số thợ đủ điều kiện cung cấp dịch vụ; hỗ trợ lọc khu vực, điểm đánh giá tối thiểu, sắp xếp và phân trang.',
  })
  @ApiParam({ name: 'serviceId', description: 'UUID của dịch vụ' })
  @ApiResponse({ status: 200, description: 'Lấy danh sách thợ thành công' })
  @ApiResponse({ status: 400, description: 'serviceId hoặc bộ lọc không hợp lệ' })
  async listWorkersByService(
    @Param('serviceId', new ParseUUIDPipe()) serviceId: string,
    @Query() query: ListPublicServiceWorkersDto,
  ) {
    return this.publicWorkersService.listPublicWorkersByService(serviceId, query);
  }

  @Get('services/:serviceId/reviews')
  @ApiOperation({
    summary: 'Danh sách đánh giá công khai theo dịch vụ',
    description:
      'Tổng hợp đánh giá đã xuất bản của thợ đủ điều kiện từng thực hiện dịch vụ. Bộ lọc chỉ áp dụng cho danh sách và tổng số kết quả phân trang.',
  })
  @ApiParam({
    name: 'serviceId',
    description: 'UUID của dịch vụ',
    format: 'uuid',
  })
  @ApiResponse({
    status: 200,
    description: 'Lấy danh sách đánh giá thành công',
    type: PublicServiceReviewsResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'serviceId hoặc bộ lọc không hợp lệ',
    type: ApiErrorResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Không tìm thấy dịch vụ công khai',
    type: ApiErrorResponseDto,
  })
  @ApiResponse({
    status: 429,
    description: 'Vượt quá giới hạn yêu cầu công khai',
    type: ApiErrorResponseDto,
  })
  @ApiResponse({
    status: 500,
    description: 'Lỗi hệ thống',
    type: ApiErrorResponseDto,
  })
  async listReviewsByService(
    @Param('serviceId', new ParseUUIDPipe()) serviceId: string,
    @Query() query: ListPublicServiceReviewsDto,
  ): Promise<PublicServiceReviewsResponseDto> {
    return this.publicWorkersService.listPublicReviewsByService(
      serviceId,
      query,
    );
  }

  @Get('workers/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Hồ sơ công khai của thợ dành cho khách vãng lai',
    description:
      'Trả về hồ sơ đã che thông tin cá nhân, chuyên môn, dịch vụ cung cấp, kinh nghiệm, số đơn hoàn thành và thống kê đánh giá công khai.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID của hồ sơ thợ (workerProfileId) hoặc người dùng (userId)',
  })
  @ApiResponse({ status: 200, description: 'Lấy hồ sơ thợ thành công' })
  @ApiResponse({ status: 400, description: 'ID không hợp lệ' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy thợ đủ điều kiện công khai' })
  async getPublicWorkerProfile(
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.publicWorkersService.getGuestPublicWorkerProfile(id);
  }

  @Get('workers/:id/reviews')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Danh sách đánh giá công khai của thợ',
    description:
      'Trả về danh sách đánh giá đã xuất bản, tên dịch vụ được đánh giá, lọc theo số sao và serviceId, sắp xếp và phân trang.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID của hồ sơ thợ (workerProfileId) hoặc người dùng (userId)',
  })
  @ApiResponse({ status: 200, description: 'Lấy danh sách đánh giá thành công' })
  @ApiResponse({ status: 400, description: 'ID hoặc bộ lọc không hợp lệ' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy thợ đủ điều kiện công khai' })
  async getPublicWorkerReviews(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: ListPublicWorkerReviewsDto,
  ) {
    return this.publicWorkersService.getGuestPublicWorkerReviews(id, query);
  }
}
