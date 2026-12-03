import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Payment, PaymentSettlement } from '@prisma/payment-client';
import {
  OrderEligibilityClient,
  type SettlementReleaseResult,
} from '../common/clients/order-eligibility.client.js';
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

type FlushClaimReleaseResult =
  | { state: 'none' }
  | { state: 'deferred' }
  | { state: 'cleared'; outcome?: SettlementReleaseResult['outcome'] };

function parsePositiveBigInt(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  return BigInt(value);
}

function buildDurableReleaseData(
  claimId: string | null,
  settled = false,
  settledAt?: Date,
): Record<string, unknown> {
  if (!claimId) {
    return { orderClaimId: null };
  }
  return {
    orderClaimId: null,
    pendingReleaseClaimId: claimId,
    pendingReleaseSettled: settled,
    pendingReleaseSettledAt: settled ? (settledAt ?? new Date()) : null,
  };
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
        },
        OR: [
          {
            // Durable release/settled ACK retry: scan regardless of settlement status,
            // disputeFrozenAt, or payment.status (including cancelled/settled/frozen/refunded).
            pendingReleaseClaimId: { not: null },
          },
          {
            // Recover any stranded orderClaimId left on cancelled/frozen/refunded rows.
            orderClaimId: { not: null },
          },
          {
            status: 'pending',
            releaseAt: { lte: now },
            disputeFrozenAt: null,
            payment: {
              status: { in: ['succeeded', 'partially_refunded'] },
            },
          },
          {
            // Always reconcile processing rows regardless of disputeFrozenAt or releaseAt so
            // unknown/committed Wallet operations resolve and are never frozen forever (PR #116 P2).
            status: 'processing',
            payment: {
              status: { in: ['succeeded', 'partially_refunded'] },
            },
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

      let activeRow = row;
      if (activeRow.pendingReleaseClaimId) {
        const flushed = await this.flushPendingClaimRelease(activeRow, now);
        if (flushed.state === 'deferred') continue;
        const refreshed = (await this.database.client.paymentSettlement.findUnique({
          where: { id: activeRow.id },
          include: { payment: true },
        })) as SettlementRowWithPayment | null;
        if (!refreshed) continue;
        activeRow = refreshed;
      }

      if (activeRow.status === 'processing') {
        const result = await this.reconcileProcessingRow(activeRow, now);
        if (result === 'settled') {
          settledCount += 1;
        } else if (result === 'ready_pending') {
          const refreshed = (await this.database.client.paymentSettlement.findUnique({
            where: { id: activeRow.id },
            include: { payment: true },
          })) as SettlementRowWithPayment | null;
          if (
            refreshed &&
            refreshed.status === 'pending' &&
            !refreshed.pendingReleaseClaimId
          ) {
            if (await this.processPendingRow(refreshed, now)) {
              settledCount += 1;
            }
          }
        }
        continue;
      }

      if (
        activeRow.status !== 'pending' ||
        activeRow.payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(activeRow.payment.status)
      ) {
        if (activeRow.orderClaimId) {
          await this.stageAndFlushOrphanClaimRelease(activeRow, now);
        }
        continue;
      }

      if (await this.processPendingRow(activeRow, now)) {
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
    const { settlementRow } = await this.finalizeSettled(
      row.paymentId,
      row.id,
      payload.transferId,
      committedSnapshot,
      now,
      row.orderClaimId ?? operationId,
    );
    if (settlementRow?.pendingReleaseClaimId) {
      await this.flushPendingClaimRelease(settlementRow, now);
    }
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
      const priorClaimId =
        settlement.orderClaimId ?? settlement.pendingReleaseClaimId ?? null;

      if (netGross <= 0n) {
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            failureReason: 'Order payment fully refunded before settlement disbursement',
            disbursementOperationId: null,
            disbursementDispatchedAt: null,
            ...buildDurableReleaseData(priorClaimId, false),
            ...(priorClaimId ? { nextRetryAt: now } : {}),
          },
        });
        return {
          action: 'cancelled' as const,
          updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        };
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

      // Safe to return to pending because Wallet confirmed non-commit/fence.
      // Preserves disputeFrozenAt & releaseAt and keeps durable pendingReleaseClaimId until Order ACK.
      const updatedSettlement = await tx.paymentSettlement.update({
        where: { id: settlement.id },
        data: {
          status: 'pending',
          grossAmount: netGross,
          platformFee,
          workerEarning,
          disbursementOperationId: null,
          disbursementDispatchedAt: null,
          ...buildDurableReleaseData(priorClaimId, false),
          failureReason: null,
          nextRetryAt: isReadyForPendingDispatch
            ? now
            : new Date(now.getTime() + 30_000),
        },
      });

      return {
        action: 'returned_to_pending' as const,
        updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        readyNow: isReadyForPendingDispatch,
      };
    });

    if (recovery.action === 'noop') return 'deferred';

    if (recovery.updatedRow.pendingReleaseClaimId) {
      const flushed = await this.flushPendingClaimRelease(recovery.updatedRow, now);
      if (flushed.state === 'deferred') {
        this.logger.warn(
          `Settlement ${row.id} transitioned from processing to ${recovery.action}, but Order claim release outcome is unknown; deferring dispatch with persisted pendingReleaseClaimId`,
        );
        return 'deferred';
      }
      if (flushed.state === 'cleared' && flushed.outcome === 'already_settled') {
        return 'deferred';
      }
    }

    return recovery.action === 'returned_to_pending' && recovery.readyNow
      ? 'ready_pending'
      : 'deferred';
  }

  /**
   * Processes a `pending` settlement row through the Order-authoritative claim protocol (HG-99 PR #116 #03 & P1 #08).
   */
  private async processPendingRow(
    row: SettlementRowWithPayment,
    now: Date,
  ): Promise<boolean> {
    if (row.pendingReleaseClaimId) {
      const flushed = await this.flushPendingClaimRelease(row, now);
      if (flushed.state === 'deferred') return false;
      const refreshed = (await this.database.client.paymentSettlement.findUnique({
        where: { id: row.id },
        include: { payment: true },
      })) as SettlementRowWithPayment | null;
      if (!refreshed || refreshed.status !== 'pending') return false;
      row = refreshed;
    }

    // Clean up orphaned Order claim durably if row became frozen or unready before Wallet dispatch.
    if (
      row.orderClaimId &&
      (row.disputeFrozenAt !== null ||
        row.releaseAt === null ||
        row.releaseAt > now)
    ) {
      await this.stageAndFlushOrphanClaimRelease(row, now);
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
        Boolean(settlement.pendingReleaseClaimId) ||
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
        const orphanClaimId =
          settlement.orderClaimId ?? settlement.pendingReleaseClaimId ?? null;
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            ...buildDurableReleaseData(orphanClaimId, false),
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        });
        return {
          kind: 'release_orphan' as const,
          updatedRow: orphanClaimId
            ? ({ ...updatedSettlement, payment } as SettlementRowWithPayment)
            : null,
        };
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
        const orphanClaimId =
          settlement.orderClaimId ?? settlement.pendingReleaseClaimId ?? null;
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            ...buildDurableReleaseData(orphanClaimId, false),
            ...(orphanClaimId ? { nextRetryAt: now } : {}),
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        });
        return {
          kind: 'release_orphan' as const,
          updatedRow: orphanClaimId
            ? ({ ...updatedSettlement, payment } as SettlementRowWithPayment)
            : null,
        };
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
      if (claimPrep.updatedRow?.pendingReleaseClaimId) {
        await this.flushPendingClaimRelease(claimPrep.updatedRow, now);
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
            null,
            true,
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
        settlement.orderClaimId !== claimPrep.claimId
      ) {
        return { kind: 'noop' as const };
      }
      if (
        settlement.disputeFrozenAt !== null ||
        payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(payment.status)
      ) {
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: buildDurableReleaseData(claimPrep.claimId, false),
        });
        return {
          kind: 'abort_release' as const,
          updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        };
      }

      const activeRefundCount = await tx.refund.count({
        where: {
          paymentId: payment.id,
          status: { in: ['pending', 'processing', 'needs_review'] },
        },
      });
      if (activeRefundCount > 0) {
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            ...buildDurableReleaseData(claimPrep.claimId, false),
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        });
        return {
          kind: 'abort_release' as const,
          updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        };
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
        const updatedSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'cancelled',
            ...buildDurableReleaseData(claimPrep.claimId, false),
            nextRetryAt: now,
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        });
        return {
          kind: 'abort_release' as const,
          updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        };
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

    if (prepared.kind === 'noop') {
      return false;
    }
    if (prepared.kind === 'abort_release') {
      await this.flushPendingClaimRelease(prepared.updatedRow, now);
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
      const { settlementRow } = await this.finalizeSettled(
        prepared.payment.id,
        prepared.settlement.id,
        walletRes.data.transferId,
        committedSnapshot,
        now,
        prepared.claimId,
      );
      if (settlementRow?.pendingReleaseClaimId) {
        await this.flushPendingClaimRelease(settlementRow, now);
      }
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
    fallbackClaimId?: string | null,
    skipOrderAck = false,
  ): Promise<{ settledAt: Date; settlementRow: SettlementRowWithPayment | null }> {
    let resolvedSettledAt = now;
    let updatedRow: SettlementRowWithPayment | null = null;
    await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const currentPayment = await tx.payment.findUnique({
        where: { id: paymentId },
      });
      const currentSettlement = await tx.paymentSettlement.findUnique({
        where: { id: settlementId },
      });
      if (!currentPayment || !currentSettlement) {
        return;
      }
      if (currentSettlement.status === 'settled') {
        if (currentSettlement.settledAt) {
          resolvedSettledAt = currentSettlement.settledAt;
        }
        updatedRow = { ...currentSettlement, payment: currentPayment };
        return;
      }
      const settledAt = new Date();
      resolvedSettledAt = settledAt;
      const claimToAck = skipOrderAck
        ? null
        : (currentSettlement.orderClaimId ??
          currentSettlement.pendingReleaseClaimId ??
          fallbackClaimId ??
          null);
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
          ...buildDurableReleaseData(claimToAck, true, settledAt),
        },
      });
      await this.outbox.enqueue(
        tx,
        paymentSettledEvent(currentPayment, { ...settled, settledAt }),
      );
      updatedRow = { ...settled, payment: currentPayment };
    });
    return { settledAt: resolvedSettledAt, settlementRow: updatedRow };
  }

  private async stageAndFlushOrphanClaimRelease(
    row: SettlementRowWithPayment,
    now: Date,
  ): Promise<FlushClaimReleaseResult> {
    const staged = await this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${row.paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      if (!payment || !settlement) return null;

      if (settlement.pendingReleaseClaimId) {
        return { ...settlement, payment } as SettlementRowWithPayment;
      }

      const isUnreadyOrTerminal =
        settlement.status === 'cancelled' ||
        payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(payment.status) ||
        (settlement.status === 'pending' &&
          (settlement.disputeFrozenAt !== null ||
            settlement.releaseAt === null ||
            settlement.releaseAt > now));

      if (!isUnreadyOrTerminal || !settlement.orderClaimId) {
        return null;
      }

      const updated = await tx.paymentSettlement.update({
        where: { id: settlement.id },
        data: buildDurableReleaseData(settlement.orderClaimId, false),
      });
      return { ...updated, payment } as SettlementRowWithPayment;
    });

    if (!staged) return { state: 'none' };
    return this.flushPendingClaimRelease(staged, now);
  }

  private async deferClaimReleaseRetry(
    settlementId: string,
    pendingReleaseClaimId: string,
    now: Date,
  ): Promise<void> {
    await this.database.client.paymentSettlement.updateMany({
      where: {
        id: settlementId,
        pendingReleaseClaimId,
      },
      data: {
        nextRetryAt: new Date(now.getTime() + 30_000),
      },
    });
  }

  /**
   * Flushes a durable `pendingReleaseClaimId` to Order and clears it ONLY after receiving
   * a terminal ACK (`released`, `settled`, `already_settled`, or `claim_mismatch`) (PR #116 P1 #08).
   */
  private async flushPendingClaimRelease(
    row: SettlementRowWithPayment,
    now: Date,
  ): Promise<FlushClaimReleaseResult> {
    const claimId = row.pendingReleaseClaimId;
    if (!claimId) return { state: 'none' };
    if (typeof this.orders.releaseSettlementClaim !== 'function') {
      return { state: 'none' };
    }

    const settled = Boolean(row.pendingReleaseSettled);
    let rel: SettlementReleaseResult;
    try {
      rel = await this.orders.releaseSettlementClaim(row.payment.orderId, {
        claimId,
        settled,
        ...(row.pendingReleaseSettledAt
          ? { settledAt: row.pendingReleaseSettledAt.toISOString() }
          : {}),
      });
    } catch (error) {
      this.logger.warn(
        `Durable Order settlement claim update (${settled ? 'settled' : 'released'}) failed for ${row.id}; retaining pendingReleaseClaimId=${claimId}: ${
          error instanceof Error ? error.name : 'unknown'
        }`,
      );
      await this.deferClaimReleaseRetry(row.id, claimId, now);
      return { state: 'deferred' };
    }

    if (rel.outcome === 'unknown') {
      this.logger.warn(
        `Durable Order settlement claim update (${settled ? 'settled' : 'released'}) returned unknown for ${row.id}; retaining pendingReleaseClaimId=${claimId}`,
      );
      await this.deferClaimReleaseRetry(row.id, claimId, now);
      return { state: 'deferred' };
    }

    if (rel.outcome === 'already_settled' && !settled) {
      this.logger.warn(
        `Order reported already_settled while Payment attempted release (settled=false) for ${row.id}, claimId=${claimId}`,
      );
    }

    await this.database.client.paymentSettlement.updateMany({
      where: {
        id: row.id,
        pendingReleaseClaimId: claimId,
      },
      data: {
        pendingReleaseClaimId: null,
        pendingReleaseSettled: null,
        pendingReleaseSettledAt: null,
      },
    });
    return { state: 'cleared', outcome: rel.outcome };
  }
}
