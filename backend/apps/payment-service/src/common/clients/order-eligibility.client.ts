import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException, ERROR_CODES } from '@app/common';
import { ConfigService } from '@app/config';
import { isUUID } from 'class-validator';
import { parseInspectionTerms } from '../domain/inspection-terms.js';
import { parseOrderAmount } from '../money/payment-money.js';

export type OrderPaymentFlow = 'legacy_postpaid' | 'upfront_escrow';

const PAYABLE_ORDER_STATUSES = ['created', 'confirmed'];
const LEGACY_PAYABLE_ORDER_STATUSES = [
  'created',
  'confirmed',
  'in_progress',
  'awaiting_customer_confirmation',
  'completed',
];
const PAYABLE_PAYMENT_STATES = ['unpaid', 'pending', 'failed'];
const SETTLEABLE_PAYMENT_STATES = ['paid', 'partially_refunded'];
const VALID_EXTRA_COST_STATUSES = ['pending_approval', 'approved', 'rejected', 'cancelled'];
const VALID_PAYMENT_FLOWS: readonly OrderPaymentFlow[] = ['legacy_postpaid', 'upfront_escrow'];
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

export interface InspectionResolution {
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  decisionId: string;
  disposition: 'valid_inspection_fee' | 'no_inspection_fee';
  inspectionFeeSnapshot: bigint;
  orderStatus: 'cancelled' | 'disputed';
  appealDeadlineAt: Date | null;
  appealResolvedAt: Date | null;
}

export interface OrderPaymentEligibility {
  orderId: string;
  customerUserId: string;
  workerUserId: string;
  status: string;
  paymentState: string;
  paymentFlow: OrderPaymentFlow;
  settlementClaimState?: 'none' | 'claimed' | 'settled';
  amount: bigint;
  currency: 'VND';
  isEligibleForPayment: boolean;
  inspectionFeeSnapshot?: bigint;
  inspectionPolicyVersion?: string;
  inspectionAcknowledged?: boolean;
  paymentReason?: string;
  isEligibleForSettlement: boolean;
  hasOpenDispute: boolean;
  settlementEligibleAt: Date | null;
  completedAt?: Date | null;
  extraCostsTotal?: bigint;
  finalTotalAmount?: bigint;
  unpaidApprovedExtraCostCount?: number;
}

export interface OrderExtraCostDetails {
  orderId: string;
  orderStatus: string;
  customerUserId: string;
  workerUserId: string;
  extraCostId: string;
  itemName?: string;
  amount: bigint;
  status: string;
  paymentState: string;
  activePaymentAttemptId?: string | null;
  inspectionDecisionId?: string;
  approvedAt: Date | null;
}

export type ReserveExtraCostPaymentResult =
  | { outcome: 'reserved'; extraCost: OrderExtraCostDetails }
  | { outcome: 'already_paid'; extraCost: OrderExtraCostDetails }
  | { outcome: 'rejected'; status: number; code?: string; message: string }
  | { outcome: 'unknown'; message: string };

export type SettlementClaimResult =
  | {
      outcome: 'claimed';
      claimId: string;
      paymentFlow: OrderPaymentFlow;
      settlementEligibleAt: Date | null;
    }
  | {
      outcome: 'already_settled';
      settledAt: Date | null;
    }
  | {
      outcome: 'denied';
      denyCode: 'DISPUTE_ACTIVE' | 'NOT_ELIGIBLE' | 'CLAIM_CONFLICT' | 'CLAIM_RELEASED';
      hasOpenDispute: boolean;
      settlementEligibleAt: Date | null;
      reason?: string;
    }
  | { outcome: 'unknown'; message: string };

export type SettlementReleaseResult =
  | {
      outcome: 'settled' | 'released' | 'already_settled' | 'claim_mismatch';
      settlementClaimState: 'none' | 'claimed' | 'settled';
    }
  | { outcome: 'unknown'; message: string };

@Injectable()
export class OrderEligibilityClient {
  private readonly logger = new Logger(OrderEligibilityClient.name);

  constructor(private readonly config: ConfigService) {}

