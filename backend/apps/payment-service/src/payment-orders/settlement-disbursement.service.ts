import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Payment, PaymentSettlement } from '@prisma/payment-client';
import { OrderEligibilityClient } from '../common/clients/order-eligibility.client.js';
import { WalletClient, type WalletCallResult } from '../common/clients/wallet.client.js';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import {
  calculateAllocation,
  formatCommissionRate,
} from '../common/money/payment-money.js';
import { paymentSettledEvent } from '../common/outbox/payment-events.js';
import { PaymentOutboxService } from '../common/outbox/payment-outbox.service.js';

interface PayoutSnapshot {
  grossAmount: bigint;
  platformFee: bigint;
  workerEarning: bigint;
}

type SettlementRowWithPayment = PaymentSettlement & { payment: Payment };

function parsePositiveBigInt(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  return BigInt(value);
}

@Injectable()
export class SettlementDisbursementService {
  private readonly logger = new Logger(SettlementDisbursementService.name);

  constructor(
    private readonly database: PaymentPrismaService,
    private readonly orders: OrderEligibilityClient,
    private readonly wallet: WalletClient,
    private readonly outbox: PaymentOutboxService,
  ) {}

  async processDueSettlements(limit = 20, now = new Date()): Promise<number> {
    const due = (await this.database.client.paymentSettlement.findMany({
      where: {
        nextRetryAt: { lte: now },
        payment: {
          method: 'point',
          status: { in: ['succeeded', 'partially_refunded'] },
        },
        OR: [
          {
            status: 'pending',
            releaseAt: { lte: now },
            disputeFrozenAt: null,
          },
          {
            // Clean up any orphaned Order claim on pending rows that became frozen/unready before Wallet dispatch.
            status: 'pending',
            orderClaimId: { not: null },
          },
          {
            // Always reconcile processing rows regardless of disputeFrozenAt or releaseAt so
            // unknown/committed Wallet operations resolve and are never frozen forever (PR #116 P2).
            status: 'processing',
          },
        ],
      },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: { payment: true },
    })) as SettlementRowWithPayment[];

    let settledCount = 0;

    for (const row of due) {
      const claimed = await this.database.client.paymentSettlement.updateMany({
        where: {
          id: row.id,
          status: row.status,
          nextRetryAt: { lte: now },
        },
        data: { nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      if (claimed.count === 0) continue;

      if (row.status === 'processing') {
        const result = await this.reconcileProcessingRow(row, now);
        if (result === 'settled') {
          settledCount += 1;
        } else if (result === 'ready_pending') {
          const refreshed = (await this.database.client.paymentSettlement.findUnique({
            where: { id: row.id },
            include: { payment: true },
          })) as SettlementRowWithPayment | null;
          if (refreshed && refreshed.status === 'pending') {
            if (await this.processPendingRow(refreshed, now)) {
              settledCount += 1;
            }
          }
        }
        continue;
      }

      if (await this.processPendingRow(row, now)) {
        settledCount += 1;
      }
    }

    return settledCount;
  }

  private resolveOperationId(row: {
    paymentId: string;
    disbursementOperationId?: string | null;
    disbursementAttemptNo?: number | null;
  }): string {
    if (row.disbursementOperationId) return row.disbursementOperationId;
    if ((row.disbursementAttemptNo ?? 0) > 0) {
      return `settlement:${row.paymentId}:${row.disbursementAttemptNo}`;
    }
    return `settlement:${row.paymentId}`;
  }

  private async tryFinalizeCommittedWalletResult(
    row: SettlementRowWithPayment,
    operationId: string,
    payload: { transferId?: unknown; kind?: unknown; amount?: unknown },
    now: Date,
  ): Promise<boolean> {
    if (
      (payload.kind !== undefined && payload.kind !== 'settlement') ||
      typeof payload.transferId !== 'string' ||
      !isUUID(payload.transferId)
    ) {
      return false;
    }
    const committedSnapshot = this.resolveCommittedSnapshot(row, payload.amount);
    const settledAt = await this.finalizeSettled(
      row.paymentId,
      row.id,
      payload.transferId,
      committedSnapshot,
      now,
    );
    await this.releaseOrderClaimBestEffort(
      row.payment.orderId,
      row.orderClaimId ?? operationId,
      true,
      settledAt,
    );
    return true;
  }

  /**
   * Reconciles a `processing` settlement row by querying Wallet FIRST and performing an
   * atomic Wallet cancellation fence on `missing` before any recalculation, unfreeze,
   * or claim release (HG-99 PR #116 P2 #04/#05 & P1 #07).
   */
  private async reconcileProcessingRow(
    row: SettlementRowWithPayment,
    now: Date,
  ): Promise<'settled' | 'ready_pending' | 'deferred'> {
    const operationId = this.resolveOperationId(row);
    const lookup = await this.wallet.getOperation(operationId);

    if (lookup.outcome === 'ok') {
      const data = lookup.data;
      if (
        data.status === 'completed' &&
        (await this.tryFinalizeCommittedWalletResult(row, operationId, data, now))
      ) {
        return 'settled';
      }

      if (data.status !== 'failed' && data.status !== 'cancelled') {
        // Still non-terminal on Wallet; preserve immutable snapshot and retry later.
        this.logger.warn(
          `Settlement ${row.id} operation ${operationId} is still '${data.status}' on Wallet; staying processing`,
        );
        return 'deferred';
      }
    } else if (lookup.outcome === 'missing') {
      // Wallet 404 (missing) does NOT prove an in-flight disbursement won't commit late.
      // Execute atomic Wallet-side cancellation fence before resetting snapshot or releasing claim.
      if (
        typeof this.wallet.cancelSettlementOperation !== 'function' ||
        row.grossAmount <= 0n
      ) {
        this.logger.warn(
          `Settlement ${row.id} Wallet lookup for ${operationId} returned missing, but Wallet fence cannot run; preserving immutable processing snapshot`,
        );
        return 'deferred';
      }

      const fence = await this.wallet.cancelSettlementOperation({
        paymentId: row.paymentId,
        operationId,
        grossAmount: row.grossAmount.toString(),
        reason:
          'Fence uncertain settlement disbursement after missing Wallet lookup before recovery',
        failureCode: 'CANCELLED_FOR_RECOVERY',
      });

      if (fence.outcome !== 'ok') {
        this.logger.warn(
          `Settlement ${row.id} Wallet fence for ${operationId} returned ${fence.outcome}; preserving immutable processing snapshot and Order claim`,
        );
        return 'deferred';
      }

      if (fence.data.outcome === 'already_completed') {
        if (
          await this.tryFinalizeCommittedWalletResult(
            row,
            operationId,
            fence.data,
            now,
          )
        ) {
          return 'settled';
        }
        this.logger.warn(
          `Settlement ${row.id} Wallet fence returned already_completed without verified transferId; staying processing`,
        );
        return 'deferred';
      }

      if (
        fence.data.outcome !== 'cancelled' ||
        fence.data.operationId !== operationId ||
        (fence.data.kind !== undefined && fence.data.kind !== 'settlement') ||
        fence.data.status !== 'failed'
      ) {
        this.logger.warn(
          `Settlement ${row.id} Wallet fence returned unverified outcome; preserving immutable processing snapshot`,
        );
        return 'deferred';
      }
    } else {
      // Wallet unreachable/5xx or non-404 error: outcome unknown. NEVER mutate snapshot or release claim.
      this.logger.warn(
        `Settlement ${row.id} Wallet lookup for ${operationId} returned ${lookup.outcome}; preserving immutable processing snapshot`,
      );
      return 'deferred';
    }

    // Wallet confirmed operation did NOT commit (`missing` / `failed` / `cancelled`).
    // Now inspect current Payment/Refund/Freeze state under row lock to safely recover.
    const recovery = await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${row.paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      if (!payment || !settlement || settlement.status !== 'processing') {
        return { action: 'noop' as const };
      }

      const activeRefundCount = await tx.refund.count({
        where: {
          paymentId: payment.id,
          status: { in: ['pending', 'processing', 'needs_review'] },
        },
      });
      const completedRefunds = await tx.refund.aggregate({
        where: {
          paymentId: payment.id,
          status: 'completed',
          isExtraCostCompensation: false,
        },
        _sum: { amountVnd: true },
      });
      const refundedTotal = completedRefunds._sum.amountVnd ?? 0n;
      const netGross = payment.amount - refundedTotal;
      const priorClaimId = settlement.orderClaimId ?? null;

      if (netGross <= 0n) {
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            failureReason: 'Order payment fully refunded before settlement disbursement',
            disbursementOperationId: null,
            disbursementDispatchedAt: null,
            orderClaimId: null,
          },
        });
        return { action: 'cancelled' as const, priorClaimId };
      }

      const isReadyForPendingDispatch =
        payment.method === 'point' &&
        ['succeeded', 'partially_refunded'].includes(payment.status) &&
        settlement.disputeFrozenAt === null &&
        settlement.releaseAt !== null &&
        settlement.releaseAt <= now &&
        activeRefundCount === 0;

      const { platformFee, workerEarning } = calculateAllocation(
        netGross,
        formatCommissionRate(payment.commissionRatePercent),
      );

      // Safe to return to pending because Wallet confirmed non-commit.
      // Preserves disputeFrozenAt & releaseAt (rework sets releaseAt=null; warranty sets new releaseAt).
      await tx.paymentSettlement.update({
        where: { id: settlement.id },
        data: {
          status: 'pending',
          grossAmount: netGross,
          platformFee,
          workerEarning,
          disbursementOperationId: null,
          disbursementDispatchedAt: null,
          orderClaimId: null,
          failureReason: null,
          nextRetryAt: isReadyForPendingDispatch
            ? now
            : new Date(now.getTime() + 30_000),
        },
      });

      return {
        action: 'returned_to_pending' as const,
        priorClaimId,
        readyNow: isReadyForPendingDispatch,
      };
    });

