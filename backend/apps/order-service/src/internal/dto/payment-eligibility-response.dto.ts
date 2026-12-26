import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export type OrderPaymentFlow = 'legacy_postpaid' | 'upfront_escrow';

export class PaymentEligibilityResponseDto {
  @ApiProperty({ description: 'Order UUID' })
  orderId: string;

  @ApiProperty({ description: 'Human-readable order code', example: 'ORD-20261023-A1B2' })
  orderCode: string;

  @ApiProperty({ description: 'Current order lifecycle status' })
  status: string;

  @ApiProperty({ description: 'Current payment projection state' })
  paymentState: string;

  @ApiProperty({
    description: 'Order payment flow version distinguishing pre-HG-99 postpaid orders from upfront escrow orders',
    enum: ['legacy_postpaid', 'upfront_escrow'],
  })
  paymentFlow: OrderPaymentFlow;

  @ApiPropertyOptional({
    description: 'Current settlement disbursement claim state owned by Order',
    enum: ['none', 'claimed', 'settled'],
  })
  settlementClaimState?: 'none' | 'claimed' | 'settled';

  @ApiProperty({ description: 'Customer user UUID' })
  customerUserId: string;

  @ApiProperty({ description: 'Worker user UUID' })
  workerUserId: string;

  @ApiProperty({ description: 'Catalog service UUID' })
  serviceId: string;

  @ApiProperty({
    description: 'Final agreed price as exact Decimal string (strictly avoids floating-point)',
    example: '350000.00',
  })
  agreedPrice: string;

  @ApiProperty({
    description: 'Total paid upfront extra costs as exact Decimal string',
    example: '0',
  })
  extraCostsTotal: string;

  @ApiProperty({
    description: 'Final cumulative total = agreedPrice + extraCostsTotal as exact Decimal string',
    example: '350000.00',
  })
  finalTotalAmount: string;

  @ApiProperty({
    description: 'Number of approved extra costs still awaiting payment',
  })
  unpaidApprovedExtraCostCount: number;

  @ApiProperty({ description: 'Currency code', example: 'VND' })
  currency: string;

  @ApiProperty({ description: 'Whether the order can be paid right now under its paymentFlow' })
  isEligibleForPayment: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  inspectionFeeSnapshot?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  inspectionPolicyVersion?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  inspectionAcknowledged?: boolean;

  @ApiPropertyOptional({ description: 'Reason if not eligible for payment' })
  paymentReason?: string;

  @ApiProperty({ description: 'Whether the order is eligible for final settlement payout' })
  isEligibleForSettlement: boolean;

  @ApiProperty({ description: 'Whether the order has an open dispute or active dispute resolution' })
  hasOpenDispute: boolean;

  @ApiPropertyOptional({ description: 'Original Order completion time', nullable: true })
  completedAt?: Date | null;

  @ApiPropertyOptional({
    description: 'Timestamp when escrowed funds become eligible for settlement release',
    nullable: true,
  })
  settlementEligibleAt?: Date | null;

  @ApiPropertyOptional({ description: 'Reason if not eligible for settlement' })
  reason?: string;
}

export class InternalOrderExtraCostResponseDto {
  @ApiProperty({ description: 'Order UUID' })
  orderId: string;

  @ApiProperty({ description: 'Current Order lifecycle status' })
  orderStatus: string;

  @ApiProperty({ description: 'Customer user UUID' })
  customerUserId: string;

  @ApiProperty({ description: 'Worker user UUID' })
  workerUserId: string;

  @ApiProperty({ description: 'Extra cost UUID' })
  extraCostId: string;

  @ApiProperty({ description: 'Extra cost item name' })
  itemName: string;

  @ApiProperty({ description: 'Exact VND amount as Decimal string' })
  amount: string;

  @ApiProperty({ description: 'Extra cost approval status' })
  status: string;

  @ApiProperty({ description: 'Extra cost payment state' })
  paymentState: string;

  @ApiPropertyOptional({ description: 'Active Payment attempt ID holding the reservation', nullable: true })
  activePaymentAttemptId?: string | null;

