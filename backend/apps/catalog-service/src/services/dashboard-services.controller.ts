import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { Public } from '@app/auth';
import { buildSuccessResponse } from '@app/common';
import { DashboardServiceSummariesQueryDto } from './dto/dashboard-service-summaries-query.dto.js';
import { ServicePricingResponseDto } from './dto/service-response.dto.js';
import { InternalServiceGuard } from './internal-service.guard.js';
import { ServicesService } from './services.service.js';

@Public()
@UseGuards(InternalServiceGuard)
@Controller('internal/services')
export class DashboardServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get('dashboard-summaries')
  async getDashboardSummaries(
    @Query() query: DashboardServiceSummariesQueryDto,
  ) {
    return buildSuccessResponse(
      await this.services.getDashboardSummaries(query.ids),
      'Dashboard service summaries retrieved',
    );
  }

  @Get(':id/pricing')
  @ApiExtraModels(ServicePricingResponseDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['statusCode', 'message', 'data'],
      properties: {
        statusCode: { type: 'integer', example: 200 },
        message: { type: 'string' },
        data: { $ref: getSchemaPath(ServicePricingResponseDto) },
      },
    },
  })
  async getServicePricing(@Param('id', ParseUUIDPipe) id: string) {
    return buildSuccessResponse(await this.services.getServicePricing(id));
  }
}
