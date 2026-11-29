import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException, ERROR_CODES } from '@app/common';
import { ConfigService } from '@app/config';
import { isUUID } from 'class-validator';
import { parseOrderAmount } from '../money/payment-money.js';

const PAYABLE_ORDER_STATUSES = ['created', 'confirmed'];
const PAYABLE_PAYMENT_STATES = ['unpaid', 'pending', 'failed'];
const SETTLEABLE_PAYMENT_STATES = ['paid', 'partially_refunded'];
const MAX_BIGINT = 9223372036854775807n;

function parseNonNegativeWholeVnd(value: string): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.0+)?$/.test(value)) {
    throw new RangeError('VND amount must be a non-negative whole number');
  }
  const parsed = BigInt(value.split('.')[0]);
  if (parsed < 0n || parsed > MAX_BIGINT) {
    throw new RangeError('VND amount is out of PostgreSQL BIGINT range');
  }
  return parsed;
}

function parseOptionalIsoDate(value: unknown): { valid: boolean; date: Date | null } {
  if (value === undefined || value === null) {
    return { valid: true, date: null };
  }
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    return { valid: false, date: null };
  }
  return { valid: true, date: new Date(value) };
}

export interface OrderPaymentEligibility {
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  status: string;
  paymentState: string;
  amount: bigint;
  currency: 'VND';
  isEligibleForPayment: boolean;
  paymentReason?: string;
  isEligibleForSettlement: boolean;
  hasOpenDispute: boolean;
  settlementEligibleAt: Date | null;
  completedAt?: Date | null;
  extraCostsTotal?: bigint;
  finalTotalAmount?: bigint;
  unpaidApprovedExtraCostCount?: number;
}

@Injectable()
export class OrderEligibilityClient {
  private readonly logger = new Logger(OrderEligibilityClient.name);

  constructor(private readonly config: ConfigService) {}

  async getEligibility(orderId: string): Promise<OrderPaymentEligibility> {
    if (!isUUID(orderId)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_ERROR, 'Invalid order ID');
    }

    const secret = this.config.internalServiceSecret;
    if (!secret) throw this.unavailable('Order service authentication is not configured');

    let url: URL;
    try {
      const base = this.config.getUrl('ORDER_SERVICE_URL').replace(/\/+$/, '');
      const prefix = this.config.apiPrefix.replace(/^\/+|\/+$/g, '');
      const baseWithPrefix = base.endsWith(`/${prefix}`) ? base : `${base}/${prefix}`;
      url = new URL(`${baseWithPrefix}/internal/orders/${orderId}/payment-eligibility`);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported protocol');
    } catch {
      this.logger.error('Order service URL configuration is invalid');
      throw this.unavailable('Order service URL is not configured correctly');
    }