  @ApiPropertyOptional({ description: "Committed inspection decision authorizing this linked pre-repair extra cost" })
  inspectionDecisionId?: string;

  @ApiPropertyOptional({ description: 'Timestamp customer approved this extra cost', nullable: true })
  approvedAt?: Date | null;
}

export class ReserveExtraCostPaymentDto {
  @ApiProperty({ description: 'Payment attempt ID requesting exclusive reservation before Wallet debit' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  attemptId!: string;
}

export class ReleaseExtraCostPaymentDto {
  @ApiProperty({ description: 'Payment attempt ID releasing the reservation' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  attemptId!: string;

  @ApiProperty({ enum: ['failed', 'cancelled'] })
  @IsIn(['failed', 'cancelled'])
  outcome!: 'failed' | 'cancelled';
}

export class ReserveExtraCostPaymentResponseDto extends InternalOrderExtraCostResponseDto {
  @ApiProperty({ enum: ['reserved', 'already_paid'] })
  outcome!: 'reserved' | 'already_paid';
}

export class SettlementClaimDto {
  @ApiProperty({ description: 'Payment UUID requesting settlement disbursement authorization' })
  @IsUUID()
  paymentId!: string;

  @ApiProperty({ description: 'Deterministic idempotency claim ID persisted by Payment before calling Order' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  claimId!: string;
  @ApiPropertyOptional({ enum: ['inspection'] })
  @IsOptional()
  @IsIn(['inspection'])
  purpose?: 'inspection';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  decisionId?: string;

}

export class SettlementClaimResponseDto {
  @ApiProperty({ enum: ['claimed', 'already_settled', 'denied'] })
  outcome!: 'claimed' | 'already_settled' | 'denied';

  @ApiProperty({ description: 'Order UUID' })
  orderId!: string;

  @ApiProperty({ description: 'Current Order lifecycle status' })
  status!: string;

  @ApiProperty({ description: 'Current payment projection state' })
  paymentState!: string;

  @ApiProperty({ enum: ['legacy_postpaid', 'upfront_escrow'] })
  paymentFlow!: OrderPaymentFlow;

  @ApiProperty({ description: 'Whether the order has an open dispute or active dispute resolution' })
  hasOpenDispute!: boolean;

  @ApiPropertyOptional({ description: 'Active or settled claim ID', nullable: true })
  claimId?: string | null;

  @ApiPropertyOptional({ description: 'Machine-readable denial code when outcome is denied' })
  denyCode?: 'DISPUTE_ACTIVE' | 'NOT_ELIGIBLE' | 'CLAIM_CONFLICT' | 'CLAIM_RELEASED';

  @ApiPropertyOptional({ description: 'Timestamp when hold window elapses', nullable: true })
  settlementEligibleAt?: Date | null;

  @ApiPropertyOptional({ description: 'Timestamp when settlement was already finalized', nullable: true })
  settledAt?: Date | null;

  @ApiPropertyOptional({ description: 'Human-readable explanation when denied' })
  reason?: string;
}

export class SettlementReleaseDto {
  @ApiProperty({ description: 'Claim ID previously returned by settlement-claim' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  claimId!: string;

  @ApiProperty({ description: 'Whether Wallet committed settlement disbursement (true) or did not commit (false)' })
  @IsBoolean()
  settled!: boolean;

  @ApiPropertyOptional({ description: 'ISO-8601 timestamp when Wallet committed settlement' })
  @IsOptional()
  @IsISO8601()
  settledAt?: string;
}

export class SettlementReleaseResponseDto {
  @ApiProperty({ enum: ['settled', 'released', 'already_settled', 'claim_mismatch'] })
  outcome!: 'settled' | 'released' | 'already_settled' | 'claim_mismatch';

  @ApiProperty({ description: 'Order UUID' })
  orderId!: string;

  @ApiProperty({ enum: ['none', 'claimed', 'settled'] })
  settlementClaimState!: 'none' | 'claimed' | 'settled';
}
