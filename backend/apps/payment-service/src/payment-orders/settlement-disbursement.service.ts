import { randomUUID } from 'node:crypto';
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
import { paymentSettledEvent, paymentInspectionResolvedEvent } from '../common/outbox/payment-events.js';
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

const SETTLEMENT_LEASE_MS = 30_000;

function parsePositiveBigInt(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  return BigInt(value);
}

function logicalNow(baseNow: Date, sweepStartedWallMs: number): Date {
  const elapsedMs = Math.max(0, Date.now() - sweepStartedWallMs);
  return elapsedMs === 0 ? baseNow : new Date(baseNow.getTime() + elapsedMs);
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
    const sweepStartedWallMs = Date.now();
    const due = (await this.database.client.paymentSettlement.findMany({
      where: {
        nextRetryAt: { lte: now },
        payment: {
          method: 'point',
        },
        AND: [
          {
            OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
          },
          {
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
        ],
      },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: { payment: true },
    })) as SettlementRowWithPayment[];

    let settledCount = 0;

    for (const row of due) {
      const workerToken = randomUUID();
      const acquiredLease = await this.acquireWorkerLease(row, workerToken, now);
      if (!acquiredLease) {
        continue;
      }

      try {
        let activeRow: SettlementRowWithPayment = {
          ...row,
          leaseToken: workerToken,
          leaseExpiresAt: acquiredLease.leaseExpiresAt,
          nextRetryAt: acquiredLease.leaseExpiresAt,
          leaseVersion: acquiredLease.leaseVersion,
        };
        if (activeRow.pendingReleaseClaimId) {
          const flushed = await this.flushPendingClaimRelease(
            activeRow,
            workerToken,
            now,
            sweepStartedWallMs,
          );
          if (flushed.state === 'deferred') continue;
          const refreshed = (await this.database.client.paymentSettlement.findUnique({
            where: { id: activeRow.id },
            include: { payment: true },
          })) as SettlementRowWithPayment | null;
          if (!refreshed || refreshed.leaseToken !== workerToken) continue;
          activeRow = refreshed;
        }

        if (activeRow.status === 'processing') {
          const result = await this.reconcileProcessingRow(
            activeRow,
            workerToken,
            now,
            sweepStartedWallMs,
          );
          if (result === 'settled') {
            settledCount += 1;
          } else if (result === 'ready_pending') {
            const refreshed = (await this.database.client.paymentSettlement.findUnique({
              where: { id: activeRow.id },
              include: { payment: true },
            })) as SettlementRowWithPayment | null;
            if (
              refreshed &&
              refreshed.leaseToken === workerToken &&
              refreshed.status === 'pending' &&
              !refreshed.pendingReleaseClaimId
            ) {
              if (
                await this.processPendingRow(
                  refreshed,
                  workerToken,
                  now,
                  sweepStartedWallMs,
                )
              ) {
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
            await this.stageAndFlushOrphanClaimRelease(
              activeRow,
              workerToken,
              now,
              sweepStartedWallMs,
            );
          }
          continue;
        }

        if (
          await this.processPendingRow(
            activeRow,
            workerToken,
            now,
            sweepStartedWallMs,
          )
        ) {
          settledCount += 1;
        }
      } finally {
        await this.releaseWorkerLease(row.id, workerToken);
      }
    }

    return settledCount;
  }

  private async acquireWorkerLease(
    row: SettlementRowWithPayment,
    workerToken: string,
    now: Date,
  ): Promise<{ leaseExpiresAt: Date; leaseVersion: number } | null> {
    const leaseExpiresAt = new Date(now.getTime() + SETTLEMENT_LEASE_MS);
    const currentVersion = typeof row.leaseVersion === 'number' ? row.leaseVersion : 0;
    const claimed = await this.database.client.paymentSettlement.updateMany({
      where: {
        id: row.id,
        status: row.status,
        nextRetryAt: { lte: now },
        ...(typeof row.leaseVersion === 'number'
          ? { leaseVersion: row.leaseVersion }
          : {}),
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
      },
      data: {
        nextRetryAt: leaseExpiresAt,
        leaseToken: workerToken,
        leaseExpiresAt,
        leaseVersion: { increment: 1 },
      },
    });
    if (claimed.count === 0) return null;
    return {
      leaseExpiresAt,
      leaseVersion: currentVersion + 1,
    };
  }

  private async lockPaymentAndSettlement(
    tx: { $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown> },
    paymentId: string,
    settlementId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "payment_service"."payment_settlements" WHERE id = ${settlementId}::uuid FOR UPDATE`;
  }

  private async updateSettlementOwned(
    tx: {
      paymentSettlement: {
        updateMany: (args: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => Promise<{ count: number }>;
        findUnique: (args: { where: { id: string } }) => Promise<PaymentSettlement | null>;
      };
    },
    settlement: PaymentSettlement,
    workerToken: string,
    extraWhere: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<PaymentSettlement | null> {
    const updated = await tx.paymentSettlement.updateMany({
      where: {
        id: settlement.id,
        leaseToken: workerToken,
        ...(typeof settlement.leaseVersion === 'number'
          ? { leaseVersion: settlement.leaseVersion }
          : {}),
        ...extraWhere,
      },
      data,
    });
    if (updated.count === 0) {
      return null;
    }
    return tx.paymentSettlement.findUnique({ where: { id: settlement.id } });
  }

  private async renewWorkerLease(
    settlementId: string,
    workerToken: string,
    currentNow: Date,
  ): Promise<boolean> {
    const renewed = await this.database.client.paymentSettlement.updateMany({
      where: {
        id: settlementId,
        leaseToken: workerToken,
        leaseExpiresAt: { gt: currentNow },
      },
      data: {
        leaseExpiresAt: new Date(currentNow.getTime() + SETTLEMENT_LEASE_MS),
      },
    });
    return renewed.count > 0;
  }

  private async releaseWorkerLease(
    settlementId: string,
    workerToken: string,
  ): Promise<void> {
    try {
      await this.database.client.paymentSettlement.updateMany({
        where: {
          id: settlementId,
          leaseToken: workerToken,
        },
        data: {
          leaseToken: null,
          leaseExpiresAt: null,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to release lease on settlement ${settlementId}: ${
          error instanceof Error ? error.name : 'unknown'
        }`,
      );
    }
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
    payload: { transferId?: unknown; kind?: unknown; amount?: unknown; operationId?: unknown },
    workerToken: string,
    now: Date,
    sweepStartedWallMs: number,
  ): Promise<boolean> {
    if (
      (payload.kind !== undefined && payload.kind !== 'settlement') ||
      typeof payload.transferId !== 'string' ||
      !isUUID(payload.transferId) || (row.payment.inspectionPolicyVersion && (payload.amount !== row.grossAmount.toString() || payload.operationId !== operationId))
    ) {
      return false;
    }
    const committedSnapshot = this.resolveCommittedSnapshot(row, payload.amount);
    const { settlementRow } = await this.finalizeSettled(
      row.paymentId,
      row.id,
      payload.transferId,
      committedSnapshot,
      workerToken,
      now,
      row.orderClaimId ?? operationId,
    );
    if (!settlementRow) {
      return false;
    }
    if (settlementRow.pendingReleaseClaimId) {
      await this.flushPendingClaimRelease(
        settlementRow,
        workerToken,
        now,
        sweepStartedWallMs,
      );
    }
    return true;
  }

  /**
   * Reconciles a `processing` settlement row by querying Wallet FIRST and performing an
   * atomic Wallet cancellation fence on `missing` before any recalculation, unfreeze,
   * or claim release (HG-99 PR #116 P2 #04/#05, P1 #07, and P1 #09 lease ownership guard).
   */
  private async reconcileProcessingRow(
    row: SettlementRowWithPayment,
    workerToken: string,
    now: Date,
    sweepStartedWallMs: number,
  ): Promise<'settled' | 'ready_pending' | 'deferred'> {
    const operationId = this.resolveOperationId(row);
    const lookup = await this.wallet.getOperation(operationId);

    if (lookup.outcome === 'ok') {
      const data = lookup.data;
      if (
        data.status === 'completed' &&
        (await this.tryFinalizeCommittedWalletResult(
          row,
          operationId,
          data,
          workerToken,
          now,
          sweepStartedWallMs,
        ))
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
            workerToken,
            now,
            sweepStartedWallMs,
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

    if (
      !(await this.renewWorkerLease(
        row.id,
        workerToken,
        logicalNow(now, sweepStartedWallMs),
      ))
    ) {
      this.logger.warn(
        `Settlement ${row.id} stale worker lost lease before processing recovery; aborting without release`,
      );
      return 'deferred';
    }

    // Wallet confirmed operation did NOT commit (`missing` / `failed` / `cancelled`).
    // Now inspect current Payment/Refund/Freeze state under consistent row locks + CAS ownership check to safely recover.
    const recovery = await this.database.client.$transaction(async (tx) => {
      await this.lockPaymentAndSettlement(tx, row.paymentId, row.id);
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      const recoveryNow = logicalNow(now, sweepStartedWallMs);
      if (
        !payment ||
        !settlement ||
        settlement.leaseToken !== workerToken ||
        (settlement.leaseExpiresAt !== null && settlement.leaseExpiresAt <= recoveryNow) ||
        settlement.status !== 'processing' ||
        (settlement.disbursementOperationId !== null &&
          settlement.disbursementOperationId !== operationId)
      ) {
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
      const recoveryWhere = {
        status: 'processing',
        disbursementOperationId: settlement.disbursementOperationId,
      };

      if (netGross <= 0n) {
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          recoveryWhere,
          {
            status: 'cancelled',
            failureReason: 'Order payment fully refunded before settlement disbursement',
            disbursementOperationId: null,
            disbursementDispatchedAt: null,
            ...buildDurableReleaseData(priorClaimId, false),
            ...(priorClaimId ? { nextRetryAt: now } : {}),
          },
        );
        if (!updatedSettlement) {
          return { action: 'noop' as const };
        }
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

      const inspection = payment.inspectionPolicyVersion
        ? await tx.paymentInspectionResolution.findUnique({ where: { paymentId: payment.id } }) : null;
      const { platformFee, workerEarning } = inspection
        ? { platformFee: 0n, workerEarning: netGross }
        : calculateAllocation(netGross, formatCommissionRate(payment.commissionRatePercent));

      // Safe to return to pending because Wallet confirmed non-commit/fence.
      // Preserves disputeFrozenAt & releaseAt and keeps durable pendingReleaseClaimId until Order ACK.
      const updatedSettlement = await this.updateSettlementOwned(
        tx as never,
        settlement,
        workerToken,
        recoveryWhere,
        {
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
      );
      if (!updatedSettlement) {
        return { action: 'noop' as const };
      }

      return {
        action: 'returned_to_pending' as const,
        updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        readyNow: isReadyForPendingDispatch,
      };
    });

    if (recovery.action === 'noop') return 'deferred';

    if (recovery.updatedRow.pendingReleaseClaimId) {
      const flushed = await this.flushPendingClaimRelease(
        recovery.updatedRow,
        workerToken,
        now,
        sweepStartedWallMs,
      );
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
   * Processes a `pending` settlement row through the Order-authoritative claim protocol
   * guarded by per-sweep `workerToken` lease ownership and monotonic `claimGeneration` (HG-99 PR #116 P1 #08 & #09).
   */
  private async processPendingRow(
    row: SettlementRowWithPayment,
    workerToken: string,
    now: Date,
    sweepStartedWallMs: number,
  ): Promise<boolean> {
    if (row.pendingReleaseClaimId) {
      const flushed = await this.flushPendingClaimRelease(
        row,
        workerToken,
        now,
        sweepStartedWallMs,
      );
      if (flushed.state === 'deferred') return false;
      const refreshed = (await this.database.client.paymentSettlement.findUnique({
        where: { id: row.id },
        include: { payment: true },
      })) as SettlementRowWithPayment | null;
      if (
        !refreshed ||
        refreshed.leaseToken !== workerToken ||
        refreshed.status !== 'pending'
      ) {
        return false;
      }
      row = refreshed;
    }

    // Clean up orphaned Order claim durably if row became frozen or unready before Wallet dispatch.
    if (
      row.orderClaimId &&
      (row.disputeFrozenAt !== null ||
        row.releaseAt === null ||
        row.releaseAt > now)
    ) {
      await this.stageAndFlushOrphanClaimRelease(
        row,
        workerToken,
        now,
        sweepStartedWallMs,
      );
      return false;
    }

    if (
      row.disputeFrozenAt !== null ||
      row.releaseAt === null ||
      row.releaseAt > now
    ) {
      return false;
    }

    // Step 1: Pre-check refunds and persist deterministic generation claimId BEFORE calling Order
    // so a timeout on settlement-claim retries idempotently with the exact same claimId.
    const claimPrep = await this.database.client.$transaction(async (tx) => {
      await this.lockPaymentAndSettlement(tx, row.paymentId, row.id);
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      const prepNow = logicalNow(now, sweepStartedWallMs);
      if (
        !payment ||
        !settlement ||
        settlement.leaseToken !== workerToken ||
        (settlement.leaseExpiresAt !== null && settlement.leaseExpiresAt <= prepNow) ||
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
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          { status: 'pending', pendingReleaseClaimId: null },
          {
            ...buildDurableReleaseData(orphanClaimId, false),
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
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
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          { status: 'pending', pendingReleaseClaimId: null },
          {
            status: 'cancelled',
            ...buildDurableReleaseData(orphanClaimId, false),
            ...(orphanClaimId ? { nextRetryAt: now } : {}),
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
        return {
          kind: 'release_orphan' as const,
          updatedRow: orphanClaimId
            ? ({ ...updatedSettlement, payment } as SettlementRowWithPayment)
            : null,
        };
      }

      const inspection = payment.inspectionPolicyVersion
        ? await tx.paymentInspectionResolution.findUnique({ where: { paymentId: payment.id } }) : null;
      if (inspection && (inspection.state !== 'settlement_ready' || inspection.disposition !== 'valid_inspection_fee' ||
          inspection.feeSnapshot !== netGross || inspection.refundTarget !== refundedTotal)) {
        return { kind: 'skip' as const };
      }
      let claimId = settlement.orderClaimId;
      if (!claimId) {
        const nextGen =
          Math.max(
            settlement.claimGeneration ?? 0,
            settlement.disbursementAttemptNo ?? 0,
          ) + 1;
        claimId = `settlement-claim:${payment.id}:${nextGen}`;
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          { status: 'pending', orderClaimId: null, pendingReleaseClaimId: null },
          { orderClaimId: claimId, claimGeneration: nextGen },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
      } else if ((settlement.claimGeneration ?? 0) === 0) {
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          { status: 'pending', orderClaimId: claimId, pendingReleaseClaimId: null },
          {
            claimGeneration: Math.max(settlement.disbursementAttemptNo ?? 0, 1),
          },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
      }

      return {
        kind: 'ready' as const,
        payment,
        claimId,
        inspectionDecisionId: inspection?.decisionId,
        leaseVersion: settlement.leaseVersion,
      };
    });

    if (claimPrep.kind === 'skip') return false;
    if (claimPrep.kind === 'release_orphan') {
      if (claimPrep.updatedRow?.pendingReleaseClaimId) {
        await this.flushPendingClaimRelease(
          claimPrep.updatedRow,
          workerToken,
          now,
          sweepStartedWallMs,
        );
      }
      return false;
    }

    if (
      !(await this.renewWorkerLease(
        row.id,
        workerToken,
        logicalNow(now, sweepStartedWallMs),
      ))
    ) {
      this.logger.warn(
        `Settlement ${row.id} stale worker lost lease before Order claimSettlement; aborting`,
      );
      return false;
    }

    // Step 2: Acquire authoritative settlement claim at Order Service (serializes with dispute()).
    const claimRes = await this.orders.claimSettlement(claimPrep.payment.orderId, {
      paymentId: claimPrep.payment.id,
      claimId: claimPrep.claimId,
      ...(claimPrep.inspectionDecisionId && { purpose: 'inspection' as const, decisionId: claimPrep.inspectionDecisionId }),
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
          isUUID(lookup.data.transferId) && (!claimPrep.payment.inspectionPolicyVersion || (lookup.data.amount === row.grossAmount.toString() && lookup.data.operationId === candidateOperationId))
        ) {
          const snapshot = this.resolveCommittedSnapshot(row, lookup.data.amount);
          const { settlementRow } = await this.finalizeSettled(
            claimPrep.payment.id,
            row.id,
            lookup.data.transferId,
            snapshot,
            workerToken,
            now,
            null,
            true,
          );
          return Boolean(settlementRow);
        }
      }
      this.logger.warn(
        `Order reported settlement already_settled for ${row.id}, but Wallet operation ${candidateOperationIds[0]} is not completed yet`,
      );
      return false;
    }

    if (claimRes.outcome === 'denied') {
      const leaseVersionGuard =
        typeof claimPrep.leaseVersion === 'number'
          ? { leaseVersion: claimPrep.leaseVersion }
          : {};
      if (claimRes.hasOpenDispute || claimRes.denyCode === 'DISPUTE_ACTIVE') {
        await this.database.client.paymentSettlement.updateMany({
          where: {
            id: row.id,
            status: 'pending',
            leaseToken: workerToken,
            ...leaseVersionGuard,
          },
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
          where: {
            id: row.id,
            status: 'pending',
            leaseToken: workerToken,
            ...leaseVersionGuard,
          },
          data: {
            releaseAt: syncedReleaseAt,
            orderClaimId: null,
            nextRetryAt: new Date(now.getTime() + 60_000),
          },
        });
        return false;
      }
      if (claimRes.denyCode === 'CLAIM_RELEASED') {
        await this.database.client.paymentSettlement.updateMany({
          where: {
            id: row.id,
            status: 'pending',
            leaseToken: workerToken,
            ...leaseVersionGuard,
            orderClaimId: claimPrep.claimId,
            pendingReleaseClaimId: null,
          },
          data: { orderClaimId: null, nextRetryAt: now },
        });
        return false;
      }
      // CLAIM_CONFLICT: defer without clearing another worker's claim if ours differs or lease was lost.
      await this.database.client.paymentSettlement.updateMany({
        where: {
          id: row.id,
          status: 'pending',
          leaseToken: workerToken,
          ...leaseVersionGuard,
          orderClaimId: claimPrep.claimId,
        },
        data: { orderClaimId: null, nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      return false;
    }

    if (
      !(await this.renewWorkerLease(
        row.id,
        workerToken,
        logicalNow(now, sweepStartedWallMs),
      ))
    ) {
      this.logger.warn(
        `Settlement ${row.id} stale worker lost lease after Order claimSettlement; skipping Step 3 without releasing claim`,
      );
      return false;
    }

    // Step 3: Order granted the claim -> lock payment + settlement and execute atomic CAS by leaseToken + leaseVersion.
    // Case A (stale/displaced worker) MUST skip without touching state or releasing Order claim.
    // Case B (verified lease owner on untouched pending row) can safely persist durable release intent or dispatch.
    const prepared = await this.database.client.$transaction(async (tx) => {
      await this.lockPaymentAndSettlement(tx, row.paymentId, row.id);
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      const dispatchNow = logicalNow(now, sweepStartedWallMs);
      if (
        !payment ||
        !settlement ||
        settlement.leaseToken !== workerToken ||
        (settlement.leaseExpiresAt !== null && settlement.leaseExpiresAt <= dispatchNow) ||
        Boolean(settlement.pendingReleaseClaimId) ||
        settlement.status !== 'pending' ||
        settlement.orderClaimId !== claimPrep.claimId
      ) {
        return { kind: 'skip' as const };
      }

      const step3Where = {
        status: 'pending',
        orderClaimId: claimPrep.claimId,
        pendingReleaseClaimId: null,
      };

      if (
        settlement.disputeFrozenAt !== null ||
        payment.method !== 'point' ||
        !['succeeded', 'partially_refunded'].includes(payment.status)
      ) {
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          step3Where,
          buildDurableReleaseData(claimPrep.claimId, false),
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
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
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          step3Where,
          {
            ...buildDurableReleaseData(claimPrep.claimId, false),
            nextRetryAt: new Date(now.getTime() + 30_000),
          },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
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
        const updatedSettlement = await this.updateSettlementOwned(
          tx as never,
          settlement,
          workerToken,
          step3Where,
          {
            status: 'cancelled',
            ...buildDurableReleaseData(claimPrep.claimId, false),
            nextRetryAt: now,
            failureReason: 'Order payment fully refunded before settlement disbursement',
          },
        );
        if (!updatedSettlement) {
          return { kind: 'skip' as const };
        }
        return {
          kind: 'abort_release' as const,
          updatedRow: { ...updatedSettlement, payment } as SettlementRowWithPayment,
        };
      }

      const inspection = payment.inspectionPolicyVersion
        ? await tx.paymentInspectionResolution.findUnique({ where: { paymentId: payment.id } }) : null;
      if ((inspection || claimPrep.inspectionDecisionId) && (!inspection || inspection.decisionId !== claimPrep.inspectionDecisionId ||
          inspection.state !== 'settlement_ready' || inspection.disposition !== 'valid_inspection_fee' ||
          inspection.feeSnapshot !== netGross || inspection.refundTarget !== refundedTotal)) {
        const deferred = await this.updateSettlementOwned(tx as never, settlement, workerToken, step3Where, {
          ...buildDurableReleaseData(claimPrep.claimId, false), disputeFrozenAt: now, nextRetryAt: new Date(now.getTime() + 30_000),
        });
        return deferred ? { kind: 'abort_release' as const, updatedRow: { ...deferred, payment } as SettlementRowWithPayment } : { kind: 'skip' as const };
      }
      const { platformFee, workerEarning } = inspection
        ? { platformFee: 0n, workerEarning: netGross }
        : calculateAllocation(netGross, formatCommissionRate(payment.commissionRatePercent));
      const nextAttemptNo = (settlement.disbursementAttemptNo ?? 0) + 1;
      const operationId = `settlement:${payment.id}:${nextAttemptNo}`;

      const processingSettlement = await this.updateSettlementOwned(
        tx as never,
        settlement,
        workerToken,
        step3Where,
        {
          status: 'processing',
          grossAmount: netGross,
          platformFee,
          workerEarning,
          disbursementOperationId: operationId,
          disbursementAttemptNo: nextAttemptNo,
          disbursementDispatchedAt: now,
          orderClaimId: claimPrep.claimId,
          leaseExpiresAt: new Date(dispatchNow.getTime() + SETTLEMENT_LEASE_MS),
          failureReason: null,
        },
      );
      if (!processingSettlement) {
        return { kind: 'skip' as const };
      }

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

    if (prepared.kind === 'skip') {
      return false;
    }
    if (prepared.kind === 'abort_release') {
      await this.flushPendingClaimRelease(
        prepared.updatedRow,
        workerToken,
        now,
        sweepStartedWallMs,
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
      isUUID(walletRes.data.transferId) && (!prepared.payment.inspectionPolicyVersion || (walletRes.data.amount === prepared.snapshot.grossAmount.toString() && walletRes.data.operationId === prepared.operationId))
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
        workerToken,
        now,
        prepared.claimId,
      );
      if (!settlementRow) {
        return false;
      }
      if (settlementRow.pendingReleaseClaimId) {
        await this.flushPendingClaimRelease(
          settlementRow,
          workerToken,
          now,
          sweepStartedWallMs,
        );
      }
      return true;
    }

    if (walletRes.outcome === 'rejected') {
      const rejectedNow = logicalNow(now, sweepStartedWallMs);
      await this.database.client.paymentSettlement.updateMany({
        where: {
          id: prepared.settlement.id,
          status: 'processing',
          leaseToken: workerToken,
          ...(typeof prepared.settlement.leaseVersion === 'number'
            ? { leaseVersion: prepared.settlement.leaseVersion }
            : {}),
        },
        data: {
          failureReason: walletRes.message.slice(0, 255),
          nextRetryAt: new Date(rejectedNow.getTime() + 60_000),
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
    workerToken: string,
    now: Date,
    fallbackClaimId?: string | null,
    skipOrderAck = false,
  ): Promise<{ settledAt: Date; settlementRow: SettlementRowWithPayment | null }> {
    let resolvedSettledAt = now;
    let updatedRow: SettlementRowWithPayment | null = null;
    await this.database.client.$transaction(async (tx) => {
      await this.lockPaymentAndSettlement(tx, paymentId, settlementId);
      const currentPayment = await tx.payment.findUnique({
        where: { id: paymentId },
      });
      const currentSettlement = await tx.paymentSettlement.findUnique({
        where: { id: settlementId },
      });
      if (
        !currentPayment ||
        !currentSettlement ||
        currentSettlement.leaseToken !== workerToken
      ) {
        return;
      }
      if (currentSettlement.status === 'settled') {
        if (currentSettlement.settledAt) {
          resolvedSettledAt = currentSettlement.settledAt;
        }
        updatedRow = { ...currentSettlement, payment: currentPayment };
        return;
      }
      const inspection = currentPayment.inspectionPolicyVersion
        ? await tx.paymentInspectionResolution.findUnique({ where: { paymentId } }) : null;
      if (inspection && (inspection.state !== 'settlement_ready' || inspection.disposition !== 'valid_inspection_fee' ||
          snapshot.grossAmount !== inspection.feeSnapshot || snapshot.workerEarning !== inspection.feeSnapshot ||
          snapshot.platformFee !== 0n || inspection.paidAmount == null || inspection.refundTarget == null ||
          inspection.priorRefundAmount == null)) return;
      const settledAt = new Date();
      resolvedSettledAt = settledAt;
      const claimToAck = skipOrderAck
        ? null
        : (currentSettlement.orderClaimId ??
          currentSettlement.pendingReleaseClaimId ??
          fallbackClaimId ??
          null);
      const settled = await this.updateSettlementOwned(
        tx as never,
        currentSettlement,
        workerToken,
        { status: { not: 'settled' } },
        {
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
      );
      if (!settled) {
        return;
      }
      if (inspection) {
        await tx.paymentInspectionResolution.update({ where: { paymentId }, data: { state: 'settled', failureReason: null } });
        await this.outbox.enqueue(tx, paymentInspectionResolvedEvent(currentPayment, {
          decisionId: inspection.decisionId, paidAmount: inspection.paidAmount!, priorRefundAmount: inspection.priorRefundAmount!,
          refundTarget: inspection.refundTarget!, disposition: inspection.disposition, feeSnapshot: inspection.feeSnapshot,
        }, settledAt));
      } else {
        await this.outbox.enqueue(tx, paymentSettledEvent(currentPayment, { ...settled, settledAt }));
      }
      updatedRow = { ...settled, payment: currentPayment };
    });
    return { settledAt: resolvedSettledAt, settlementRow: updatedRow };
  }

  private async stageAndFlushOrphanClaimRelease(
    row: SettlementRowWithPayment,
    workerToken: string,
    now: Date,
    sweepStartedWallMs: number,
  ): Promise<FlushClaimReleaseResult> {
    const staged = await this.database.client.$transaction(async (tx) => {
      await this.lockPaymentAndSettlement(tx, row.paymentId, row.id);
      const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
      const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
      const orphanNow = logicalNow(now, sweepStartedWallMs);
      if (
        !payment ||
        !settlement ||
        settlement.leaseToken !== workerToken ||
        (settlement.leaseExpiresAt !== null && settlement.leaseExpiresAt <= orphanNow)
      ) {
        return null;
      }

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

      const updated = await this.updateSettlementOwned(
        tx as never,
        settlement,
        workerToken,
        {
          status: settlement.status,
          orderClaimId: settlement.orderClaimId,
          pendingReleaseClaimId: null,
        },
        buildDurableReleaseData(settlement.orderClaimId, false),
      );
      if (!updated) {
        return null;
      }
      return { ...updated, payment } as SettlementRowWithPayment;
    });

    if (!staged) return { state: 'none' };
    return this.flushPendingClaimRelease(
      staged,
      workerToken,
      now,
      sweepStartedWallMs,
    );
  }

  private async deferClaimReleaseRetry(
    settlementId: string,
    pendingReleaseClaimId: string,
    workerToken: string,
    leaseVersion: number | undefined,
    now: Date,
    sweepStartedWallMs: number,
  ): Promise<void> {
    const retryNow = logicalNow(now, sweepStartedWallMs);
    await this.database.client.paymentSettlement.updateMany({
      where: {
        id: settlementId,
        pendingReleaseClaimId,
        leaseToken: workerToken,
        ...(typeof leaseVersion === 'number' ? { leaseVersion } : {}),
      },
      data: {
        nextRetryAt: new Date(retryNow.getTime() + SETTLEMENT_LEASE_MS),
      },
    });
  }

  /**
   * Flushes a durable `pendingReleaseClaimId` to Order and clears it ONLY after receiving
   * a terminal ACK (`released`, `settled`, `already_settled`, or `claim_mismatch`) while still
   * owning `workerToken` + `leaseVersion` (PR #116 P1 #08, P1 #09, P2 #11).
   */
  private async flushPendingClaimRelease(
    row: SettlementRowWithPayment,
    workerToken: string,
    now: Date,
    sweepStartedWallMs: number,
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
      await this.deferClaimReleaseRetry(
        row.id,
        claimId,
        workerToken,
        row.leaseVersion,
        now,
        sweepStartedWallMs,
      );
      return { state: 'deferred' };
    }

    if (rel.outcome === 'unknown') {
      this.logger.warn(
        `Durable Order settlement claim update (${settled ? 'settled' : 'released'}) returned unknown for ${row.id}; retaining pendingReleaseClaimId=${claimId}`,
      );
      await this.deferClaimReleaseRetry(
        row.id,
        claimId,
        workerToken,
        row.leaseVersion,
        now,
        sweepStartedWallMs,
      );
      return { state: 'deferred' };
    }

    if (rel.outcome === 'already_settled' && !settled) {
      this.logger.warn(
        `Order reported already_settled while Payment attempted release (settled=false) for ${row.id}, claimId=${claimId}`,
      );
    }

    const cleared = await this.database.client.paymentSettlement.updateMany({
      where: {
        id: row.id,
        pendingReleaseClaimId: claimId,
        leaseToken: workerToken,
        ...(typeof row.leaseVersion === 'number'
          ? { leaseVersion: row.leaseVersion }
          : {}),
      },
      data: {
        pendingReleaseClaimId: null,
        pendingReleaseSettled: null,
        pendingReleaseSettledAt: null,
      },
    });
    if (cleared.count === 0) {
      return { state: 'deferred' };
    }
    return { state: 'cleared', outcome: rel.outcome };
  }
}
