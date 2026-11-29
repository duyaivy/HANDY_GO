import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { OrderEligibilityClient } from '../common/clients/order-eligibility.client.js';
import { WalletClient, type WalletCallResult } from '../common/clients/wallet.client.js';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import {
  calculateAllocation,
  formatCommissionRate,
} from '../common/money/payment-money.js';
import { paymentSettledEvent } from '../common/outbox/payment-events.js';
import { PaymentOutboxService } from '../common/outbox/payment-outbox.service.js';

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
    const due = await this.database.client.paymentSettlement.findMany({
      where: {
        status: { in: ['pending', 'processing'] },
        releaseAt: { lte: now },
        disputeFrozenAt: null,
        nextRetryAt: { lte: now },
        payment: {
          method: 'point',
          status: { in: ['succeeded', 'partially_refunded'] },
        },
      },
      orderBy: [{ nextRetryAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: { payment: true },
    });

    let settledCount = 0;

    for (const row of due) {
      const claimed = await this.database.client.paymentSettlement.updateMany({
        where: {
          id: row.id,
          status: { in: ['pending', 'processing'] },
          disputeFrozenAt: null,
          nextRetryAt: { lte: now },
        },
        data: { nextRetryAt: new Date(now.getTime() + 30_000) },
      });
      if (claimed.count === 0) continue;

      let eligibility;
      try {
        eligibility = await this.orders.getEligibility(row.payment.orderId);
      } catch (error) {
        this.logger.warn(
          `Settlement ${row.id} deferred because Order eligibility check failed: ${
            error instanceof Error ? error.message : 'unknown'
          }`,
        );
        continue;
      }

      if (eligibility.hasOpenDispute || eligibility.status === 'disputed') {
        await this.database.client.paymentSettlement.updateMany({
          where: { id: row.id, status: { in: ['pending', 'processing'] } },
          data: { disputeFrozenAt: now },
        });
        continue;
      }

      if (!eligibility.isEligibleForSettlement) {
        const syncedReleaseAt =
          eligibility.settlementEligibleAt &&
          (!row.releaseAt || eligibility.settlementEligibleAt > row.releaseAt)
            ? eligibility.settlementEligibleAt
            : row.releaseAt;
        await this.database.client.paymentSettlement.updateMany({
          where: { id: row.id, status: { in: ['pending', 'processing'] } },
          data: {
            releaseAt: syncedReleaseAt,
            nextRetryAt: new Date(now.getTime() + 60_000),
          },
        });
        continue;
      }

      const prepared = await this.database.client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${row.paymentId}::uuid FOR UPDATE`;
        const payment = await tx.payment.findUnique({ where: { id: row.paymentId } });
        const settlement = await tx.paymentSettlement.findUnique({ where: { id: row.id } });
        if (
          !payment ||
          !settlement ||
          !['pending', 'processing'].includes(settlement.status) ||
          settlement.disputeFrozenAt !== null ||
          payment.method !== 'point' ||
          !['succeeded', 'partially_refunded'].includes(payment.status)
        ) {
          return null;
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
            data: { nextRetryAt: new Date(now.getTime() + 30_000) },
          });
          return null;
        }

        const completedRefunds = await tx.refund.aggregate({
          where: { paymentId: payment.id, status: 'completed' },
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
              failureReason: 'Order payment fully refunded before settlement disbursement',
            },
          });
          return null;
        }

        const { platformFee, workerEarning } = calculateAllocation(
          netGross,
          formatCommissionRate(payment.commissionRatePercent),
        );

        const processingSettlement = await tx.paymentSettlement.update({
          where: { id: settlement.id },
          data: {
            status: 'processing',
            grossAmount: netGross,
            platformFee,
            workerEarning,
          },
        });

        return {
          payment,
          settlement: processingSettlement,
          netGross,
          platformFee,
          workerEarning,
        };
      });

      if (!prepared) continue;

      const operationId = `settlement:${prepared.payment.id}`;
      let walletRes: WalletCallResult<Record<string, unknown>> =
        await this.wallet.disburseSettlement({
          paymentId: prepared.payment.id,
          workerUserId: prepared.payment.workerUserId,
          grossAmount: prepared.netGross.toString(),
          workerEarning: prepared.workerEarning.toString(),
          platformFee: prepared.platformFee.toString(),
        });

      if (walletRes.outcome === 'unknown') {
        const lookup = await this.wallet.getOperation(operationId);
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
        const transferId = walletRes.data.transferId;
        await this.database.client.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "payment_service"."payments" WHERE id = ${prepared.payment.id}::uuid FOR UPDATE`;
          const currentPayment = await tx.payment.findUnique({
            where: { id: prepared.payment.id },
          });
          const currentSettlement = await tx.paymentSettlement.findUnique({
            where: { id: prepared.settlement.id },
          });
          if (
            !currentPayment ||
            !currentSettlement ||
            currentSettlement.status === 'settled'
          ) {
            return;
          }
          const settledAt = new Date();
          const settled = await tx.paymentSettlement.update({
            where: { id: currentSettlement.id },
            data: {
              status: 'settled',
              walletTransferId: transferId,
              settledAt,
              failureReason: null,
            },
          });
          await this.outbox.enqueue(
            tx,
            paymentSettledEvent(currentPayment, { ...settled, settledAt }),
          );
        });
        settledCount += 1;
      } else if (walletRes.outcome === 'rejected') {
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
      } else {
        this.logger.warn(
          `Settlement ${prepared.settlement.id} outcome unknown; stays processing for reconciliation`,
        );
      }
    }

    return settledCount;
  }
}