  async getInspectionResolution(orderId: string): Promise<InspectionResolution> {
    const row = await this.fetchInternalOrderData(`/internal/orders/${encodeURIComponent(orderId)}/inspection-resolution`, 'Order not found', 'Inspection resolution could not be verified');
    const deadline = parseOptionalIsoDate(row.appealDeadlineAt);
    const resolved = parseOptionalIsoDate(row.appealResolvedAt);
    const cancelled = parseOptionalIsoDate(row.cancelledAt);
    if (row.orderId !== orderId || typeof row.customerUserId !== 'string' || !isUUID(row.customerUserId) ||
        typeof row.workerUserId !== 'string' || !isUUID(row.workerUserId) || row.workerUserId === row.customerUserId ||
        typeof row.decisionId !== 'string' || !isUUID(row.decisionId) ||
        (row.disposition !== 'valid_inspection_fee' && row.disposition !== 'no_inspection_fee') ||
        (row.orderStatus !== 'cancelled' && row.orderStatus !== 'disputed') ||
        typeof row.inspectionFeeSnapshot !== 'string' || !deadline.valid || !resolved.valid || !cancelled.date ||
        (row.disposition === 'valid_inspection_fee' && !deadline.date) ||
        (deadline.date && deadline.date.getTime() !== cancelled.date.getTime() + 86_400_000)) {
      throw this.unavailable('Order inspection resolution response is invalid');
    }
    let amount: bigint;
    try { amount = parseNonNegativeWholeVnd(row.inspectionFeeSnapshot); }
    catch { throw this.unavailable('Order inspection fee snapshot is invalid'); }
    return { orderId, customerUserId: row.customerUserId, workerUserId: row.workerUserId, decisionId: row.decisionId,
      disposition: row.disposition, inspectionFeeSnapshot: amount, orderStatus: row.orderStatus,
      appealDeadlineAt: deadline.date, appealResolvedAt: resolved.date };
  }

  private resolveInternalRequest(path: string): { url: URL; secret: string; timeoutMs: number } {
    const secret = this.config.internalServiceSecret;
    if (!secret) throw this.unavailable('Order service authentication is not configured');

    let url: URL;
    try {
      const base = this.config.getUrl('ORDER_SERVICE_URL').replace(/\/+$/, '');
      const prefix = this.config.apiPrefix.replace(/^\/+|\/+$/g, '');
      const baseWithPrefix = base.endsWith(`/${prefix}`) ? base : `${base}/${prefix}`;
      url = new URL(`${baseWithPrefix}${path}`);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported protocol');
    } catch {
      this.logger.error('Order service URL configuration is invalid');
      throw this.unavailable('Order service URL is not configured correctly');
    }

    const timeoutMs = this.config.upstreamTimeoutMs;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw this.unavailable('Order service timeout is not configured correctly');
    }

