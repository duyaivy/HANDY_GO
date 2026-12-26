import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { AppException, ERROR_CODES } from '@app/common';
import type { Payment, PaymentAttempt, PaymentExtraCharge } from '@prisma/payment-client';
import { OrderEligibilityClient, type OrderPaymentEligibility } from '../common/clients/order-eligibility.client.js';
import { interpretWalletResult, type DebitOutcome } from '../common/clients/wallet-outcome.js';
import { WalletClient } from '../common/clients/wallet.client.js';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import { assertPaymentTransition } from '../common/domain/payment-state.js';
import { resolveSettlementHoldMs } from '../common/domain/settlement-hold.js';
import { calculateAllocation, formatCommissionRate } from '../common/money/payment-money.js';
import {
  paymentExtraCostFailedEvent,
  paymentExtraCostSucceededEvent,
  paymentFailedEvent,
  paymentSucceededEvent,
  type PaymentTx,
} from '../common/outbox/payment-events.js';
import { PaymentOutboxService } from '../common/outbox/payment-outbox.service.js';
import { PaymentQueryService } from '../payment-query/payment-query.service.js';
import { RefundsService } from '../refunds/refunds.service.js';
import type { CreatePaymentDto } from './dto/payment-orders.dto.js';

const OPEN_STATUSES = ['pending', 'failed'];
const SETTLED_STATUSES = ['succeeded', 'partially_refunded', 'refunded'];
const ORDER_RESERVED_MARKER = 'order_reserved';
const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.NOT_FOUND, 'Payment not found');
}