    if (recovery.action === 'noop') return 'deferred';

    if (recovery.priorClaimId) {
      const released = await this.orders.releaseSettlementClaim(
        row.payment.orderId,
        { claimId: recovery.priorClaimId, settled: false },
      );
      if (released.outcome === 'unknown') {
        this.logger.warn(
          `Settlement ${row.id} returned from processing to pending, but Order claim release outcome is unknown; deferring dispatch`,
        );
        return 'deferred';
      }
      if (released.outcome === 'already_settled') {
        return 'deferred';
      }
    }

    return recovery.action === 'returned_to_pending' && recovery.readyNow
      ? 'ready_pending'
      : 'deferred';
  }

  /**
   * Processes a `pending` settlement row through the Order-authoritative claim protocol (HG-99 PR #116 #03).
   */
  private async processPendingRow(
    row: SettlementRowWithPayment,
    now: Date,
  ): Promise<boolean> {
    // Clean up orphaned Order claim if row became frozen or unready before Wallet dispatch.
    if (
      row.orderClaimId &&
      (row.disputeFrozenAt !== null ||
        row.releaseAt === null ||
        row.releaseAt > now)
    ) {
      const rel = await this.orders.releaseSettlementClaim(row.payment.orderId, {
        claimId: row.orderClaimId,
        settled: false,
      });
      if (rel.outcome === 'released' || rel.outcome === 'claim_mismatch') {
        await this.database.client.paymentSettlement.updateMany({
          where: {
            id: row.id,
            status: 'pending',
            orderClaimId: row.orderClaimId,
          },
          data: { orderClaimId: null },
        });
      }
      return false;
    }

    if (
      row.disputeFrozenAt !== null ||
      row.releaseAt === null ||
      row.releaseAt > now
    ) {
      return false;
    }

    // Step 1: Pre-check refunds and persist deterministic claimId BEFORE calling Order
    // so a timeout on settlement-claim retries idempotently with the exact same claimId.
    const claimPrep = await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${row.paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      if (
        !payment ||
        !settlement ||
        settlement.status !== 'pending' ||
        settlement.disputeFrozenAt !== null ||
        settlement.releaseAt === null ||
        settlement.releaseAt > now ||
        payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(payment.status)
      ) {
        return { kind: 'skip' as const };
      }

      const activeRefundCount = await tx.refund.count({
        where: {
          paymentId: payment.id,
          status: { in: ['pending', 'processing', 'needs_review'] },
        },
      });
      if (activeRefundCount > 0) {
        const orphanClaimId = settlement.orderClaimId ?? null;
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            orderClaimId: null,
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        });
        return { kind: 'release_orphan' as const, claimId: orphanClaimId };
      }

      const completedRefunds = await tx.refund.aggregate({
        where: {
          paymentId: payment.id,
          status: 'completed',
          isExtraCostCompensation: false,
        },
        _sum: { amountVnd: true },
      });
      const refundedTotal = completedRefunds._sum.amountVnd ?? 0n;
      const netGross = payment.amount - refundedTotal;
      if (netGross <= 0n) {
        const orphanClaimId = settlement.orderClaimId ?? null;
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            orderClaimId: null,
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        });
        return { kind: 'release_orphan' as const, claimId: orphanClaimId };
      }

      const claimId =
        settlement.orderClaimId ??
        `settlement-claim:${payment.id}:${(settlement.disbursementAttemptNo ?? 0) + 1}`;

      if (settlement.orderClaimId !== claimId) {
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: { orderClaimId: claimId },
        });
      }

      return { kind: 'ready' as const, payment, claimId };
    });

    if (claimPrep.kind === 'skip') return false;
    if (claimPrep.kind === 'release_orphan') {
      if (claimPrep.claimId) {
        await this.releaseOrderClaimBestEffort(
          row.payment.orderId,
          claimPrep.claimId,
          false,
        );
      }
      return false;
    }

    // Step 2: Acquire authoritative settlement claim at Order Service (serializes with dispute()).
    const claimRes = await this.orders.claimSettlement(claimPrep.payment.orderId, {
      paymentId: claimPrep.payment.id,
      claimId: claimPrep.claimId,
    });

    if (claimRes.outcome === 'unknown') {
      // Keep orderClaimId persisted on pending row so next sweep retries with the exact same claimId.
      this.logger.warn(
        `Settlement ${row.id} deferred because Order settlement-claim outcome is unknown: ${claimRes.message}`,
      );
      return false;
    }

    if (claimRes.outcome === 'already_settled') {
      // Order already considers this settled — verify Wallet immediately and finalize if committed.
      const candidateOperationIds = [
        this.resolveOperationId({
          paymentId: claimPrep.payment.id,
          disbursementOperationId: row.disbursementOperationId,
          disbursementAttemptNo: row.disbursementAttemptNo,
        }),
        ...(row.disbursementOperationId === null && row.disbursementAttemptNo > 0
          ? [`settlement:${claimPrep.payment.id}`]
          : []),
      ];
      for (const candidateOperationId of candidateOperationIds) {
        const lookup = await this.wallet.getOperation(candidateOperationId);
        if (
          lookup.outcome === 'ok' &&
          lookup.data.status === 'completed' &&
          (lookup.data.kind === undefined || lookup.data.kind === 'settlement') &&
          typeof lookup.data.transferId === 'string' &&
          isUUID(lookup.data.transferId)
        ) {
          const snapshot = this.resolveCommittedSnapshot(row, lookup.data.amount);
          await this.finalizeSettled(
            claimPrep.payment.id,
            row.id,
            lookup.data.transferId,
            snapshot,
            now,
          );
          return true;
        }
      }
      this.logger.warn(
        `Order reported settlement already_settled for ${row.id}, but Wallet operation ${candidateOperationIds[0]} is not completed yet`,
      );
      return false;
    }

    if (claimRes.outcome === 'denied') {
      if (claimRes.hasOpenDispute || claimRes.denyCode === 'DISPUTE_ACTIVE') {
        await this.database.client.paymentSettlement.updateMany({
          where: { id: row.id, status: 'pending' },
          data: { disputeFrozenAt: now, orderClaimId: null },
        });
        return false;
      }
      if (claimRes.denyCode === 'NOT_ELIGIBLE') {
        const syncedReleaseAt =
          claimRes.settlementEligibleAt &&
          (!row.releaseAt || claimRes.settlementEligibleAt > row.releaseAt)
            ? claimRes.settlementEligibleAt
            : row.releaseAt;
        await this.database.client.paymentSettlement.updateMany({
          where: { id: row.id, status: 'pending' },
          data: {
            releaseAt: syncedReleaseAt,
            orderClaimId: null,
            nextRetryAt: new Date(now.getTime() + 60_000),
          },
        });
        return false;
      }
      // CLAIM_CONFLICT: defer without clearing another worker's claim if ours differs.
      await this.database.client.paymentSettlement.updateMany({
        where: { id: row.id, status: 'pending', orderClaimId: claimPrep.claimId },
        data: { orderClaimId: null, nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      return false;
    }

    // Step 3: Order granted the claim -> persist immutable payout snapshot and transition pending -> processing.
    const prepared = await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${row.paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      if (
        !payment ||
        !settlement ||
        settlement.status !== 'pending' ||
        settlement.disputeFrozenAt !== null ||
        settlement.orderClaimId !== claimPrep.claimId ||
        payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(payment.status)
      ) {
        return { kind: 'abort_release' as const };
      }

      const activeRefundCount = await tx.refund.count({
        where: {
          paymentId: payment.id,
          status: { in: ['pending', 'processing', 'needs_review'] },
        },
      });
      if (activeRefundCount > 0) {
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            orderClaimId: null,
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        });
        return { kind: 'abort_release' as const };
      }

      const completedRefunds = await tx.refund.aggregate({
        where: {
          paymentId: payment.id,
          status: 'completed',
          isExtraCostCompensation: false,
        },
        _sum: { amountVnd: true },
      });
      const refundedTotal = completedRefunds._sum.amountVnd ?? 0n;
      const netGross = payment.amount - refundedTotal;

      if (netGross <= 0n) {
        // Keep grossAmount > 0 to satisfy payment_settlements_allocation_check.
        await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            orderClaimId: null,
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        });
        return { kind: 'abort_release' as const };
      }

      const { platformFee, workerEarning } = calculateAllocation(
        netGross,
        formatCommissionRate(payment.commissionRatePercent),
      );
      const nextAttemptNo = (settlement.disbursementAttemptNo ?? 0) + 1;
      const operationId = `settlement:${payment.id}:${nextAttemptNo}`;

      const processingSettlement = await tx.paymentSettlement.update({
        where: { id: settlement.id },
        data: {
          status: 'processing',
          grossAmount: netGross,
          platformFee,
          workerEarning,
          disbursementOperationId: operationId,
          disbursementAttemptNo: nextAttemptNo,
          disbursementDispatchedAt: now,
          orderClaimId: claimPrep.claimId,
          failureReason: null,
        },
      });

      return {
        kind: 'dispatched' as const,
        payment,
        settlement: processingSettlement,
        operationId,
        attemptNo: nextAttemptNo,
        claimId: claimPrep.claimId,
        snapshot: { grossAmount: netGross, platformFee, workerEarning },
      };
    });

    if (prepared.kind === 'abort_release') {
      await this.releaseOrderClaimBestEffort(
        claimPrep.payment.orderId,
        claimPrep.claimId,
        false,
      );
      return false;
    }

    // Step 4: Disburse via Wallet using the persisted immutable snapshot.
    let walletRes: WalletCallResult<Record<string, unknown>> =
      await this.wallet.disburseSettlement({
        paymentId: prepared.payment.id,
        attemptNo: prepared.attemptNo,
        workerUserId: prepared.payment.workerUserId,
        grossAmount: prepared.snapshot.grossAmount.toString(),
        workerEarning: prepared.snapshot.workerEarning.toString(),
        platformFee: prepared.snapshot.platformFee.toString(),
      });

    if (walletRes.outcome === 'unknown') {
      const lookup = await this.wallet.getOperation(prepared.operationId);
      if (lookup.outcome === 'ok') {
        walletRes = {
          outcome: 'ok',
          status: lookup.status,
          data: { ...lookup.data },
        };
      }
    }

    if (
      walletRes.outcome === 'ok' &&
      walletRes.data.status === 'completed' &&
      typeof walletRes.data.transferId === 'string' &&
      isUUID(walletRes.data.transferId)
    ) {
      const committedSnapshot = this.resolveCommittedSnapshot(
        {
          ...prepared.settlement,
          payment: prepared.payment,
        },
        walletRes.data.amount,
      );
      const settledAt = await this.finalizeSettled(
        prepared.payment.id,
        prepared.settlement.id,
        walletRes.data.transferId,
        committedSnapshot,
        now,
      );
      await this.releaseOrderClaimBestEffort(
        prepared.payment.orderId,
        prepared.claimId,
        true,
        settledAt,
      );
      return true;
    }

    if (walletRes.outcome === 'rejected') {
      await this.database.client.paymentSettlement.updateMany({
        where: { id: prepared.settlement.id, status: 'processing' },
        data: {
          failureReason: walletRes.message.slice(0, 255),
          nextRetryAt: new Date(now.getTime() + 60_000),
        },
      });
      this.logger.warn(
        `Settlement ${prepared.settlement.id} rejected by Wallet (${walletRes.status}): ${walletRes.message}`,
      );
      return false;
    }

    this.logger.warn(
      `Settlement ${prepared.settlement.id} outcome unknown; stays processing for Wallet lookup reconciliation`,
    );
    return false;
  }

  private resolveCommittedSnapshot(
    row: SettlementRowWithPayment,
    walletAmountRaw: unknown,
  ): PayoutSnapshot {
    const walletGross = parsePositiveBigInt(walletAmountRaw);
    if (walletGross !== null && walletGross !== row.grossAmount) {
      const { platformFee, workerEarning } = calculateAllocation(
        walletGross,
        formatCommissionRate(row.payment.commissionRatePercent),
      );
      return {
        grossAmount: walletGross,
        platformFee,
        workerEarning,
      };
    }
    return {
      grossAmount: row.grossAmount,
      platformFee: row.platformFee,
      workerEarning: row.workerEarning,
    };
  }

  private async finalizeSettled(
    paymentId: string,
    settlementId: string,
    transferId: string,
    snapshot: PayoutSnapshot,
    now: Date,
  ): Promise<Date> {
    let resolvedSettledAt = now;
    await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const currentPayment = await tx.payment.findUnique({
        where: { id: paymentId },
      });
      const currentSettlement = await tx.paymentSettlement.findUnique({
        where: { id: settlementId },
      });
      if (
        !currentPayment ||
        !currentSettlement ||
        currentSettlement.status === 'settled'
      ) {
        if (currentSettlement?.settledAt) {
          resolvedSettledAt = currentSettlement.settledAt;
        }
        return;
      }
      const settledAt = new Date();
      resolvedSettledAt = settledAt;
      const settled = await tx.paymentSettlement.update({
        where: { id: currentSettlement.id },
        data: {
          status: 'settled',
          grossAmount: snapshot.grossAmount,
          platformFee: snapshot.platformFee,
          workerEarning: snapshot.workerEarning,
          walletTransferId: transferId,
          settledAt,
          disputeFrozenAt: null,
          failureReason: null,
        },
      });
      await this.outbox.enqueue(
        tx,
        paymentSettledEvent(currentPayment, { ...settled, settledAt }),
      );
    });
    return resolvedSettledAt;
  }

  private async releaseOrderClaimBestEffort(
    orderId: string,
    claimId: string,
    settled: boolean,
    settledAt?: Date,
  ): Promise<void> {
    if (typeof this.orders.releaseSettlementClaim !== 'function') return;
    try {
      await this.orders.releaseSettlementClaim(orderId, {
        claimId,
        settled,
        ...(settledAt ? { settledAt: settledAt.toISOString() } : {}),
      });
    } catch (error) {
      this.logger.warn(
        `Best-effort Order settlement claim update (${settled ? 'settled' : 'released'}) deferred: ${
          error instanceof Error ? error.name : 'unknown'
        }`,
      );
    }
  }
}
