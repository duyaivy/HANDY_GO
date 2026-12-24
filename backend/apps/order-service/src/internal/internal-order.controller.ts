import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { buildSuccessResponse } from '@app/common';
import { InternalSecretGuard } from './guards/internal-secret.guard.js';
import { InternalOrderService } from './internal-order.service.js';
import { BiddingEligibilityResponseDto } from './dto/bidding-eligibility-response.dto.js';
import {
  InternalOrderExtraCostResponseDto,
  PaymentEligibilityResponseDto,
  ReleaseExtraCostPaymentDto,
  ReserveExtraCostPaymentDto,
  ReserveExtraCostPaymentResponseDto,
  SettlementClaimDto,
  SettlementClaimResponseDto,
  SettlementReleaseDto,
  SettlementReleaseResponseDto,
} from './dto/payment-eligibility-response.dto.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';

@ApiTags('Internal Orders & Requests')
@ApiHeader({
  name: ORDER_CONSTANTS.HEADER_INTERNAL_SECRET,
  description: 'Shared internal secret for microservice communication',
})
@UseGuards(InternalSecretGuard)
@Controller('internal')
export class InternalOrderController {
  constructor(private readonly internalOrderService: InternalOrderService) {}

  @Get('service-requests/:id/chat-state')
  async getChatState(@Param('id', ParseUUIDPipe) id: string) {
    return buildSuccessResponse(
      await this.internalOrderService.getChatState(id),
      'Chat state',
    );
  }

  @Get('service-requests/:id/bidding-eligibility')
  @ApiOperation({
    summary: 'Internal check for bidding eligibility (Bidding Service)',
    description:
      'Checks if a Service Request is open for bidding and within the 24h bidding deadline.',
  })
  @ApiParam({ name: 'id', description: 'Service Request UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Bidding eligibility retrieved successfully',
    type: BiddingEligibilityResponseDto,
  })
  async getBiddingEligibility(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('workerId') workerId?: string,
  ) {
    const data = await this.internalOrderService.getBiddingEligibility(
      id,
      workerId,
    );
    return buildSuccessResponse(
      data,
      'Bidding eligibility retrieved successfully',
    );
  }

  @Get('orders/:orderId/inspection-resolution')
  async getInspectionResolution(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return buildSuccessResponse(await this.internalOrderService.getInspectionResolution(orderId), 'Inspection resolution');
  }

  @Get('orders/:orderId/payment-eligibility')
  @ApiOperation({
    summary:
      'Internal check for payment settlement eligibility (Payment Service)',
    description:
      'Verifies Order paymentFlow, upfront/legacy payment eligibility, and settlement eligibility.',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Payment eligibility retrieved successfully',
    type: PaymentEligibilityResponseDto,
  })
  async getPaymentEligibility(
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    const data = await this.internalOrderService.getPaymentEligibility(orderId);
    return buildSuccessResponse(
      data,
      'Payment eligibility retrieved successfully',
    );
  }

  @Post('orders/:orderId/settlement-claim')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Atomically claim settlement payout authorization (Payment Service)',
    description:
      'Linearizes settlement disbursement against customer dispute() under the Order row lock.',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Settlement claim processed',
    type: SettlementClaimResponseDto,
  })
  async claimSettlement(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: SettlementClaimDto,
  ) {
    const data = await this.internalOrderService.claimSettlement(orderId, dto);
    return buildSuccessResponse(data, 'Settlement claim processed');
  }

  @Post('orders/:orderId/settlement-release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Release or finalize a settlement claim (Payment Service)',
    description:
      'Marks settlement settled after Wallet commit or releases the claim when Wallet confirmed non-commit.',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Settlement claim updated',
    type: SettlementReleaseResponseDto,
  })
  async releaseSettlementClaim(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: SettlementReleaseDto,
  ) {
    const data = await this.internalOrderService.releaseSettlementClaim(
      orderId,
      dto,
    );
    return buildSuccessResponse(data, 'Settlement claim updated');
  }

  @Get('orders/:orderId/extra-costs/:extraCostId')
  @ApiOperation({
    summary: 'Internal check for order extra cost state (Payment Service)',
    description:
      'Verifies an order extra cost approval status and exact VND amount before charging Points.',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiParam({ name: 'extraCostId', description: 'Extra Cost UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Order extra cost retrieved successfully',
    type: InternalOrderExtraCostResponseDto,
  })
  async getExtraCost(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('extraCostId', ParseUUIDPipe) extraCostId: string,
  ) {
    const data = await this.internalOrderService.getExtraCost(
      orderId,
      extraCostId,
    );
    return buildSuccessResponse(
      data,
      'Order extra cost retrieved successfully',
    );
  }

  @Post('orders/:orderId/extra-costs/:extraCostId/reserve-payment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Atomically reserve an approved extra cost for Point debit (Payment Service)',
    description:
      'Transitions extra cost paymentState to pending under the Order row lock, blocking cancelExtraCost() and finish()/confirmCompletion() while Wallet debit is in flight.',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiParam({ name: 'extraCostId', description: 'Extra Cost UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Extra cost payment reserved',
    type: ReserveExtraCostPaymentResponseDto,
  })
  async reserveExtraCostPayment(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('extraCostId', ParseUUIDPipe) extraCostId: string,
    @Body() dto: ReserveExtraCostPaymentDto,
  ) {
    const data = await this.internalOrderService.reserveExtraCostPayment(
      orderId,
      extraCostId,
      dto,
    );
    return buildSuccessResponse(data, 'Extra cost payment reserved');
  }

  @Post('orders/:orderId/extra-costs/:extraCostId/release-payment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Release an extra cost payment reservation after confirmed debit failure (Payment Service)',
  })
  @ApiParam({ name: 'orderId', description: 'Order UUID' })
  @ApiParam({ name: 'extraCostId', description: 'Extra Cost UUID' })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Extra cost payment reservation released',
    type: InternalOrderExtraCostResponseDto,
  })
  async releaseExtraCostPayment(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('extraCostId', ParseUUIDPipe) extraCostId: string,
    @Body() dto: ReleaseExtraCostPaymentDto,
  ) {
    const data = await this.internalOrderService.releaseExtraCostPayment(
      orderId,
      extraCostId,
      dto,
    );
    return buildSuccessResponse(data, 'Extra cost payment reservation released');
  }
}