    return { url, secret, timeoutMs };
  }

  private async fetchInternalOrderData(
    path: string,
    notFoundMessage: string,
    failureContext: string,
  ): Promise<Record<string, unknown>> {
    const { url, secret, timeoutMs } = this.resolveInternalRequest(path);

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
      throw new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, notFoundMessage);
    }
    if (!response.ok) {
      this.logger.error(`Order service returned HTTP ${response.status}`);
      throw this.unavailable(failureContext);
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
    if (!data || typeof data !== 'object') {
      throw this.unavailable('Order service returned an invalid response');
    }
    return data as Record<string, unknown>;
  }

  private async postInternalOrderJson(
    path: string,
    payload: Record<string, unknown>,
  ): Promise<
    | { outcome: 'ok'; status: number; data: Record<string, unknown> }
    | { outcome: 'rejected'; status: number; code?: string; message: string }
    | { outcome: 'unknown'; message: string }
  > {
    let req: { url: URL; secret: string; timeoutMs: number };
    try {
      req = this.resolveInternalRequest(path);
    } catch (error) {
      return {
        outcome: 'unknown',
        message: error instanceof Error ? error.message : 'Order service client is not configured',
      };
    }

    let response: Response;
    try {
      response = await fetch(req.url, {
        method: 'POST',
        headers: {
          'x-internal-secret': req.secret,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(req.timeoutMs),
      });
    } catch (error) {
      this.logger.warn(`Order service POST ${path} failed: ${error instanceof Error ? error.name : 'unknown error'}`);
      return { outcome: 'unknown', message: 'Order service is unreachable' };
    }

    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }

    if (response.status >= 500) {
      return { outcome: 'unknown', message: `Order service returned HTTP ${response.status}` };
    }
    if (response.status >= 400) {
      const obj = json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
      const errObj = obj?.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : null;
      const code =
        typeof errObj?.code === 'string'
          ? errObj.code
          : typeof obj?.code === 'string'
            ? obj.code
            : undefined;
      const message =
        typeof errObj?.message === 'string'
          ? errObj.message
          : typeof obj?.message === 'string'
            ? obj.message
            : `Order service returned HTTP ${response.status}`;
      return { outcome: 'rejected', status: response.status, ...(code ? { code } : {}), message };
    }

    const data =
      json && typeof json === 'object' && 'data' in json
        ? (json as { data: unknown }).data
        : json;
    if (!data || typeof data !== 'object') {
      return { outcome: 'unknown', message: 'Order service returned an invalid response' };
    }
    return { outcome: 'ok', status: response.status, data: data as Record<string, unknown> };
  }

  private parseExtraCostFields(
    orderId: string,
    extraCostId: string,
    fields: Record<string, unknown>,
  ): OrderExtraCostDetails | null {
    const parsedApprovedAt = parseOptionalIsoDate(fields.approvedAt);
    if (
      fields.orderId !== orderId ||
      fields.extraCostId !== extraCostId ||
      typeof fields.orderStatus !== 'string' ||
      fields.orderStatus.length === 0 ||
      typeof fields.customerUserId !== 'string' ||
      !isUUID(fields.customerUserId) ||
      typeof fields.workerUserId !== 'string' ||
      !isUUID(fields.workerUserId) ||
      fields.customerUserId === fields.workerUserId ||
      typeof fields.status !== 'string' ||
      !VALID_EXTRA_COST_STATUSES.includes(fields.status) ||
      typeof fields.paymentState !== 'string' ||
      fields.paymentState.length === 0 ||
      typeof fields.amount !== 'string' ||
      (fields.inspectionDecisionId !== undefined && (typeof fields.inspectionDecisionId !== 'string' || !isUUID(fields.inspectionDecisionId))) ||
      !parsedApprovedAt.valid
    ) {
      return null;
    }

    let amount: bigint;
    try {
      amount = parseOrderAmount(fields.amount);
    } catch {
      return null;
    }

    return {
      orderId,
      orderStatus: fields.orderStatus,
      customerUserId: fields.customerUserId,
      workerUserId: fields.workerUserId,
      extraCostId,
      ...(typeof fields.itemName === 'string' ? { itemName: fields.itemName } : {}),
      amount,
      status: fields.status,
      paymentState: fields.paymentState,
      ...(typeof fields.activePaymentAttemptId === 'string' || fields.activePaymentAttemptId === null
        ? { activePaymentAttemptId: fields.activePaymentAttemptId as string | null }
        : {}),
      ...(typeof fields.inspectionDecisionId === 'string' ? { inspectionDecisionId: fields.inspectionDecisionId } : {}),
      approvedAt: parsedApprovedAt.date,
    };
  }

  async getEligibility(orderId: string): Promise<OrderPaymentEligibility> {
    if (!isUUID(orderId)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_ERROR, 'Invalid order ID');
    }

    const fields = await this.fetchInternalOrderData(
      `/internal/orders/${orderId}/payment-eligibility`,
      'Order not found',
      'Order service could not verify payment eligibility',
    );

    const parsedCompletedAt = parseOptionalIsoDate(fields.completedAt);
    const parsedSettlementEligibleAt = parseOptionalIsoDate(fields.settlementEligibleAt);

    let paymentFlow: OrderPaymentFlow = 'legacy_postpaid';
    if (fields.paymentFlow !== undefined && fields.paymentFlow !== null) {
      if (
        typeof fields.paymentFlow !== 'string' ||
        !(VALID_PAYMENT_FLOWS as readonly string[]).includes(fields.paymentFlow)
      ) {
        throw this.unavailable('Order service returned an invalid paymentFlow');
      }
      paymentFlow = fields.paymentFlow as OrderPaymentFlow;
    }

    const allowedPayableStatuses =
      paymentFlow === 'legacy_postpaid'
        ? LEGACY_PAYABLE_ORDER_STATUSES
        : PAYABLE_ORDER_STATUSES;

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
        (!allowedPayableStatuses.includes(fields.status) || !PAYABLE_PAYMENT_STATES.includes(fields.paymentState))) ||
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

    let inspectionTerms: ReturnType<typeof parseInspectionTerms>;
    const inspectionAcknowledged = fields.inspectionAcknowledged === true;
    try {
      inspectionTerms = parseInspectionTerms(fields.inspectionFeeSnapshot, fields.inspectionPolicyVersion, amount);
      if ((inspectionTerms && (paymentFlow !== 'upfront_escrow' ||
        typeof fields.inspectionAcknowledged !== 'boolean')) || (!inspectionTerms && inspectionAcknowledged)) {
        throw new Error('Invalid inspection acknowledgement');
      }
    } catch {
      throw this.unavailable('Order service returned invalid inspection terms');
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

    const settlementClaimState =
      fields.settlementClaimState === 'none' ||
      fields.settlementClaimState === 'claimed' ||
      fields.settlementClaimState === 'settled'
        ? fields.settlementClaimState
        : undefined;

    return {
      orderId,
      customerUserId: fields.customerUserId,
      workerUserId: fields.workerUserId,
      status: fields.status,
      paymentState: fields.paymentState,
      paymentFlow,
      ...(settlementClaimState ? { settlementClaimState } : {}),
      amount,
      currency: 'VND',
      isEligibleForPayment: fields.isEligibleForPayment,
      ...(inspectionTerms && { ...inspectionTerms, inspectionAcknowledged }),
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

  async getExtraCost(orderId: string, extraCostId: string): Promise<OrderExtraCostDetails> {
    if (!isUUID(orderId) || !isUUID(extraCostId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Invalid order ID or extra cost ID',
      );
    }

    const fields = await this.fetchInternalOrderData(
      `/internal/orders/${orderId}/extra-costs/${extraCostId}`,
      'Order or extra cost not found',
      'Order service could not verify extra cost details',
    );

    const parsed = this.parseExtraCostFields(orderId, extraCostId, fields);
    if (!parsed) {
      throw this.unavailable('Order service returned an invalid extra cost contract');
    }
    return parsed;
  }

  async reserveExtraCostPayment(
    orderId: string,
    extraCostId: string,
    attemptId: string,
  ): Promise<ReserveExtraCostPaymentResult> {
    if (!isUUID(orderId) || !isUUID(extraCostId) || !attemptId.trim()) {
      return { outcome: 'rejected', status: 400, message: 'Invalid extra cost reservation request' };
    }

    const res = await this.postInternalOrderJson(
      `/internal/orders/${orderId}/extra-costs/${extraCostId}/reserve-payment`,
      { attemptId },
    );
    if (res.outcome !== 'ok') return res;

    const outcome = res.data.outcome;
    const extraCost = this.parseExtraCostFields(orderId, extraCostId, res.data);
    if ((outcome !== 'reserved' && outcome !== 'already_paid') || !extraCost) {
      return { outcome: 'unknown', message: 'Order service returned an invalid extra cost reservation contract' };
    }
    return { outcome, extraCost };
  }

  async releaseExtraCostPayment(
    orderId: string,
    extraCostId: string,
    attemptId: string,
    outcome: 'failed' | 'cancelled',
  ): Promise<'ok' | 'rejected' | 'unknown'> {
    if (!isUUID(orderId) || !isUUID(extraCostId) || !attemptId.trim()) return 'rejected';
    const res = await this.postInternalOrderJson(
      `/internal/orders/${orderId}/extra-costs/${extraCostId}/release-payment`,
      { attemptId, outcome },
    );
    return res.outcome;
  }

  async claimSettlement(
    orderId: string,
    body: { paymentId: string; claimId: string; purpose?: 'inspection'; decisionId?: string },
  ): Promise<SettlementClaimResult> {
    if (!isUUID(orderId) || !isUUID(body.paymentId) || !body.claimId.trim() || (body.purpose === 'inspection' && (!body.decisionId || !isUUID(body.decisionId)))) {
      return { outcome: 'unknown', message: 'Invalid settlement claim request' };
    }

    const res = await this.postInternalOrderJson(
      `/internal/orders/${orderId}/settlement-claim`,
      body,
    );
    if (res.outcome !== 'ok') {
      return { outcome: 'unknown', message: res.message };
    }

    const fields = res.data;
    const parsedEligibleAt = parseOptionalIsoDate(fields.settlementEligibleAt);
    const parsedSettledAt = parseOptionalIsoDate(fields.settledAt);
    if (fields.orderId !== orderId || !parsedEligibleAt.valid || !parsedSettledAt.valid) {
      return { outcome: 'unknown', message: 'Order service returned an invalid settlement claim contract' };
    }

    if (fields.outcome === 'claimed') {
      const paymentFlow: OrderPaymentFlow =
        fields.paymentFlow === 'legacy_postpaid' ? 'legacy_postpaid' : 'upfront_escrow';
      return {
        outcome: 'claimed',
        claimId: typeof fields.claimId === 'string' ? fields.claimId : body.claimId,
        paymentFlow,
        settlementEligibleAt: parsedEligibleAt.date,
      };
    }

    if (fields.outcome === 'already_settled') {
      return {
        outcome: 'already_settled',
        settledAt: parsedSettledAt.date,
      };
    }

    if (fields.outcome === 'denied') {
      const denyCode =
        fields.denyCode === 'DISPUTE_ACTIVE' ||
        fields.denyCode === 'CLAIM_CONFLICT' ||
        fields.denyCode === 'CLAIM_RELEASED' ||
        fields.denyCode === 'NOT_ELIGIBLE'
          ? fields.denyCode
          : fields.hasOpenDispute === true
            ? 'DISPUTE_ACTIVE'
            : 'NOT_ELIGIBLE';
      return {
        outcome: 'denied',
        denyCode,
        hasOpenDispute: fields.hasOpenDispute === true || denyCode === 'DISPUTE_ACTIVE',
        settlementEligibleAt: parsedEligibleAt.date,
        ...(typeof fields.reason === 'string' ? { reason: fields.reason } : {}),
      };
    }

    return { outcome: 'unknown', message: 'Order service returned an unknown settlement claim outcome' };
  }

  async releaseSettlementClaim(
    orderId: string,
    body: { claimId: string; settled: boolean; settledAt?: string },
  ): Promise<SettlementReleaseResult> {
    if (!isUUID(orderId) || !body.claimId.trim()) {
      return { outcome: 'unknown', message: 'Invalid settlement release request' };
    }

    const res = await this.postInternalOrderJson(
      `/internal/orders/${orderId}/settlement-release`,
      body,
    );
    if (res.outcome !== 'ok') {
      return { outcome: 'unknown', message: res.message };
    }

    const fields = res.data;
    if (
      fields.orderId !== orderId ||
      (fields.outcome !== 'settled' &&
        fields.outcome !== 'released' &&
        fields.outcome !== 'already_settled' &&
        fields.outcome !== 'claim_mismatch') ||
      (fields.settlementClaimState !== 'none' &&
        fields.settlementClaimState !== 'claimed' &&
        fields.settlementClaimState !== 'settled')
    ) {
      return { outcome: 'unknown', message: 'Order service returned an invalid settlement release contract' };
    }

    return {
      outcome: fields.outcome,
      settlementClaimState: fields.settlementClaimState,
    };
  }

  private unavailable(message: string): AppException {
    return new AppException(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODES.DEPENDENCY_UNAVAILABLE, message);
  }
}