function conflict(message: string): AppException {
  return new AppException(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
}

function assertInspectionCheckout(payment: Payment, eligibility: OrderPaymentEligibility): void {
  const fee = payment.inspectionFeeSnapshot ?? null;
  const version = payment.inspectionPolicyVersion ?? null;
  if (fee !== (eligibility.inspectionFeeSnapshot ?? null) ||
    version !== (eligibility.inspectionPolicyVersion ?? null)) {
    throw conflict('Order inspection terms do not match the payment snapshot');
  }
  if (fee !== null && (payment.workerUserId !== eligibility.workerUserId ||
    (payment.baseAmount ?? payment.amount) !== eligibility.amount || payment.amount !== eligibility.amount)) {
    throw conflict('Order data does not match the payment snapshot');
  }
  if (fee !== null && eligibility.inspectionAcknowledged !== true) {
    throw new AppException(HttpStatus.CONFLICT, 'INSPECTION_ACK_REQUIRED',
      'Inspection terms must be acknowledged before payment');
  }
}

function resolveHoldMsForPayment(payment: { paymentFlow?: unknown }): number {
  return payment.paymentFlow === 'legacy_postpaid' ? 0 : resolveSettlementHoldMs();
}

@Injectable()
export class PaymentOrdersService {
  private readonly logger = new Logger(PaymentOrdersService.name);

  constructor(
    private readonly database: PaymentPrismaService,
    private readonly orders: OrderEligibilityClient,
    private readonly wallet: WalletClient,
    private readonly outbox: PaymentOutboxService,
    private readonly query: PaymentQueryService,
    @Optional() private readonly refunds?: RefundsService,
  ) {}

  private async lock(tx: PaymentTx, id: string): Promise<Payment | null> {
    await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.payment.findUnique({ where: { id } });
  }

  private async nextAttemptNo(tx: PaymentTx, paymentId: string): Promise<number> {
    const max = await tx.paymentAttempt.aggregate({ where: { paymentId }, _max: { attemptNo: true } });
    return (max._max.attemptNo ?? 0) + 1;
  }

  // PAY-02: choose/confirm the method for a pre-created payment. Never charges.
  async open(userId: string, dto: CreatePaymentDto) {
    const eligibility = await this.orders.getEligibility(dto.orderId);
    if (eligibility.customerUserId !== userId) throw notFound();
    const effectivePaymentFlow = eligibility.paymentFlow ?? 'upfront_escrow';
    if (dto.method === 'cash' && effectivePaymentFlow !== 'legacy_postpaid') {
      throw conflict('Cash payment is not supported; orders must be paid upfront with Points');
    }

    const paymentId = await this.database.client.$transaction(async (tx) => {
      const found = await tx.payment.findUnique({ where: { orderId: dto.orderId } });
      if (!found) throw conflict('Payment is not ready for this order yet');
      const payment = await this.lock(tx, found.id);
      if (!payment) throw notFound();
      const baseAmount = payment.baseAmount ?? payment.amount;
      if (
        payment.customerUserId !== userId ||
        payment.workerUserId !== eligibility.workerUserId ||
        baseAmount !== eligibility.amount
      ) {
        throw conflict('Order data does not match the payment snapshot');
      }
      if (dto.expectedAmount !== undefined && payment.amount !== BigInt(dto.expectedAmount))
        throw conflict('Payment amount changed');
      if (SETTLED_STATUSES.includes(payment.status)) {
        if (payment.method === dto.method) return payment.id;
        throw conflict('Payment is already settled with another method');
      }
      assertInspectionCheckout(payment, eligibility);
      if (!eligibility.isEligibleForPayment) throw conflict('Order is not eligible for payment');
      if (!OPEN_STATUSES.includes(payment.status)) throw conflict(`Payment is ${payment.status} and cannot change method`);
      const needsFlowSync =
        effectivePaymentFlow === 'legacy_postpaid' &&
        (payment as { paymentFlow?: string }).paymentFlow !== 'legacy_postpaid';
      if (payment.method !== dto.method || needsFlowSync) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            method: dto.method,
            ...(needsFlowSync ? { paymentFlow: 'legacy_postpaid' } : {}),
          },
        });
      }
      return payment.id;
    });
    return this.query.findById(paymentId, userId);
  }

  // PAY-03: only the order's worker can confirm receiving cash (legacy_postpaid orders only).
  async confirmCash(userId: string, paymentId: string) {
    const confirmed = await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      if (!payment || payment.workerUserId !== userId) throw notFound();
      if (payment.status === 'succeeded' && payment.method === 'cash') return false;
      if (payment.method !== 'cash') throw conflict('Payment method is not cash');
      if (!payment.orderCompletedAt) throw conflict('Order has not been completed yet');
      assertPaymentTransition(payment.status, 'succeeded');
      const now = new Date();
      await tx.paymentAttempt.create({
        data: {
          paymentId,
          attemptNo: await this.nextAttemptNo(tx, paymentId),
          method: 'cash',
          provider: 'cash_manual',
          status: 'succeeded',
          completedAt: now,
        },
      });
      const succeeded = await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'succeeded', paidAt: now, cashConfirmedByUserId: userId, failureReason: null },
      });
      await tx.paymentSettlement.create({
        data: {
          paymentId,
          status: 'receivable',
          grossAmount: payment.amount,
          platformFee: payment.platformFee,
          workerEarning: payment.workerEarning,
        },
      });
      // Cash never credits the worker; only the platform commission becomes due.
      if (payment.platformFee > 0n) {
        await tx.commissionReceivable.create({
          data: { paymentId, workerUserId: payment.workerUserId, amountDue: payment.platformFee },
        });
      }
      await this.outbox.enqueue(tx, paymentSucceededEvent(succeeded));
      return payment.platformFee > 0n;
    });
    if (confirmed) await this.collectCommission(paymentId);
    return this.query.findById(paymentId, userId);
  }

  // Idempotent per payment (Wallet operation `commission:<paymentId>`); a shortfall keeps the debt due.
  async collectCommission(paymentId: string): Promise<'collected' | 'pending' | 'noop'> {
    const receivable = await this.database.client.commissionReceivable.findUnique({ where: { paymentId } });
    if (!receivable || !['due', 'partially_collected'].includes(receivable.status)) return 'noop';
    const amount = receivable.amountDue - receivable.amountCollected;
    if (amount <= 0n) return 'noop';
    const result = await this.wallet.collectCommission({
      paymentId,
      workerUserId: receivable.workerUserId,
      amount: amount.toString(),
      idempotencyKey: paymentId,
    });
    if (result.outcome !== 'ok') {
      this.logger.warn(`Commission for payment ${paymentId} stays due (${result.outcome})`);
      return 'pending';
    }
    await this.database.client.$transaction(async (tx) => {
      await tx.commissionReceivable.updateMany({
        where: { paymentId, status: { in: ['due', 'partially_collected'] } },
        data: { status: 'collected', amountCollected: receivable.amountDue },
      });
      await tx.paymentSettlement.updateMany({
        where: { paymentId, status: 'receivable' },
        data: { status: 'settled', settledAt: new Date() },
      });
    });
    return 'collected';
  }

  // PAY-04: customer-confirmed Point payment. One fixed attempt/operation; never a blind retry.
  async payWithPoints(userId: string, paymentId: string) {
    const snapshot = await this.database.client.payment.findUnique({ where: { id: paymentId } });
    if (!snapshot || snapshot.customerUserId !== userId) throw notFound();
    if (snapshot.status === 'succeeded' && snapshot.method === 'point') {
      return this.query.findById(paymentId, userId);
    }
    if (snapshot.method !== 'point') throw conflict('Payment method is not point');
    if (snapshot.workerEarning <= 0n) throw conflict('Point payment is unavailable for this allocation');

    let syncLegacyFlow = false;
    let checkoutEligibility: OrderPaymentEligibility | undefined;
    if (OPEN_STATUSES.includes(snapshot.status)) {
      const eligibility = await this.orders.getEligibility(snapshot.orderId);
      if (eligibility.customerUserId !== userId) throw notFound();
      assertInspectionCheckout(snapshot, eligibility);
      if (!eligibility.isEligibleForPayment) throw conflict('Order is not eligible for payment');
      checkoutEligibility = eligibility;
      syncLegacyFlow =
        eligibility.paymentFlow === 'legacy_postpaid' &&
        (snapshot as { paymentFlow?: string }).paymentFlow !== 'legacy_postpaid';
    }

    const prepared = await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      if (!payment || payment.customerUserId !== userId) throw notFound();
      if (payment.status === 'succeeded' && payment.method === 'point') return null;
      if (payment.method !== 'point') throw conflict('Payment method is not point');
      // Wallet rejects zero earnings, so this allocation cannot be settled in Points yet.
      if (payment.workerEarning <= 0n) throw conflict('Point payment is unavailable for this allocation');

      const inFlight = await tx.paymentAttempt.findFirst({
        where: { paymentId, extraChargeId: null, method: 'point', status: 'processing' },
        orderBy: { attemptNo: 'desc' },
      });
      if (inFlight) return { payment, attempt: inFlight };

      if (!OPEN_STATUSES.includes(payment.status)) throw conflict(`Payment is ${payment.status}`);
      if (checkoutEligibility) assertInspectionCheckout(payment, checkoutEligibility);
      else if (payment.inspectionFeeSnapshot != null) throw conflict('Inspection checkout must be verified again');
      assertPaymentTransition(payment.status, 'processing');
      const attempt = await tx.paymentAttempt.create({
        data: {
          paymentId,
          attemptNo: await this.nextAttemptNo(tx, paymentId),
          method: 'point',
          provider: 'wallet_internal',
          status: 'processing',
        },
      });
      const processing = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: 'processing',
          failureReason: null,
          ...(syncLegacyFlow ? { paymentFlow: 'legacy_postpaid' } : {}),
        },
      });
      return { payment: processing, attempt };
    });
    if (prepared) await this.executeDebit(prepared.payment, prepared.attempt);
    return this.query.findById(paymentId, userId);
  }

  // Wallet is idempotent on `paymentId:attemptId`, so re-running this for the same attempt is safe.
  async executeDebit(payment: Payment, attempt: PaymentAttempt): Promise<DebitOutcome['kind']> {
    const operationId = `${payment.id}:${attempt.id}`;
    let outcome = interpretWalletResult(
      await this.wallet.debitPayment(payment.customerUserId, {
        paymentId: payment.id,
        attemptId: attempt.id,
        workerUserId: payment.workerUserId,
        grossAmount: payment.amount.toString(),
        workerEarning: payment.workerEarning.toString(),
        platformFee: payment.platformFee.toString(),
      }),
    );
    if (outcome.kind === 'unknown') outcome = interpretWalletResult(await this.wallet.getOperation(operationId));
    if (outcome.kind === 'success') await this.finalizeSuccess(payment.id, attempt.id);
    else if (outcome.kind === 'failed') await this.finalizeFailure(payment.id, attempt.id, outcome.reason);
    else this.logger.warn(`Wallet outcome for ${operationId} is unknown; attempt stays processing for reconciliation`);
    return outcome.kind;
  }

  private async finalizeSuccess(paymentId: string, attemptId: string): Promise<void> {
    await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      if (!payment || attempt?.status !== 'processing' || payment.status !== 'processing') return;
      const now = new Date();
      const holdMs = resolveHoldMsForPayment(payment);
      const releaseAt = payment.orderCompletedAt
        ? new Date(payment.orderCompletedAt.getTime() + holdMs)
        : null;
      await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'succeeded', completedAt: now } });
      const succeeded = await tx.payment.update({ where: { id: paymentId }, data: { status: 'succeeded', paidAt: now } });
      await tx.paymentSettlement.upsert({
        where: { paymentId },
        create: {
          paymentId,
          status: 'pending',
          grossAmount: payment.amount,
          platformFee: payment.platformFee,
          workerEarning: payment.workerEarning,
          releaseAt,
          settledAt: null,
        },
        update: {
          status: 'pending',
          grossAmount: payment.amount,
          platformFee: payment.platformFee,
          workerEarning: payment.workerEarning,
          releaseAt,
          settledAt: null,
        },
      });
      await this.outbox.enqueue(tx, paymentSucceededEvent(succeeded));
    });
  }

  private async finalizeFailure(paymentId: string, attemptId: string, reason: string): Promise<void> {
    await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      if (!payment || attempt?.status !== 'processing' || payment.status !== 'processing') return;
      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: 'failed', failureReason: reason, completedAt: new Date() },
      });
      const failed = await tx.payment.update({ where: { id: paymentId }, data: { status: 'failed', failureReason: reason } });
      await this.outbox.enqueue(tx, paymentFailedEvent(failed, reason));
    });
  }

  // HG-99: customer-confirmed Point payment into ORDER_ESCROW for an approved extra cost.
  async payExtraCostWithPoints(userId: string, paymentId: string, extraCostId: string) {
    const snapshot = await this.database.client.payment.findUnique({ where: { id: paymentId } });
    if (!snapshot || snapshot.customerUserId !== userId) throw notFound();

    const existingCharge =
      typeof this.database.client.paymentExtraCharge?.findUnique === 'function'
        ? await this.database.client.paymentExtraCharge.findUnique({ where: { extraCostId } })
        : null;
    if (existingCharge && existingCharge.paymentId !== snapshot.id) throw notFound();
    if (existingCharge?.status === 'succeeded') {
      return this.query.findById(paymentId, userId);
    }
    if (existingCharge?.status === 'cancelled') {
      throw conflict('Extra cost charge is cancelled');
    }

    let extraAmount = existingCharge?.amount ?? null;
    if (existingCharge?.status !== 'processing') {
      const extra = await this.orders.getExtraCost(snapshot.orderId, extraCostId);
      if (extra.customerUserId !== userId) throw notFound();
      if (extra.workerUserId !== snapshot.workerUserId) {
        throw conflict('Extra cost worker does not match the payment snapshot');
      }
      if (extra.orderStatus !== 'in_progress' && !(extra.orderStatus === 'confirmed' &&
        snapshot.inspectionPolicyVersion && extra.inspectionDecisionId)) {
        throw conflict(
          `Order status is '${extra.orderStatus}'; extra costs require in_progress or a matching approved inspection decision`,
        );
      }
      if (extra.status !== 'approved') {
        throw conflict(
          `Extra cost status is '${extra.status}'; only approved extra costs can be paid`,
        );
      }
      extraAmount = extra.amount;
    }

    const prepared = await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      if (!payment || payment.customerUserId !== userId) throw notFound();
      if (payment.method !== 'point') throw conflict('Payment method is not point');
      if (payment.status !== 'succeeded') {
        throw conflict(
          `Base order payment must be succeeded before paying extra costs (current: ${payment.status})`,
        );
      }

      let extraCharge = await tx.paymentExtraCharge.upsert({
        where: { extraCostId },
        create: {
          paymentId: payment.id,
          extraCostId,
          orderId: payment.orderId,
          amount: extraAmount!,
          status: 'pending',
        },
        update: {},
      });

      if (extraCharge.paymentId !== payment.id || extraCharge.orderId !== payment.orderId) {
        throw conflict('Extra cost does not belong to this payment');
      }
      if (extraAmount !== null && extraCharge.amount !== extraAmount) {
        throw conflict('Extra cost amount does not match the approved order extra cost');
      }
      if (extraCharge.status === 'succeeded') {
        return null;
      }

      const inFlight = await tx.paymentAttempt.findFirst({
        where: {
          paymentId: payment.id,
          extraChargeId: extraCharge.id,
          method: 'point',
          status: 'processing',
        },
        orderBy: { attemptNo: 'desc' },
      });
      if (inFlight) {
        if (extraCharge.status !== 'processing') {
          extraCharge = await tx.paymentExtraCharge.update({
            where: { id: extraCharge.id },
            data: { status: 'processing', failureReason: null },
          });
        }
        return { payment, extraCharge, attempt: inFlight };
      }

      if (!OPEN_STATUSES.includes(extraCharge.status)) {
        throw conflict(`Extra cost charge is ${extraCharge.status}`);
      }

      const attempt = await tx.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          extraChargeId: extraCharge.id,
          attemptNo: await this.nextAttemptNo(tx, payment.id),
          method: 'point',
          provider: 'wallet_internal',
          status: 'processing',
        },
      });
      const processingCharge = await tx.paymentExtraCharge.update({
        where: { id: extraCharge.id },
        data: { status: 'processing', failureReason: null },
      });

      return { payment, extraCharge: processingCharge, attempt };
    });

    if (prepared) {
      const outcome = await this.executeExtraChargeDebitWithReason(
        prepared.payment,
        prepared.extraCharge,
        prepared.attempt,
      );
      if (outcome.reservationRejectedReason) {
        throw conflict(outcome.reservationRejectedReason);
      }
    }
    return this.query.findById(paymentId, userId);
  }

  async executeExtraChargeDebit(
    payment: Payment,
    extraCharge: PaymentExtraCharge,
    attempt: PaymentAttempt,
  ): Promise<DebitOutcome['kind']> {
    const res = await this.executeExtraChargeDebitWithReason(payment, extraCharge, attempt);
    return res.kind;
  }

  private async executeExtraChargeDebitWithReason(
    payment: Payment,
    extraCharge: PaymentExtraCharge,
    attempt: PaymentAttempt,
  ): Promise<{ kind: DebitOutcome['kind']; reservationRejectedReason?: string }> {
    const operationId = `${payment.id}:${attempt.id}`;

    // 1. If this attempt already held an Order reservation previously (reconciliation/retry),
    // check Wallet operation status first so an already-committed debit is never duplicated or dropped.
    if (attempt.providerReference === ORDER_RESERVED_MARKER) {
      const existingWallet = await this.wallet.getOperation(operationId);
      if (existingWallet.outcome !== 'missing') {
        const interpreted = interpretWalletResult(existingWallet);
        if (interpreted.kind === 'success') {
          await this.finalizeExtraChargeSuccess(payment.id, extraCharge.id, attempt.id);
          return { kind: 'success' };
        }
        if (interpreted.kind === 'failed') {
          await this.finalizeExtraChargeFailure(payment.id, extraCharge.id, attempt.id, interpreted.reason);
          await this.releaseOrderExtraCostBestEffort(payment.orderId, extraCharge.extraCostId, attempt.id, 'failed');
          return { kind: 'failed' };
        }
        this.logger.warn(
          `Wallet lookup for reserved extra charge ${operationId} is unknown; keeping attempt processing`,
        );
        return { kind: 'unknown' };
      }
    }

    // 2. Acquire/verify Order-authoritative reservation BEFORE calling Wallet debit.
    // This linearizes debit against cancelExtraCost(), finish(), and confirmCompletion() under Order's row lock.
    const reservation = await this.orders.reserveExtraCostPayment(
      payment.orderId,
      extraCharge.extraCostId,
      attempt.id,
    );

    if (reservation.outcome === 'unknown') {
      // Order may have committed the reservation with attempt.id; keep processing so reconciler retries idempotently.
      this.logger.warn(
        `Order reservation outcome for extra charge ${operationId} is unknown; deferring without debiting Wallet`,
      );
      return { kind: 'unknown' };
    }

    if (reservation.outcome === 'already_paid') {
      const walletCheck = interpretWalletResult(await this.wallet.getOperation(operationId));
      if (walletCheck.kind === 'success') {
        await this.finalizeExtraChargeSuccess(payment.id, extraCharge.id, attempt.id);
        return { kind: 'success' };
      }
      if (walletCheck.kind === 'unknown') {
        return { kind: 'unknown' };
      }
      await this.finalizeExtraChargeFailure(
        payment.id,
        extraCharge.id,
        attempt.id,
        'Extra cost was already paid by another attempt',
      );
      return { kind: 'failed' };
    }

    if (reservation.outcome === 'rejected') {
      // Defense-in-depth: verify Wallet before assuming customer was not debited.
      const walletCheck = await this.wallet.getOperation(operationId);
      if (walletCheck.outcome === 'ok' && walletCheck.data.status === 'completed') {
        await this.compensateCancelledExtraChargeDebit(
          payment,
          extraCharge,
          attempt.id,
          reservation.message,
        );
        return { kind: 'failed', reservationRejectedReason: reservation.message };
      }
      if (walletCheck.outcome === 'unknown') {
        this.logger.warn(
          `Order rejected extra charge ${operationId} but Wallet outcome is unknown; deferring reconciliation`,
        );
        return { kind: 'unknown' };
      }

      // Wallet confirmed NOT debited: cancel/fail cleanly without charging customer.
      const isCancelledOnOrder =
        reservation.status === 404 ||
        reservation.message.toLowerCase().includes('cancelled');
      await this.finalizeExtraChargeReservationRejected(
        payment.id,
        extraCharge.id,
        attempt.id,
        reservation.message,
        isCancelledOnOrder,
      );
      return { kind: 'failed', reservationRejectedReason: reservation.message };
    }

    // reservation.outcome === 'reserved'
    if (
      reservation.extraCost.customerUserId !== payment.customerUserId ||
      reservation.extraCost.workerUserId !== payment.workerUserId ||
      reservation.extraCost.amount !== extraCharge.amount ||
      reservation.extraCost.orderId !== payment.orderId ||
      reservation.extraCost.extraCostId !== extraCharge.extraCostId ||
      (reservation.extraCost.orderStatus !== 'in_progress' && !(reservation.extraCost.orderStatus === 'confirmed' &&
        payment.inspectionPolicyVersion && reservation.extraCost.inspectionDecisionId && reservation.extraCost.activePaymentAttemptId === attempt.id))
    ) {
      const reason = 'Reserved extra cost snapshot contradicts payment record';
      await this.finalizeExtraChargeFailure(payment.id, extraCharge.id, attempt.id, reason);
      await this.releaseOrderExtraCostBestEffort(payment.orderId, extraCharge.extraCostId, attempt.id, 'failed');
      return { kind: 'failed', reservationRejectedReason: reason };
    }

    if (
      attempt.providerReference !== ORDER_RESERVED_MARKER &&
      typeof this.database.client.paymentAttempt?.updateMany === 'function'
    ) {
      await this.database.client.paymentAttempt.updateMany({
        where: { id: attempt.id, status: 'processing' },
        data: { providerReference: ORDER_RESERVED_MARKER },
      });
    }

    // 3. Order holds exclusive reservation -> safe to debit Wallet into ORDER_ESCROW.
    let outcome = interpretWalletResult(
      await this.wallet.debitPayment(payment.customerUserId, {
        paymentId: payment.id,
        attemptId: attempt.id,
        workerUserId: payment.workerUserId,
        grossAmount: extraCharge.amount.toString(),
        isExtraCost: true,
        extraCostId: extraCharge.extraCostId,
      }),
    );
    if (outcome.kind === 'unknown') {
      outcome = interpretWalletResult(await this.wallet.getOperation(operationId));
    }
    if (outcome.kind === 'success') {
      await this.finalizeExtraChargeSuccess(payment.id, extraCharge.id, attempt.id);
    } else if (outcome.kind === 'failed') {
      await this.finalizeExtraChargeFailure(payment.id, extraCharge.id, attempt.id, outcome.reason);
      await this.releaseOrderExtraCostBestEffort(payment.orderId, extraCharge.extraCostId, attempt.id, 'failed');
    } else {
      this.logger.warn(
        `Wallet outcome for extra charge ${operationId} is unknown; attempt stays processing for reconciliation`,
      );
    }
    return { kind: outcome.kind };
  }

  private async releaseOrderExtraCostBestEffort(
    orderId: string,
    extraCostId: string,
    attemptId: string,
    outcome: 'failed' | 'cancelled',
  ): Promise<void> {
    if (typeof this.orders.releaseExtraCostPayment !== 'function') return;
    try {
      await this.orders.releaseExtraCostPayment(orderId, extraCostId, attemptId, outcome);
    } catch (error) {
      this.logger.warn(
        `Best-effort release of extra cost ${extraCostId} deferred to outbox event: ${
          error instanceof Error ? error.name : 'unknown'
        }`,
      );
    }
  }

  private async finalizeExtraChargeReservationRejected(
    paymentId: string,
    extraChargeId: string,
    attemptId: string,
    reason: string,
    markChargeCancelled: boolean,
  ): Promise<void> {
    await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      const extraCharge = await tx.paymentExtraCharge.findUnique({ where: { id: extraChargeId } });
      if (
        !payment ||
        !attempt ||
        !extraCharge ||
        attempt.status !== 'processing' ||
        extraCharge.status !== 'processing'
      ) {
        return;
      }

      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: 'failed', failureReason: reason.slice(0, 255), completedAt: new Date() },
      });
      await tx.paymentExtraCharge.update({
        where: { id: extraChargeId },
        data: {
          status: markChargeCancelled ? 'cancelled' : 'failed',
          failureReason: reason.slice(0, 255),
        },
      });
    });
  }

  private async compensateCancelledExtraChargeDebit(
    payment: Payment,
    extraCharge: PaymentExtraCharge,
    attemptId: string,
    reason: string,
  ): Promise<void> {
    const idempotencyKey = `extra-cost-comp:${extraCharge.extraCostId}`;
    const refundId = await this.database.client.$transaction(async (tx) => {
      const lockedPayment = await this.lock(tx, payment.id);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      const currentCharge = await tx.paymentExtraCharge.findUnique({ where: { id: extraCharge.id } });
      if (!lockedPayment || !attempt || !currentCharge) return null;

      const now = new Date();
      if (attempt.status === 'processing') {
        await tx.paymentAttempt.update({
          where: { id: attemptId },
          data: { status: 'succeeded', completedAt: now },
        });
      }
      if (currentCharge.status !== 'cancelled') {
        await tx.paymentExtraCharge.update({
          where: { id: extraCharge.id },
          data: {
            status: 'cancelled',
            failureReason: `COMPENSATED_AFTER_ORDER_REJECT: ${reason}`.slice(0, 255),
          },
        });
      }

      if (typeof tx.refund?.findUnique !== 'function' || typeof tx.refund?.create !== 'function') {
        return null;
      }
      const existingRefund = await tx.refund.findUnique({ where: { idempotencyKey } });
      if (existingRefund) return existingRefund.id;

      const created = await tx.refund.create({
        data: {
          paymentId: lockedPayment.id,
          requestedByUserId: null,
          amountVnd: currentCharge.amount,
          reason: `Automatic compensation refund for extra cost ${currentCharge.extraCostId} rejected/cancelled on Order`,
          idempotencyKey,
          isExtraCostCompensation: true,
          approvedByUserId: SYSTEM_ACTOR_ID,
          approvedAt: now,
          decisionNote: 'Automatic compensation refund for debited extra cost rejected by Order',
          status: 'needs_review',
          failureReason: 'Awaiting funded Wallet refund confirmation',
        },
      });
      return created.id;
    });

    if (refundId && this.refunds) {
      try {
        await this.refunds.execute(refundId);
      } catch (error) {
        this.logger.warn(
          `Extra cost compensation refund ${refundId} deferred to reconciliation: ${
            error instanceof Error ? error.name : 'unknown'
          }`,
        );
      }
    }
  }

  private async finalizeExtraChargeSuccess(
    paymentId: string,
    extraChargeId: string,
    attemptId: string,
  ): Promise<void> {
    await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      const extraCharge = await tx.paymentExtraCharge.findUnique({ where: { id: extraChargeId } });
      if (
        !payment ||
        !attempt ||
        !extraCharge ||
        attempt.status !== 'processing' ||
        extraCharge.status !== 'processing'
      ) {
        return;
      }

      const now = new Date();
      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: 'succeeded', completedAt: now },
      });
      const succeededCharge = await tx.paymentExtraCharge.update({
        where: { id: extraChargeId },
        data: { status: 'succeeded', paidAt: now, failureReason: null },
      });

      const baseAmount = payment.baseAmount ?? payment.amount;
      const newTotal = payment.amount + extraCharge.amount;
      const { platformFee, workerEarning } = calculateAllocation(
        newTotal,
        formatCommissionRate(payment.commissionRatePercent),
      );

      // Update amount, platformFee, and workerEarning together to satisfy payments_allocation_check.
      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          ...(payment.baseAmount === null ? { baseAmount } : {}),
          amount: newTotal,
          platformFee,
          workerEarning,
        },
      });

      const holdMs = resolveHoldMsForPayment(payment);
      await tx.paymentSettlement.upsert({
        where: { paymentId },
        create: {
          paymentId,
          status: 'pending',
          grossAmount: newTotal,
          platformFee,
          workerEarning,
          releaseAt: payment.orderCompletedAt
            ? new Date(payment.orderCompletedAt.getTime() + holdMs)
            : null,
          settledAt: null,
        },
        update: {
          grossAmount: newTotal,
          platformFee,
          workerEarning,
        },
      });

      await this.outbox.enqueue(
        tx,
        paymentExtraCostSucceededEvent(updatedPayment, {
          id: succeededCharge.id,
          extraCostId: succeededCharge.extraCostId,
          amount: succeededCharge.amount,
          paidAt: succeededCharge.paidAt ?? now,
          attemptId,
        }),
      );
    });
  }

  private async finalizeExtraChargeFailure(
    paymentId: string,
    extraChargeId: string,
    attemptId: string,
    reason: string,
  ): Promise<void> {
    await this.database.client.$transaction(async (tx) => {
      const payment = await this.lock(tx, paymentId);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } });
      const extraCharge = await tx.paymentExtraCharge.findUnique({ where: { id: extraChargeId } });
      if (
        !payment ||
        !attempt ||
        !extraCharge ||
        attempt.status !== 'processing' ||
        extraCharge.status !== 'processing'
      ) {
        return;
      }

      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: 'failed', failureReason: reason, completedAt: new Date() },
      });
      const failedCharge = await tx.paymentExtraCharge.update({
        where: { id: extraChargeId },
        data: { status: 'failed', failureReason: reason },
      });
      await this.outbox.enqueue(
        tx,
        paymentExtraCostFailedEvent(
          payment,
          {
            id: failedCharge.id,
            extraCostId: failedCharge.extraCostId,
            amount: failedCharge.amount,
            attemptId,
          },
          reason,
        ),
      );
    });
  }

  // Reconciliation: re-drive attempts whose Wallet or Order-reservation outcome was never resolved.
  async resumeStaleAttempts(olderThanMs: number, limit = 20): Promise<number> {
    const now = new Date();
    const attempts = await this.database.client.paymentAttempt.findMany({
      where: { method: 'point', status: 'processing', nextRetryAt: { lte: now }, attemptedAt: { lt: new Date(Date.now() - olderThanMs) } },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    for (const attempt of attempts) {
      const claimed = await this.database.client.paymentAttempt.updateMany({
        where: { id: attempt.id, status: 'processing', nextRetryAt: { lte: now } },
        data: { nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      if (!claimed.count) continue;
      try {
        const payment = await this.database.client.payment.findUnique({ where: { id: attempt.paymentId } });
        if (!payment) continue;
        if (attempt.extraChargeId) {
          const extraCharge = await this.database.client.paymentExtraCharge.findUnique({
            where: { id: attempt.extraChargeId },
          });
          if (extraCharge?.status === 'processing') {
            await this.executeExtraChargeDebit(payment, extraCharge, attempt);
          }
        } else if (payment.status === 'processing') {
          await this.executeDebit(payment, attempt);
        }
      } catch { this.logger.warn(`Point reconciliation deferred for ${attempt.id}`); }
    }
    return attempts.length;
  }

  async collectDueCommissions(limit = 20): Promise<number> {
    const now = new Date();
    const due = await this.database.client.commissionReceivable.findMany({
      where: { status: { in: ['due', 'partially_collected'] }, nextRetryAt: { lte: now } },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { paymentId: true },
    });
    for (const { paymentId } of due) {
      const claimed = await this.database.client.commissionReceivable.updateMany({
        where: { paymentId, status: { in: ['due', 'partially_collected'] }, nextRetryAt: { lte: now } },
        data: { nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      if (!claimed.count) continue;
      try { await this.collectCommission(paymentId); } catch { this.logger.warn(`Commission reconciliation deferred for ${paymentId}`); }
    }
    return due.length;
  }
}