    const timeoutMs = this.config.upstreamTimeoutMs;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw this.unavailable('Order service timeout is not configured correctly');
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { 'x-internal-secret': secret },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      this.logger.error(`Order service request failed: ${error instanceof Error ? error.name : 'unknown error'}`);
      throw this.unavailable('Order service is unreachable');
    }

    if (response.status === 404) {
      throw new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, 'Order not found');
    }
    if (!response.ok) {
      this.logger.error(`Order service returned HTTP ${response.status}`);
      throw this.unavailable('Order service could not verify payment eligibility');
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw this.unavailable('Order service returned an invalid response');
    }
    if (!body || typeof body !== 'object' || !('data' in body)) {
      throw this.unavailable('Order service returned an invalid response');
    }
    const data: unknown = body.data;
    if (!data || typeof data !== 'object') throw this.unavailable('Order service returned an invalid response');
    const fields = data as Record<string, unknown>;

    const parsedCompletedAt = parseOptionalIsoDate(fields.completedAt);
    const parsedSettlementEligibleAt = parseOptionalIsoDate(fields.settlementEligibleAt);

    if (
      fields.orderId !== orderId ||
      typeof fields.customerUserId !== 'string' || !isUUID(fields.customerUserId) ||
      typeof fields.workerUserId !== 'string' || !isUUID(fields.workerUserId) ||
      fields.customerUserId === fields.workerUserId ||
      typeof fields.status !== 'string' || fields.status.length === 0 ||
      typeof fields.paymentState !== 'string' || fields.paymentState.length === 0 ||
      fields.currency !== 'VND' ||
      typeof fields.isEligibleForPayment !== 'boolean' ||
      typeof fields.isEligibleForSettlement !== 'boolean' ||
      typeof fields.hasOpenDispute !== 'boolean' ||
      !parsedCompletedAt.valid ||
      !parsedSettlementEligibleAt.valid ||
      (fields.isEligibleForPayment &&
        (!PAYABLE_ORDER_STATUSES.includes(fields.status) || !PAYABLE_PAYMENT_STATES.includes(fields.paymentState))) ||
      (fields.isEligibleForSettlement &&
        (fields.status !== 'completed' ||
          !SETTLEABLE_PAYMENT_STATES.includes(fields.paymentState) ||
          fields.hasOpenDispute)) ||
      typeof fields.agreedPrice !== 'string'
    ) {
      throw this.unavailable('Order service returned an invalid eligibility contract');
    }

    let amount: bigint;
    try {
      amount = parseOrderAmount(fields.agreedPrice);
    } catch {
      throw this.unavailable('Order service returned an invalid VND amount');
    }

    let extraCostsTotal: bigint | undefined;
    if (fields.extraCostsTotal !== undefined && fields.extraCostsTotal !== null) {
      if (typeof fields.extraCostsTotal !== 'string') {
        throw this.unavailable('Order service returned an invalid extraCostsTotal');
      }
      try {
        extraCostsTotal = parseNonNegativeWholeVnd(fields.extraCostsTotal);
      } catch {
        throw this.unavailable('Order service returned an invalid extraCostsTotal');
      }
    }

    let finalTotalAmount: bigint | undefined;
    if (fields.finalTotalAmount !== undefined && fields.finalTotalAmount !== null) {
      if (typeof fields.finalTotalAmount !== 'string') {
        throw this.unavailable('Order service returned an invalid finalTotalAmount');
      }
      try {
        finalTotalAmount = parseOrderAmount(fields.finalTotalAmount);
      } catch {
        throw this.unavailable('Order service returned an invalid finalTotalAmount');
      }
    }

    let unpaidApprovedExtraCostCount: number | undefined;
    if (fields.unpaidApprovedExtraCostCount !== undefined && fields.unpaidApprovedExtraCostCount !== null) {
      if (
        typeof fields.unpaidApprovedExtraCostCount !== 'number' ||
        !Number.isSafeInteger(fields.unpaidApprovedExtraCostCount) ||
        fields.unpaidApprovedExtraCostCount < 0
      ) {
        throw this.unavailable('Order service returned an invalid unpaidApprovedExtraCostCount');
      }
      unpaidApprovedExtraCostCount = fields.unpaidApprovedExtraCostCount;
    }

    return {
      orderId,
      customerUserId: fields.customerUserId,
      workerUserId: fields.workerUserId,
      status: fields.status,
      paymentState: fields.paymentState,
      amount,
      currency: 'VND',
      isEligibleForPayment: fields.isEligibleForPayment,
      ...(typeof fields.paymentReason === 'string' ? { paymentReason: fields.paymentReason } : {}),
      isEligibleForSettlement: fields.isEligibleForSettlement,
      hasOpenDispute: fields.hasOpenDispute,
      settlementEligibleAt: parsedSettlementEligibleAt.date,
      completedAt: parsedCompletedAt.date,
      ...(extraCostsTotal !== undefined ? { extraCostsTotal } : {}),
      ...(finalTotalAmount !== undefined ? { finalTotalAmount } : {}),
      ...(unpaidApprovedExtraCostCount !== undefined ? { unpaidApprovedExtraCostCount } : {}),
    };
  }

  private unavailable(message: string): AppException {
    return new AppException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODES.DEPENDENCY_UNAVAILABLE, message);
  }
}
