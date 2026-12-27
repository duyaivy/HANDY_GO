import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@app/config';
import { Prisma as OrderPrisma } from '@prisma/order-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommissionRuleService } from '../src/commission-rules/commission-rule.service.js';
import { AdminAuditService } from '../src/common/audit/admin-audit.service.js';
import { OrderEligibilityClient } from '../src/common/clients/order-eligibility.client.js';
import { WalletClient } from '../src/common/clients/wallet.client.js';
import { PaymentPrismaService } from '../src/common/database/payment-prisma.service.js';
import { PaymentInboxService } from '../src/common/inbound/payment-inbox.service.js';
import { PaymentOutboxService } from '../src/common/outbox/payment-outbox.service.js';
import { DisputeRefundService } from '../src/order-events/dispute-refund.service.js';
import { OrderEventsService } from '../src/order-events/order-events.service.js';
import { PaymentOrdersService } from '../src/payment-orders/payment-orders.service.js';
import { SettlementDisbursementService } from '../src/payment-orders/settlement-disbursement.service.js';
import { PaymentInternalController } from '../src/payment-query/payment-internal.controller.js';
import { PaymentQueryService } from '../src/payment-query/payment-query.service.js';
import { RefundsService } from '../src/refunds/refunds.service.js';
import { ConsumedEventRepository } from '../../order-service/src/common/inbox/consumed-event.repository.js';
import { OrderOutboxRepository } from '../../order-service/src/common/outbox/order-outbox.repository.js';
import { PaymentEventsConsumer } from '../../order-service/src/consumers/payment-events.consumer.js';
import { InternalSecretGuard } from '../../order-service/src/internal/guards/internal-secret.guard.js';
import { InternalOrderController } from '../../order-service/src/internal/internal-order.controller.js';
import { InternalOrderService } from '../../order-service/src/internal/internal-order.service.js';
import { CatalogPricingClient } from '../../order-service/src/service-requests/services/catalog-pricing.client.js';
import { OrdersService } from '../../order-service/src/orders/orders.service.js';
import { PaymentRefundClient } from '../../order-service/src/orders/payment-refund.client.js';
import { PrismaService as OrderPrismaService } from '../../order-service/src/prisma/prisma.service.js';
import { BigIntSerializerInterceptor } from '../../wallet-service/src/common/interceptors/bigint-serializer.interceptor.js';
import { PaymentDebitController } from '../../wallet-service/src/payment-debit/payment-debit.controller.js';
import { PaymentDebitService } from '../../wallet-service/src/payment-debit/payment-debit.service.js';
import { RefundAdjustmentController } from '../../wallet-service/src/refund-adjustment/refund-adjustment.controller.js';
import { RefundAdjustmentService } from '../../wallet-service/src/refund-adjustment/refund-adjustment.service.js';
import { WalletLedgerService } from '../../wallet-service/src/wallet-ledger/wallet-ledger.service.js';
import { WalletPrismaService } from '../../wallet-service/src/wallet-ledger/wallet-prisma.service.js';
import { WalletProvisioningService } from '../../wallet-service/src/wallet-provisioning/wallet-provisioning.service.js';

const SECRET = 'hg99-cross-service-e2e-internal-secret-32chars';
const HOLD_MS = 120;

function matchesScalar(actual: unknown, cond: unknown): boolean {
  if (cond === undefined) return true;
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
    if (actual instanceof Date && cond instanceof Date) return actual.getTime() === cond.getTime();
    return actual === cond;
  }
  const c = cond as Record<string, unknown>;
  if ('in' in c && Array.isArray(c.in)) return c.in.includes(actual);
  if ('not' in c) return !matchesScalar(actual, c.not);
  if ('startsWith' in c && typeof c.startsWith === 'string') {
    return typeof actual === 'string' && actual.startsWith(c.startsWith);
  }
  if ('lte' in c && c.lte instanceof Date) {
    return actual instanceof Date && actual.getTime() <= c.lte.getTime();
  }
  if ('gt' in c && c.gt instanceof Date) {
    return actual instanceof Date && actual.getTime() > c.gt.getTime();
  }
  if ('lt' in c && c.lt instanceof Date) {
    return actual instanceof Date && actual.getTime() < c.lt.getTime();
  }
  return actual === cond;
}

function applyInMemoryPatch(target: Record<string, any>, data: Record<string, any>): void {
  for (const [key, value] of Object.entries(data)) {
    if (
      value &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      'increment' in value &&
      typeof (value as { increment: unknown }).increment === 'number'
    ) {
      target[key] =
        (typeof target[key] === 'number' ? target[key] : 0) +
        (value as { increment: number }).increment;
    } else {
      target[key] = value;
    }
  }
}

function createInMemoryWalletStore() {
  const wallets = new Map<string, Record<string, any>>();
  const transfers = new Map<string, Record<string, any>>();
  const transactions: Array<Record<string, any>> = [];
  const outboxEvents: Array<Record<string, any>> = [];
  const auditLogs: Array<Record<string, any>> = [];
  let lockChain = Promise.resolve();

  const tx: Record<string, any> = {
    $queryRaw: async () => [{ ok: '1' }],
    wallet: {
      findUnique: async ({ where }: any) => {
        if (where.id) return wallets.get(where.id) ?? null;
        for (const w of wallets.values()) {
          if (where.userId && w.userId === where.userId) return w;
          if (where.systemKey && w.systemKey === where.systemKey) return w;
        }
        return null;
      },
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          userId: data.userId ?? null,
          systemKey: data.systemKey ?? null,
          balance: data.balance ?? 0n,
          reservedBalance: data.reservedBalance ?? 0n,
          status: data.status ?? 'active',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        wallets.set(row.id, row);
        return row;
      },
      upsert: async ({ where, create, update }: any) => {
        const found = await tx.wallet.findUnique({ where });
        if (found) {
          Object.assign(found, update, { updatedAt: new Date() });
          return found;
        }
        return tx.wallet.create({ data: create });
      },
      update: async ({ where, data }: any) => {
        const found = await tx.wallet.findUnique({ where });
        if (!found) throw new Error('Wallet missing');
        if (data.balance && typeof data.balance === 'object') {
          if ('increment' in data.balance) found.balance += data.balance.increment;
          if ('decrement' in data.balance) found.balance -= data.balance.decrement;
        } else if (data.balance !== undefined) {
          found.balance = data.balance;
        }
        if (found.balance < 0n) throw new Error('Negative balance forbidden');
        found.updatedAt = new Date();
        return found;
      },
    },
    walletTransfer: {
      findUnique: async ({ where }: any) => {
        if (where.id) return transfers.get(where.id) ?? null;
        for (const t of transfers.values()) {
          if (where.operationId && t.operationId === where.operationId) return t;
          if (where.idempotencyKey && t.idempotencyKey === where.idempotencyKey) return t;
        }
        return null;
      },
      findFirst: async ({ where }: any) => {
        const list = await tx.walletTransfer.findMany({ where });
        return list[0] ?? null;
      },
      findMany: async ({ where = {} }: any) =>
        [...transfers.values()].filter(
          (t) =>
            matchesScalar(t.kind, where.kind) &&
            matchesScalar(t.status, where.status) &&
            matchesScalar(t.operationId, where.operationId),
        ),
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          operationId: data.operationId,
          idempotencyKey: data.idempotencyKey,
          kind: data.kind,
          totalAmount: data.totalAmount,
          status: data.status ?? 'completed',
          metadata: data.metadata ?? null,
          createdAt: new Date(),
        };
        transfers.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const found = await tx.walletTransfer.findUnique({ where });
        if (!found) throw new Error('Transfer missing');
        return Object.assign(found, data);
      },
      aggregate: async ({ where = {} }: any) => {
        const list = await tx.walletTransfer.findMany({ where });
        return {
          _sum: {
            totalAmount: list.length
              ? list.reduce((s: bigint, r: any) => s + r.totalAmount, 0n)
              : null,
          },
        };
      },
    },
    walletTransaction: {
      create: async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          status: 'completed',
          createdAt: new Date(),
          ...data,
        };
        transactions.push(row);
        return row;
      },
      findMany: async ({ where = {} }: any) =>
        transactions.filter(
          (e) =>
            matchesScalar(e.walletId, where.walletId) &&
            matchesScalar(e.transferId, where.transferId) &&
            matchesScalar(e.direction, where.direction) &&
            matchesScalar(e.type, where.type) &&
            matchesScalar(e.referenceId, where.referenceId) &&
            matchesScalar(e.status, where.status),
        ),
      aggregate: async ({ where = {} }: any) => {
        const list = await tx.walletTransaction.findMany({ where });
        return {
          _sum: {
            amount: list.length ? list.reduce((s: bigint, e: any) => s + e.amount, 0n) : null,
          },
        };
      },
      groupBy: async ({ where = {} }: any) => {
        const list = await tx.walletTransaction.findMany({ where });
        const byWallet = new Map<string, bigint>();
        for (const e of list) {
          byWallet.set(e.walletId, (byWallet.get(e.walletId) ?? 0n) + e.amount);
        }
        return [...byWallet.entries()].map(([walletId, amount]) => ({
          walletId,
          _sum: { amount },
        }));
      },
    },
    outboxEvent: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        outboxEvents.push(row);
        return row;
      },
    },
    walletAuditLog: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
  };

  tx.$transaction = async (cb: (client: any) => Promise<any>) => {
    const prev = lockChain;
    let release!: () => void;
    lockChain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      return await cb(tx);
    } finally {
      release();
    }
  };

  return { prisma: tx, wallets, transfers, transactions };
}

function createInMemoryPaymentStore(ruleId: string) {
  const rules = new Map<string, Record<string, any>>([
    [
      ruleId,
      {
        id: ruleId,
        ratePercent: new OrderPrisma.Decimal('10.00'),
        effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
        effectiveTo: null,
        isActive: true,
      },
    ],
  ]);
  const payments = new Map<string, Record<string, any>>();
  const settlements = new Map<string, Record<string, any>>();
  const attempts = new Map<string, Record<string, any>>();
  const extraCharges = new Map<string, Record<string, any>>();
  const refunds = new Map<string, Record<string, any>>();
  const consumed = new Map<string, Record<string, any>>();
  const outbox: Array<Record<string, any>> = [];
  const audits: Array<Record<string, any>> = [];
  let lockChain = Promise.resolve();

  const selectPayment = (p: Record<string, any>) => ({
    ...p,
    settlement: [...settlements.values()].find((s) => s.paymentId === p.id) ?? null,
    extraCharges: [...extraCharges.values()]
      .filter((c) => c.paymentId === p.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    refunds: [...refunds.values()].filter(
      (r) => r.paymentId === p.id && r.status === 'completed',
    ),
  });

  const matchesSettlementClause = (
    s: Record<string, any>,
    clause: Record<string, any>,
  ): boolean => {
    const p = payments.get(s.paymentId);
    if (clause.id !== undefined && !matchesScalar(s.id, clause.id)) return false;
    if (clause.paymentId !== undefined && !matchesScalar(s.paymentId, clause.paymentId)) {
      return false;
    }
    if (clause.status !== undefined && !matchesScalar(s.status, clause.status)) return false;
    if (clause.releaseAt !== undefined) {
      if (s.releaseAt === null || !matchesScalar(s.releaseAt, clause.releaseAt)) {
        return false;
      }
    }
    if (
      clause.disputeFrozenAt !== undefined &&
      !matchesScalar(s.disputeFrozenAt, clause.disputeFrozenAt)
    ) {
      return false;
    }
    if (
      clause.orderClaimId !== undefined &&
      !matchesScalar(s.orderClaimId ?? null, clause.orderClaimId)
    ) {
      return false;
    }
    if (
      clause.pendingReleaseClaimId !== undefined &&
      !matchesScalar(s.pendingReleaseClaimId ?? null, clause.pendingReleaseClaimId)
    ) {
      return false;
    }
    if (clause.leaseToken !== undefined && !matchesScalar(s.leaseToken ?? null, clause.leaseToken)) {
      return false;
    }
    if (
      clause.leaseExpiresAt !== undefined &&
      !matchesScalar(s.leaseExpiresAt ?? null, clause.leaseExpiresAt)
    ) {
      return false;
    }
    if (
      clause.leaseVersion !== undefined &&
      !matchesScalar(s.leaseVersion ?? 0, clause.leaseVersion)
    ) {
      return false;
    }
    if (
      clause.disbursementOperationId !== undefined &&
      !matchesScalar(s.disbursementOperationId ?? null, clause.disbursementOperationId)
    ) {
      return false;
    }
    if (clause.nextRetryAt !== undefined && !matchesScalar(s.nextRetryAt, clause.nextRetryAt)) {
      return false;
    }
    if (clause.payment) {
      if (!p) return false;
      if (!matchesScalar(p.method, clause.payment.method)) return false;
      if (!matchesScalar(p.status, clause.payment.status)) return false;
    }
    if (Array.isArray(clause.AND)) {
      if (!clause.AND.every((sub: Record<string, any>) => matchesSettlementClause(s, sub))) {
        return false;
      }
    }
    if (Array.isArray(clause.OR)) {
      if (!clause.OR.some((branch: Record<string, any>) => matchesSettlementClause(s, branch))) {
        return false;
      }
    }
    return true;
  };

  const client: Record<string, any> = {
    $queryRaw: async () => [{ ok: 1 }],
    commissionRule: {
      findFirst: async () => rules.get(ruleId) ?? null,
    },
    payment: {
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          baseAmount: data.baseAmount ?? null,
          currency: 'VND',
          method: data.method ?? null,
          status: data.status ?? 'pending',
          orderCompletedAt: data.orderCompletedAt ?? null,
          paidAt: data.paidAt ?? null,
          failureReason: data.failureReason ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          commissionRatePercent: new OrderPrisma.Decimal(
            String(data.commissionRatePercent ?? '10.00'),
          ),
        };
        payments.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: any) => {
        if (where.id) return payments.get(where.id) ?? null;
        for (const p of payments.values()) {
          if (where.orderId && p.orderId === where.orderId) return p;
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }: any) => {
        const found = await client.payment.findUnique({ where });
        if (!found) throw new Error('Payment missing');
        return found;
      },
      findFirst: async ({ where }: any) => {
        for (const p of payments.values()) {
          if (where.id && p.id !== where.id) continue;
          if (where.orderId && p.orderId !== where.orderId) continue;
          if (
            where.OR &&
            !where.OR.some(
              (cond: any) =>
                (cond.customerUserId && cond.customerUserId === p.customerUserId) ||
                (cond.workerUserId && cond.workerUserId === p.workerUserId),
            )
          ) {
            continue;
          }
          return selectPayment(p);
        }
        return null;
      },
      update: async ({ where, data }: any) => {
        const found = await client.payment.findUnique({ where });
        if (!found) throw new Error('Payment missing');
        Object.assign(found, data, { updatedAt: new Date() });
        if (found.platformFee + found.workerEarning !== found.amount) {
          throw new Error('payments_allocation_check violated');
        }
        return found;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const p of payments.values()) {
          if (matchesScalar(p.id, where.id) && matchesScalar(p.status, where.status)) {
            Object.assign(p, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    paymentExtraCharge: {
      findUnique: async ({ where }: any) => {
        if (where.id) return extraCharges.get(where.id) ?? null;
        for (const c of extraCharges.values()) {
          if (where.extraCostId && c.extraCostId === where.extraCostId) return c;
        }
        return null;
      },
      upsert: async ({ where, create, update }: any) => {
        const existing = await client.paymentExtraCharge.findUnique({ where });
        if (existing) return Object.assign(existing, update, { updatedAt: new Date() });
        const row = {
          id: randomUUID(),
          status: 'pending',
          paidAt: null,
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...create,
        };
        if (row.amount <= 0n) throw new Error('payment_extra_charges_amount_check violated');
        extraCharges.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const found = await client.paymentExtraCharge.findUnique({ where });
        if (!found) throw new Error('Extra charge missing');
        return Object.assign(found, data, { updatedAt: new Date() });
      },
    },
    paymentAttempt: {
      aggregate: async ({ where }: any) => {
        const list = [...attempts.values()].filter((a) => a.paymentId === where.paymentId);
        return {
          _max: {
            attemptNo: list.length ? Math.max(...list.map((a) => a.attemptNo)) : null,
          },
        };
      },
      create: async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          extraChargeId: null,
          attemptedAt: new Date(),
          completedAt: null,
          nextRetryAt: new Date(),
          failureReason: null,
          ...data,
        };
        attempts.set(row.id, row);
        return row;
      },
      findFirst: async ({ where }: any) => {
        const list = [...attempts.values()]
          .filter(
            (a) =>
              matchesScalar(a.paymentId, where.paymentId) &&
              (where.extraChargeId === undefined || a.extraChargeId === where.extraChargeId) &&
              matchesScalar(a.method, where.method) &&
              matchesScalar(a.status, where.status),
          )
          .sort((a, b) => b.attemptNo - a.attemptNo);
        return list[0] ?? null;
      },
      findUnique: async ({ where }: any) => attempts.get(where.id) ?? null,
      findMany: async ({ where = {} }: any) =>
        [...attempts.values()].filter(
          (a) =>
            matchesScalar(a.method, where.method) &&
            matchesScalar(a.status, where.status) &&
            matchesScalar(a.nextRetryAt, where.nextRetryAt) &&
            matchesScalar(a.attemptedAt, where.attemptedAt),
        ),
      update: async ({ where, data }: any) => {
        const found = attempts.get(where.id);
        if (!found) throw new Error('Attempt missing');
        return Object.assign(found, data);
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const a of attempts.values()) {
          if (
            matchesScalar(a.id, where.id) &&
            matchesScalar(a.status, where.status) &&
            matchesScalar(a.nextRetryAt, where.nextRetryAt)
          ) {
            Object.assign(a, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    paymentSettlement: {
      create: async ({ data }: any) => {
        if (data.grossAmount <= 0n || data.platformFee + data.workerEarning !== data.grossAmount) {
          throw new Error('payment_settlements_allocation_check violated');
        }
        const row = {
          id: randomUUID(),
          status: 'pending',
          walletTransferId: null,
          releaseAt: null,
          disputeFrozenAt: null,
          nextRetryAt: new Date(0),
          settledAt: null,
          failureReason: null,
          disbursementOperationId: null,
          disbursementAttemptNo: 0,
          disbursementDispatchedAt: null,
          orderClaimId: null,
          pendingReleaseClaimId: null,
          pendingReleaseSettled: null,
          pendingReleaseSettledAt: null,
          leaseToken: null,
          leaseExpiresAt: null,
          leaseVersion: 0,
          claimGeneration: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        settlements.set(row.id, row);
        return row;
      },
      findUnique: async ({ where, include }: any) => {
        let found: Record<string, any> | null = null;
        if (where.id) found = settlements.get(where.id) ?? null;
        else {
          for (const s of settlements.values()) {
            if (where.paymentId && s.paymentId === where.paymentId) {
              found = s;
              break;
            }
          }
        }
        if (!found) return null;
        return include?.payment
          ? { ...found, payment: payments.get(found.paymentId) ?? null }
          : found;
      },
      upsert: async ({ where, create, update }: any) => {
        const existing = await client.paymentSettlement.findUnique({ where });
        if (existing) {
          applyInMemoryPatch(existing, { ...update, updatedAt: new Date() });
          if (
            existing.grossAmount <= 0n ||
            existing.platformFee + existing.workerEarning !== existing.grossAmount
          ) {
            throw new Error('payment_settlements_allocation_check violated');
          }
          return existing;
        }
        return client.paymentSettlement.create({ data: create });
      },
      update: async ({ where, data }: any) => {
        const found = await client.paymentSettlement.findUnique({ where });
        if (!found) throw new Error('Settlement missing');
        applyInMemoryPatch(found, { ...data, updatedAt: new Date() });
        if (
          found.grossAmount <= 0n ||
          found.platformFee + found.workerEarning !== found.grossAmount
        ) {
          throw new Error('payment_settlements_allocation_check violated');
        }
        return found;
      },
      updateMany: async ({ where = {}, data }: any) => {
        let count = 0;
        for (const s of settlements.values()) {
          if (matchesSettlementClause(s, where)) {
            applyInMemoryPatch(s, { ...data, updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
      findMany: async ({ where = {} }: any) =>
        [...settlements.values()]
          .filter((s) => Boolean(payments.get(s.paymentId)) && matchesSettlementClause(s, where))
          .map((s) => ({ ...s, payment: payments.get(s.paymentId)! })),
    },
    refund: {
      create: async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          disputeResolutionId: null,
          isExtraCostCompensation: false,
          walletTransferId: null,
          refundedAt: null,
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        refunds.set(row.id, row);
        return row;
      },
      findUnique: async ({ where, include }: any) => {
        let found: Record<string, any> | null = null;
        if (where.id) found = refunds.get(where.id) ?? null;
        else {
          for (const r of refunds.values()) {
            if (where.idempotencyKey && r.idempotencyKey === where.idempotencyKey) {
              found = r;
              break;
            }
            if (
              where.disputeResolutionId &&
              r.disputeResolutionId === where.disputeResolutionId
            ) {
              found = r;
              break;
            }
          }
        }
        if (!found) return null;
        return include?.payment
          ? { ...found, payment: payments.get(found.paymentId) ?? null }
          : found;
      },
      findUniqueOrThrow: async ({ where, include }: any) => {
        const found = await client.refund.findUnique({ where, include });
        if (!found) throw new Error('Refund missing');
        return found;
      },
      update: async ({ where, data }: any) => {
        const found = await client.refund.findUnique({ where });
        if (!found) throw new Error('Refund missing');
        return Object.assign(found, data, { updatedAt: new Date() });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of refunds.values()) {
          if (matchesScalar(r.id, where.id) && matchesScalar(r.status, where.status)) {
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
      count: async ({ where }: any) =>
        [...refunds.values()].filter(
          (r) =>
            matchesScalar(r.paymentId, where.paymentId) &&
            matchesScalar(r.status, where.status),
        ).length,
      aggregate: async ({ where }: any) => {
        const list = [...refunds.values()].filter(
          (r) =>
            matchesScalar(r.paymentId, where.paymentId) &&
            matchesScalar(r.status, where.status) &&
            (where.isExtraCostCompensation === undefined ||
              Boolean(r.isExtraCostCompensation) === where.isExtraCostCompensation),
        );
        return {
          _sum: {
            amountVnd: list.length ? list.reduce((s, r) => s + r.amountVnd, 0n) : null,
          },
        };
      },
    },
    consumedEvent: {
      findUnique: async ({ where }: any) => consumed.get(where.eventId) ?? null,
      create: async ({ data }: any) => {
        consumed.set(data.eventId, data);
        return data;
      },
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const item of data) {
          if (!consumed.has(item.eventId)) {
            consumed.set(item.eventId, item);
            count += 1;
          }
        }
        return { count };
      },
    },
    failedInboundEvent: {
      findUnique: async () => null,
      upsert: async ({ create }: any) => create,
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
    },
    outboxEvent: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), status: 'pending', createdAt: new Date(), ...data };
        outbox.push(row);
        return row;
      },
    },
    adminAuditLog: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        audits.push(row);
        return row;
      },
    },
  };

  client.$transaction = async (arg: any) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    const prev = lockChain;
    let release!: () => void;
    lockChain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      return await arg(client);
    } finally {
      release();
    }
  };

  return { client, payments, settlements, extraCharges, refunds, outbox };
}

function createInMemoryOrderStore() {
  const requests = new Map<string, Record<string, any>>();
  const proposals = new Map<string, Record<string, any>>();
  const orders = new Map<string, Record<string, any>>();
  const evidences = new Map<string, Record<string, any>>();
  const extraCosts = new Map<string, Record<string, any>>();
  const claimTombstones = new Map<string, Record<string, any>>();
  const history: Array<Record<string, any>> = [];
  const resolutions = new Map<string, Record<string, any>>();
  const consumed = new Set<string>();
  const outbox: Array<Record<string, any>> = [];
  let orderLockChain = Promise.resolve();

  const hydrateOrder = (o: Record<string, any>, include: any = {}) => ({
    ...o,
    ...(include.evidences
      ? { evidences: [...evidences.values()].filter((e) => e.orderId === o.id) }
      : {}),
    ...(include.statusHistory
      ? { statusHistory: history.filter((h) => h.orderId === o.id) }
      : {}),
    ...(include.extraCosts
      ? {
          extraCosts: [...extraCosts.values()]
            .filter((c) => c.orderId === o.id)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        }
      : {}),
    ...(include.serviceRequest
      ? { serviceRequest: requests.get(o.serviceRequestId) ?? null }
      : {}),
    ...(include.bookingProposal
      ? { bookingProposal: proposals.get(o.bookingProposalId) ?? null }
      : {}),
  });

  const prisma: Record<string, any> = {
    $queryRaw: async () => [{ id: 'ok' }],
    serviceRequest: {
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          status: 'open_for_bidding',
          addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
          latitude: new OrderPrisma.Decimal('16.06'),
          longitude: new OrderPrisma.Decimal('108.21'),
          version: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        requests.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: any) => requests.get(where.id) ?? null,
      update: async ({ where, data }: any) => {
        const found = requests.get(where.id)!;
        const { version, ...rest } = data;
        Object.assign(found, rest);
        if (version?.increment) found.version += version.increment;
        return found;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of requests.values()) {
          if (matchesScalar(r.id, where.id) && matchesScalar(r.status, where.status)) {
            const { version, ...rest } = data;
            Object.assign(r, rest);
            if (version?.increment) r.version += version.increment;
            count += 1;
          }
        }
        return { count };
      },
    },
    bookingProposal: {
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          status: 'proposed',
          revisionNumber: 1,
          version: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          agreedPrice: new OrderPrisma.Decimal(String(data.agreedPrice)),
        };
        proposals.set(row.id, row);
        return row;
      },
      findUnique: async ({ where, include }: any) => {
        const found = proposals.get(where.id) ?? null;
        if (!found) return null;
        return include?.serviceRequest
          ? { ...found, serviceRequest: requests.get(found.serviceRequestId) ?? null }
          : found;
      },
      update: async ({ where, data }: any) => {
        const found = proposals.get(where.id)!;
        const { version, ...rest } = data;
        Object.assign(found, rest);
        if (version?.increment) found.version += version.increment;
        return found;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const p of proposals.values()) {
          if (
            matchesScalar(p.id, where.id) &&
            matchesScalar(p.serviceRequestId, where.serviceRequestId) &&
            matchesScalar(p.status, where.status)
          ) {
            const { version, ...rest } = data;
            Object.assign(p, rest);
            if (version?.increment) p.version += version.increment;
            count += 1;
          }
        }
        return { count };
      },
    },
    order: {
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          status: data.status ?? 'created',
          paymentState: data.paymentState ?? 'unpaid',
          paymentFlow: data.paymentFlow ?? 'upfront_escrow',
          settlementClaimState: data.settlementClaimState ?? 'none',
          settlementClaimId: data.settlementClaimId ?? null,
          settlementClaimedAt: data.settlementClaimedAt ?? null,
          settlementClaimGeneration: data.settlementClaimGeneration ?? 0,
          settledAt: data.settledAt ?? null,
          extraCostsTotal: new OrderPrisma.Decimal(String(data.extraCostsTotal ?? 0)),
          currency: 'VND',
          startedAt: null,
          finishedAt: null,
          completedAt: data.completedAt ?? null,
          firstCompletedAt: data.firstCompletedAt ?? null,
          cancelledAt: null,
          cancellationReason: null,
          cancelledByUserId: null,
          disputedAt: null,
          disputeReason: null,
          disputePreviousStatus: null,
          reworkCount: 0,
          version: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          agreedPrice: new OrderPrisma.Decimal(String(data.agreedPrice)),
        };
        orders.set(row.id, row);
        return row;
      },
      findUnique: async ({ where, include }: any) => {
        if (where.id) {
          const found = orders.get(where.id);
          return found ? hydrateOrder(found, include) : null;
        }
        for (const o of orders.values()) {
          if (where.serviceRequestId && o.serviceRequestId === where.serviceRequestId) {
            return hydrateOrder(o, include);
          }
          if (where.bookingProposalId && o.bookingProposalId === where.bookingProposalId) {
            return hydrateOrder(o, include);
          }
        }
        return null;
      },
      findUniqueOrThrow: async ({ where, include }: any) => {
        const found = await prisma.order.findUnique({ where, include });
        if (!found) throw new Error('Order missing');
        return found;
      },
      update: async ({ where, data, include }: any) => {
        const found = orders.get(where.id)!;
        const { version, reworkCount, extraCostsTotal, ...rest } = data;
        Object.assign(found, rest, { updatedAt: new Date() });
        if (extraCostsTotal !== undefined) {
          found.extraCostsTotal = new OrderPrisma.Decimal(String(extraCostsTotal));
        }
        if (version?.increment) found.version += version.increment;
        if (reworkCount?.increment) found.reworkCount += reworkCount.increment;
        return hydrateOrder(found, include);
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const o of orders.values()) {
          if (
            matchesScalar(o.id, where.id) &&
            (where.status === undefined || matchesScalar(o.status, where.status)) &&
            (where.version === undefined || o.version === where.version)
          ) {
            const { version, reworkCount, ...rest } = data;
            Object.assign(o, rest, { updatedAt: new Date() });
            if (version?.increment) o.version += version.increment;
            if (reworkCount?.increment) o.reworkCount += reworkCount.increment;
            count += 1;
          }
        }
        return { count };
      },
    },
    orderEvidence: {
      count: async ({ where }: any) =>
        [...evidences.values()].filter(
          (e) =>
            matchesScalar(e.orderId, where.orderId) &&
            matchesScalar(e.evidenceType, where.evidenceType),
        ).length,
      findFirst: async ({ where }: any) => {
        for (const e of evidences.values()) {
          if (
            (where.id === undefined || e.id === where.id) &&
            (where.orderId === undefined || e.orderId === where.orderId) &&
            (where.evidenceType === undefined || e.evidenceType === where.evidenceType) &&
            (where.mediaUrl === undefined || e.mediaUrl === where.mediaUrl) &&
            (where.clientEvidenceId === undefined || e.clientEvidenceId === where.clientEvidenceId)
          ) {
            return e;
          }
        }
        return null;
      },
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        evidences.set(row.id, row);
        return row;
      },
    },
    orderExtraCost: {
      create: async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          status: 'pending_approval',
          paymentState: 'unpaid',
          activePaymentAttemptId: null,
          paymentReservedAt: null,
          approvedAt: null,
          rejectedAt: null,
          rejectionNote: null,
          paidAt: null,
          cancelledAt: null,
          version: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          amount: new OrderPrisma.Decimal(String(data.amount)),
        };
        extraCosts.set(row.id, row);
        return row;
      },
      findFirst: async ({ where }: any) => {
        for (const c of extraCosts.values()) {
          if (
            matchesScalar(c.id, where.id) &&
            matchesScalar(c.orderId, where.orderId)
          ) {
            return c;
          }
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }: any) => {
        const found = extraCosts.get(where.id);
        if (!found) throw new Error('Extra cost missing');
        return found;
      },
      findMany: async ({ where }: any) =>
        [...extraCosts.values()]
          .filter((c) => matchesScalar(c.orderId, where.orderId))
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      update: async ({ where, data }: any) => {
        const found = extraCosts.get(where.id)!;
        const { version, ...rest } = data;
        Object.assign(found, rest, { updatedAt: new Date() });
        if (version?.increment) found.version += version.increment;
        return found;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const c of extraCosts.values()) {
          const matchesOr = !Array.isArray(where.OR)
            ? true
            : where.OR.some(
                (branch: any) =>
                  matchesScalar(c.status, branch.status) &&
                  matchesScalar(c.paymentState, branch.paymentState) &&
                  (branch.activePaymentAttemptId === undefined ||
                    matchesScalar(c.activePaymentAttemptId ?? null, branch.activePaymentAttemptId)),
              );
          if (
            matchesScalar(c.id, where.id) &&
            matchesScalar(c.orderId, where.orderId) &&
            matchesScalar(c.status, where.status) &&
            matchesOr
          ) {
            const { version, ...rest } = data;
            Object.assign(c, rest, { updatedAt: new Date() });
            if (version?.increment) c.version += version.increment;
            count += 1;
          }
        }
        return { count };
      },
      count: async ({ where }: any) =>
        [...extraCosts.values()].filter((c) => {
          if (!matchesScalar(c.orderId, where.orderId)) return false;
          if (where.OR) {
            return where.OR.some(
              (branch: any) =>
                matchesScalar(c.status, branch.status) &&
                matchesScalar(c.paymentState, branch.paymentState),
            );
          }
          return (
            matchesScalar(c.status, where.status) &&
            matchesScalar(c.paymentState, where.paymentState)
          );
        }).length,
      aggregate: async ({ where }: any) => {
        const list = [...extraCosts.values()].filter(
          (c) =>
            matchesScalar(c.orderId, where.orderId) &&
            matchesScalar(c.status, where.status) &&
            matchesScalar(c.paymentState, where.paymentState),
        );
        return {
          _sum: {
            amount: list.length
              ? list.reduce(
                  (sum, c) => sum.plus(c.amount),
                  new OrderPrisma.Decimal(0),
                )
              : null,
          },
        };
      },
    },
    orderStatusHistory: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        history.push(row);
        return row;
      },
    },
    orderDisputeResolution: {
      count: async ({ where }: any) =>
        [...resolutions.values()].filter(
          (r) =>
            matchesScalar(r.orderId, where.orderId) &&
            matchesScalar(r.state, where.state),
        ).length,
      findFirst: async ({ where }: any) => {
        for (const r of resolutions.values()) {
          if (
            (where.idempotencyKey && r.idempotencyKey === where.idempotencyKey) ||
            (where.orderId &&
              r.orderId === where.orderId &&
              matchesScalar(r.state, where.state))
          ) {
            return r;
          }
        }
        return null;
      },
      findUnique: async ({ where }: any) => {
        if (where.id) return resolutions.get(where.id) ?? null;
        if (where.idempotencyKey) {
          for (const r of resolutions.values()) {
            if (r.idempotencyKey === where.idempotencyKey) return r;
          }
        }
        return null;
      },
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? randomUUID(),
          refundId: null,
          completedAt: null,
          failureReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        resolutions.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const found = resolutions.get(where.id)!;
        return Object.assign(found, data, { updatedAt: new Date() });
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of resolutions.values()) {
          if (matchesScalar(r.id, where.id) && matchesScalar(r.state, where.state)) {
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    consumedEvent: {
      findUnique: async ({ where }: any) =>
        consumed.has(where.eventId) ? { eventId: where.eventId } : null,
      create: async ({ data }: any) => {
        if (consumed.has(data.eventId)) {
          const err: any = new Error('Unique');
          err.code = 'P2002';
          throw err;
        }
        consumed.add(data.eventId);
        return data;
      },
    },
    outboxEvent: {
      create: async ({ data }: any) => {
        const row = { id: randomUUID(), status: 'pending', createdAt: new Date(), ...data };
        outbox.push(row);
        return row;
      },
    },
    orderSettlementClaimTombstone: {
      findUnique: async ({ where }: any) => {
        const key = `${where.orderId_claimId.orderId}::${where.orderId_claimId.claimId}`;
        return claimTombstones.get(key) ?? null;
      },
      upsert: async ({ where, create, update }: any) => {
        const key = `${where.orderId_claimId.orderId}::${where.orderId_claimId.claimId}`;
        const existing = claimTombstones.get(key);
        if (existing) {
          return Object.assign(existing, update);
        }
        const row = {
          id: randomUUID(),
          releasedAt: new Date(),
          ...create,
        };
        claimTombstones.set(key, row);
        return row;
      },
    },
  };

  prisma.$transaction = async (cb: (tx: any) => Promise<any>) => {
    const prev = orderLockChain;
    let release!: () => void;
    orderLockChain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      return await cb(prisma);
    } finally {
      release();
    }
  };
  return { prisma, orders, extraCosts, claimTombstones, resolutions, outbox };
}

describe('HG-99 Cross-Service E2E Scenarios (Real NestJS HTTP + Stateful Ledger + Event Bus)', () => {
  const savedHoldMs = process.env.SETTLEMENT_HOLD_MS;
  const savedInternalSecret = process.env.INTERNAL_SERVICE_SECRET;
  const apps: INestApplication[] = [];
  const adminId = randomUUID();
  const ruleId = randomUUID();

  let walletStore: ReturnType<typeof createInMemoryWalletStore>;
  let paymentStore: ReturnType<typeof createInMemoryPaymentStore>;
  let orderStore: ReturnType<typeof createInMemoryOrderStore>;

  let ordersService: OrdersService;
  let paymentOrders: PaymentOrdersService;
  let paymentQuery: PaymentQueryService;
  let settlementDisbursement: SettlementDisbursementService;
  let refundsService: RefundsService;
  let paymentInbox: PaymentInboxService;
  let orderEventsService: OrderEventsService;
  let orderPaymentConsumer: PaymentEventsConsumer;
  let walletLedger: WalletLedgerService;
  let walletDebitService: PaymentDebitService;
  let orderEligibilityClientRef: OrderEligibilityClient;
  let walletClientRef: WalletClient;
  let paymentDbRef: PaymentPrismaService;
  let paymentOutboxRef: PaymentOutboxService;
  let sharedTestConfig: {
    internalServiceSecret: string;
    apiPrefix: string;
    upstreamTimeoutMs: number;
    getUrl: (key: string) => string;
    get: (key: string) => string | undefined;
  };

  async function drainEvents() {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const evt of orderStore.outbox.filter((e) => e.status === 'pending')) {
        evt.status = 'published';
        progressed = true;
        const envelope = { eventId: evt.id, eventType: evt.eventType, data: evt.payload, payload: evt.payload };
        if (
          [
            'order.created',
            'order.completed',
            'order.cancelled',
            'order.warranty.completed',
            'order.disputed',
            'order.dispute.resolved',
            'order.extra_cost.approved',
            'order.extra_cost.cancelled',
            'order.dispute.decision.recorded',
          ].includes(evt.eventType)
        ) {
          await paymentInbox.handle(evt.eventType, envelope);
          if (evt.eventType === 'order.cancelled') {
            await orderEventsService.executeCancelRefundAfterInbox(envelope);
          }
          if (evt.eventType === 'order.extra_cost.cancelled') {
            await orderEventsService.executeExtraCostCompensationAfterInbox(envelope);
          }
          if (evt.eventType === 'order.dispute.decision.recorded') {
            const resId = (evt.payload as any).resolutionId;
            const ref = await paymentStore.client.refund.findUnique({
              where: { disputeResolutionId: resId },
            });
            if (ref && ['needs_review', 'processing'].includes(ref.status)) {
              await refundsService.execute(ref.id);
            }
          }
        }
      }

      for (const evt of paymentStore.outbox.filter((e) => e.status === 'pending')) {
        evt.status = 'published';
        progressed = true;
        const envelope = { eventId: evt.id, eventType: evt.eventType, payload: evt.payload, data: evt.payload };
        if (evt.eventType === 'payment.succeeded') {
          await orderPaymentConsumer.handlePaymentSucceeded(envelope as never);
        } else if (evt.eventType === 'payment.failed') {
          await orderPaymentConsumer.handlePaymentFailed(envelope as never);
        } else if (evt.eventType === 'payment.refunded') {
          await orderPaymentConsumer.handlePaymentRefunded(envelope as never);
        } else if (evt.eventType === 'payment.extra_cost.succeeded') {
          await orderPaymentConsumer.handlePaymentExtraCostSucceeded(envelope as never);
        } else if (evt.eventType === 'payment.extra_cost.failed') {
          await orderPaymentConsumer.handlePaymentExtraCostFailed(envelope as never);
        } else if (evt.eventType === 'payment.settled') {
          await orderPaymentConsumer.handlePaymentSettled(envelope as never);
        } else if (evt.eventType === 'payment.dispute.refund.completed') {
          await orderPaymentConsumer.handleDisputeRefundCompleted(envelope as never);
        } else if (evt.eventType === 'payment.dispute.refund.needs_review') {
          await orderPaymentConsumer.handleDisputeRefundNeedsReview(envelope as never);
        }
      }
    }
  }

  async function walletBalance(opts: { userId?: string; systemKey?: string }): Promise<bigint> {
    const found = await walletStore.prisma.wallet.findUnique({ where: opts });
    return found?.balance ?? 0n;
  }

  async function createOrderThroughProposal(
    customerUserId: string,
    workerUserId: string,
    agreedPrice: number,
  ) {
    const serviceId = randomUUID();
    const req = await orderStore.prisma.serviceRequest.create({
      data: {
        requestCode: `REQ-${randomUUID().slice(0, 8)}`,
        customerUserId,
        serviceId,
        status: 'open_for_bidding',
      },
    });
    const prop = await orderStore.prisma.bookingProposal.create({
      data: {
        serviceRequestId: req.id,
        customerUserId,
        workerUserId,
        selectionSource: 'bid',
        agreedPrice,
        agreedScope: 'Vệ sinh và sửa điều hòa âm trần',
        status: 'proposed',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const order = await ordersService.acceptProposal(prop.id, workerUserId);
    await drainEvents();
    return order;
  }

  beforeAll(async () => {
    process.env.SETTLEMENT_HOLD_MS = String(HOLD_MS);
    process.env.INTERNAL_SERVICE_SECRET = SECRET;

    walletStore = createInMemoryWalletStore();
    paymentStore = createInMemoryPaymentStore(ruleId);
    orderStore = createInMemoryOrderStore();

    walletLedger = new WalletLedgerService(walletStore.prisma as unknown as WalletPrismaService);
    const walletProvisioning = new WalletProvisioningService(
      walletStore.prisma as unknown as WalletPrismaService,
    );
    await walletProvisioning.onModuleInit();

    const urls: Record<string, string> = {};
    const sharedConfig = {
      internalServiceSecret: SECRET,
      apiPrefix: 'api/v1',
      upstreamTimeoutMs: 3000,
      getUrl: (key: string) => urls[key] ?? '',
      get: (key: string) =>
        key === 'INTERNAL_SERVICE_SECRET' ? SECRET : undefined,
    };
    sharedTestConfig = sharedConfig;
    walletDebitService = new PaymentDebitService(walletLedger);

    const walletMod = await Test.createTestingModule({
      controllers: [PaymentDebitController, RefundAdjustmentController],
      providers: [
        { provide: ConfigService, useValue: sharedConfig },
        { provide: PaymentDebitService, useValue: walletDebitService },
        { provide: RefundAdjustmentService, useValue: new RefundAdjustmentService(walletLedger) },
      ],
    }).compile();
    const walletApp = walletMod.createNestApplication();
    walletApp.setGlobalPrefix('api/v1');
    walletApp.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    walletApp.useGlobalInterceptors(new BigIntSerializerInterceptor());
    await walletApp.listen(0, '127.0.0.1');
    apps.push(walletApp);
    urls.WALLET_SERVICE_URL = await walletApp.getUrl();

    const orderMod = await Test.createTestingModule({
      controllers: [InternalOrderController],
      providers: [
        { provide: ConfigService, useValue: sharedConfig },
        { provide: OrderPrismaService, useValue: orderStore.prisma },
        InternalSecretGuard,
        CatalogPricingClient,
        InternalOrderService,
      ],
    }).compile();
    const orderApp = orderMod.createNestApplication();
    orderApp.setGlobalPrefix('api/v1');
    await orderApp.listen(0, '127.0.0.1');
    apps.push(orderApp);
    urls.ORDER_SERVICE_URL = await orderApp.getUrl();

    const paymentDb = { client: paymentStore.client } as unknown as PaymentPrismaService;
    paymentQuery = new PaymentQueryService(paymentDb);
    const paymentMod = await Test.createTestingModule({
      controllers: [PaymentInternalController],
      providers: [
        { provide: ConfigService, useValue: sharedConfig },
        { provide: PaymentQueryService, useValue: paymentQuery },
      ],
    }).compile();
    const paymentApp = paymentMod.createNestApplication();
    paymentApp.setGlobalPrefix('api/v1');
    await paymentApp.listen(0, '127.0.0.1');
    apps.push(paymentApp);
    urls.PAYMENT_SERVICE_URL = await paymentApp.getUrl();

    const orderOutbox = new OrderOutboxRepository(
      orderStore.prisma as unknown as OrderPrismaService,
    );
    const refundPreflightClient = new PaymentRefundClient(sharedConfig as never);
    ordersService = new OrdersService(
      orderStore.prisma as unknown as OrderPrismaService,
      orderOutbox,
      refundPreflightClient,
      { verifyProposalSource: async () => undefined } as never,
    );
    orderPaymentConsumer = new PaymentEventsConsumer(
      orderStore.prisma as unknown as OrderPrismaService,
      new ConsumedEventRepository(orderStore.prisma as unknown as OrderPrismaService),
      orderOutbox,
    );

    const walletClient = new WalletClient(sharedConfig as never);
    const orderEligibilityClient = new OrderEligibilityClient(sharedConfig as never);
    const paymentOutbox = new PaymentOutboxService(paymentDb);
    walletClientRef = walletClient;
    orderEligibilityClientRef = orderEligibilityClient;
    paymentDbRef = paymentDb;
    paymentOutboxRef = paymentOutbox;
    const adminAudit = new AdminAuditService(paymentDb);
    refundsService = new RefundsService(paymentDb, adminAudit, walletClient, paymentOutbox);
    paymentInbox = new PaymentInboxService(paymentDb, {
      ack: () => undefined,
      nack: () => undefined,
    } as never);
    orderEventsService = new OrderEventsService(
      paymentInbox,
      new CommissionRuleService(),
      paymentOutbox,
      paymentDb,
      refundsService,
    );
    orderEventsService.onModuleInit();
    new DisputeRefundService(
      paymentInbox,
      paymentDb,
      paymentOutbox,
      adminAudit,
      refundsService,
    ).onModuleInit();

    paymentOrders = new PaymentOrdersService(
      paymentDb,
      orderEligibilityClient,
      walletClient,
      paymentOutbox,
      paymentQuery,
      refundsService,
    );
    settlementDisbursement = new SettlementDisbursementService(
      paymentDb,
      orderEligibilityClient,
      walletClient,
      paymentOutbox,
    );
  });

  afterAll(async () => {
    for (const app of apps.reverse()) await app.close();
    if (savedHoldMs === undefined) delete process.env.SETTLEMENT_HOLD_MS;
    else process.env.SETTLEMENT_HOLD_MS = savedHoldMs;
    if (savedInternalSecret === undefined) delete process.env.INTERNAL_SERVICE_SECRET;
    else process.env.INTERNAL_SERVICE_SECRET = savedInternalSecret;
  });

  it('Scenario 1: Happy Path — blocks start before payment, holds Point payment in ORDER_ESCROW, withholds payout before SETTLEMENT_HOLD_MS, and auto-disburses after SETTLEMENT_HOLD_MS', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 500000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });
    const escrowBefore = await walletBalance({ systemKey: 'ORDER_ESCROW' });
    const feeBefore = await walletBalance({ systemKey: 'PLATFORM_FEES' });

    const order = await createOrderThroughProposal(customerId, workerId, 300000);
    expect(order).toMatchObject({ status: 'created', paymentState: 'unpaid' });

    await ordersService.confirmReadiness(order.id, workerId);
    // Worker tries start before payment -> 409 INVALID_STATE_TRANSITION
    await expect(ordersService.start(order.id, workerId)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'INVALID_STATE_TRANSITION' }),
    });

    // Cash method is rejected with 409
    await expect(
      paymentOrders.open(customerId, { orderId: order.id, method: 'cash' }),
    ).rejects.toMatchObject({ status: 409 });

    // Customer pays upfront with Points -> held in ORDER_ESCROW, worker still 0
    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();

    expect(await walletBalance({ userId: customerId })).toBe(200000n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBefore + 300000n);
    expect(await walletBalance({ userId: workerId })).toBe(0n);

    const paidView = await paymentQuery.findByOrder(order.id, customerId);
    expect(paidView).toMatchObject({
      status: 'succeeded',
      escrowStatus: 'held',
      settlement: expect.objectContaining({ status: 'pending', releaseAt: null, settledAt: null }),
    });

    // Worker executes and completes order
    await ordersService.start(order.id, workerId);
    await ordersService.addEvidence(order.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/work-1.jpg',
    });
    await ordersService.finish(order.id, workerId);
    await ordersService.confirmCompletion(order.id, customerId);
    await drainEvents();

    // Immediately after completion (< SETTLEMENT_HOLD_MS): still held, 0 settled
    expect(await settlementDisbursement.processDueSettlements()).toBe(0);
    expect(await walletBalance({ userId: workerId })).toBe(0n);

    // Wait past SETTLEMENT_HOLD_MS -> auto-disburses 270k workerEarning + 30k platformFee
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();

    expect(await walletBalance({ userId: workerId })).toBe(270000n);
    expect(await walletBalance({ systemKey: 'PLATFORM_FEES' })).toBe(feeBefore + 30000n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBefore);

    const settledView = await paymentQuery.findByOrder(order.id, workerId);
    expect(settledView).toMatchObject({
      escrowStatus: 'released',
      settlement: expect.objectContaining({
        status: 'settled',
        grossAmount: '300000',
        workerEarning: '270000',
        platformFee: '30000',
      }),
    });
  });

  it('Scenario 2: Insufficient customer wallet balance marks payment/order failed and blocks worker start', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 50000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });

    const order = await createOrderThroughProposal(customerId, workerId, 200000);
    await ordersService.confirmReadiness(order.id, workerId);

    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    const afterFail = await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();

    expect(afterFail.status).toBe('failed');
    const syncedOrder = await ordersService.findById(order.id, customerId);
    expect(syncedOrder.paymentState).toBe('failed');

    await expect(ordersService.start(order.id, workerId)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'INVALID_STATE_TRANSITION' }),
    });
  });

  it('Scenario 3: Upfront extra costs — blocks finish/completion while unpaid, accumulates into ORDER_ESCROW & recalculates settlement on final total, and allows cancel escape on shortfall', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 450000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });
    const escrowBefore = await walletBalance({ systemKey: 'ORDER_ESCROW' });

    // Base 300k paid -> customer remaining 150k
    const order = await createOrderThroughProposal(customerId, workerId, 300000);
    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();

    await ordersService.confirmReadiness(order.id, workerId);
    await ordersService.start(order.id, workerId);
    await ordersService.addEvidence(order.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/work-extra.jpg',
    });

    // Extra cost #1: 100k -> approved -> finish is blocked until paid!
    const extra1 = await ordersService.createExtraCost(order.id, workerId, {
      itemName: 'Thay ống đồng 2m',
      amount: 100000,
      reason: 'Ống cũ bị rò gas cần thay mới',
    });
    await ordersService.approveExtraCost(order.id, extra1.id, customerId);
    await drainEvents();

    await expect(ordersService.finish(order.id, workerId)).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'INVALID_STATE_TRANSITION' }),
    });

    // Customer pays Extra cost #1 (100k) -> customer remaining 50k, total escrow for order = 400k
    await paymentOrders.payExtraCostWithPoints(customerId, opened.id, extra1.id);
    await drainEvents();

    // Extra cost #2: 120k -> approved -> customer only has 50k -> fails INSUFFICIENT_FUNDS -> cancelled to avoid deadlock!
    const extra2 = await ordersService.createExtraCost(order.id, workerId, {
      itemName: 'Vệ sinh dàn nóng phụ',
      amount: 120000,
      reason: 'Phát sinh dàn phụ trên mái',
    });
    await ordersService.approveExtraCost(order.id, extra2.id, customerId);
    await drainEvents();

    await paymentOrders.payExtraCostWithPoints(customerId, opened.id, extra2.id);
    await drainEvents();
    const afterFailedExtra = await ordersService.findById(order.id, customerId);
    expect(afterFailedExtra.hasUnpaidApprovedExtraCosts).toBe(true);
    await expect(ordersService.finish(order.id, workerId)).rejects.toMatchObject({ status: 409 });

    // Cancel extra2 -> deadlock cleared!
    await ordersService.cancelExtraCost(order.id, extra2.id, customerId);
    await drainEvents();

    await ordersService.finish(order.id, workerId);
    const completed = await ordersService.confirmCompletion(order.id, customerId);
    await drainEvents();

    expect(completed).toMatchObject({
      status: 'completed',
      agreedPrice: '300000',
      extraCostsTotal: '100000',
      finalTotalAmount: '400000',
    });

    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();

    // Final total 400k -> workerEarning 360k, platformFee 40k
    expect(await walletBalance({ userId: workerId })).toBe(360000n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBefore);
  });

  it('Scenario 4: Cancelling a paid order in created/confirmed auto-refunds 100% from ORDER_ESCROW to customer wallet', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 250000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });
    const escrowBefore = await walletBalance({ systemKey: 'ORDER_ESCROW' });

    const order = await createOrderThroughProposal(customerId, workerId, 250000);
    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();

    expect(await walletBalance({ userId: customerId })).toBe(0n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBefore + 250000n);

    await ordersService.cancel(order.id, customerId, { reason: 'Đổi lịch đột xuất' });
    await drainEvents();

    expect(await walletBalance({ userId: customerId })).toBe(250000n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBefore);
    expect((await ordersService.findById(order.id, customerId)).paymentState).toBe('refunded');
    expect(await paymentQuery.findByOrder(order.id, customerId)).toMatchObject({
      status: 'refunded',
      escrowStatus: 'refunded',
      settlement: expect.objectContaining({ status: 'cancelled' }),
    });
  });

  it('Scenario 5: HG-82 disputes within 36h freeze ORDER_ESCROW and support full refund, partial refund + net settlement, dismiss, and rework + warranty 36h', async () => {
    const escrowBaseline = await walletBalance({ systemKey: 'ORDER_ESCROW' });

    async function completedEscrowOrder(price = 200000) {
      const customerId = randomUUID();
      const workerId = randomUUID();
      await walletStore.prisma.wallet.create({
        data: { userId: customerId, balance: BigInt(price) },
      });
      await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });
      const order = await createOrderThroughProposal(customerId, workerId, price);
      const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
      await paymentOrders.payWithPoints(customerId, opened.id);
      await drainEvents();
      await ordersService.confirmReadiness(order.id, workerId);
      await ordersService.start(order.id, workerId);
      await ordersService.addEvidence(order.id, workerId, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/done.jpg',
      });
      await ordersService.finish(order.id, workerId);
      await ordersService.confirmCompletion(order.id, customerId);
      await drainEvents();
      return { order, customerId, workerId, paymentId: opened.id };
    }

    // 5a. Dismiss: freezes past HOLD_MS, then unfreezes & disburses to worker
    const d1 = await completedEscrowOrder(200000);
    await ordersService.dispute(d1.order.id, d1.customerId, { reason: 'Kiểm tra lại chất lượng' });
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(0);
    expect((await paymentQuery.findById(d1.paymentId, d1.customerId)).escrowStatus).toBe(
      'frozen_dispute',
    );

    await ordersService.resolveCompletedDispute(
      d1.order.id,
      adminId,
      { action: 'dismiss', resolutionNote: 'Thợ đã làm đúng cam kết', idempotencyKey: randomUUID() },
      ['Admin'],
    );
    await drainEvents();
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    expect(await walletBalance({ userId: d1.workerId })).toBe(180000n);

    // 5b. Full refund from ORDER_ESCROW
    const d2 = await completedEscrowOrder(200000);
    await ordersService.dispute(d2.order.id, d2.customerId, { reason: 'Không khắc phục được lỗi' });
    await drainEvents();
    await ordersService.resolveCompletedDispute(
      d2.order.id,
      adminId,
      { action: 'refund', resolutionNote: 'Hoàn 100% từ escrow', idempotencyKey: randomUUID() },
      ['Admin'],
    );
    await drainEvents();
    expect(await walletBalance({ userId: d2.customerId })).toBe(200000n);
    expect(await walletBalance({ userId: d2.workerId })).toBe(0n);
    expect((await paymentQuery.findById(d2.paymentId, d2.customerId)).settlement?.status).toBe(
      'cancelled',
    );

    // 5c. Partial refund (50k of 200k) -> 50k back to customer, remaining 150k net (135k worker + 15k fee) disbursed after hold
    const d3 = await completedEscrowOrder(200000);
    await ordersService.dispute(d3.order.id, d3.customerId, { reason: 'Thiếu 1 hạng mục nhỏ' });
    await drainEvents();
    await ordersService.resolveCompletedDispute(
      d3.order.id,
      adminId,
      {
        action: 'refund',
        refundAmountVnd: '50000',
        resolutionNote: 'Hoàn một phần 50k',
        idempotencyKey: randomUUID(),
      },
      ['Admin'],
    );
    await drainEvents();
    expect(await walletBalance({ userId: d3.customerId })).toBe(50000n);
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    expect(await walletBalance({ userId: d3.workerId })).toBe(135000n);

    // 5d. Rework: stays frozen until warranty.completed + HOLD_MS
    const d4 = await completedEscrowOrder(200000);
    await ordersService.dispute(d4.order.id, d4.customerId, { reason: 'Cần bảo hành siết lại ốc' });
    await drainEvents();
    await ordersService.resolveCompletedDispute(
      d4.order.id,
      adminId,
      { action: 'rework', resolutionNote: 'Yêu cầu thợ bảo hành lại', idempotencyKey: randomUUID() },
      ['Admin'],
    );
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(0);

    await ordersService.finish(d4.order.id, d4.workerId);
    await ordersService.confirmCompletion(d4.order.id, d4.customerId);
    await drainEvents();
    expect(await settlementDisbursement.processDueSettlements()).toBe(0);
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    expect(await walletBalance({ userId: d4.workerId })).toBe(180000n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(escrowBaseline);
  });

  it('Scenario 6: HG-82 dispute after 36h settlement (within 7 days) recovers proportionally from worker + PLATFORM_FEES', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 200000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });

    const order = await createOrderThroughProposal(customerId, workerId, 200000);
    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();
    await ordersService.confirmReadiness(order.id, workerId);
    await ordersService.start(order.id, workerId);
    await ordersService.addEvidence(order.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/settled-dispute.jpg',
    });
    await ordersService.finish(order.id, workerId);
    await ordersService.confirmCompletion(order.id, customerId);
    await drainEvents();

    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();
    expect(await walletBalance({ userId: workerId })).toBe(180000n);
    const feeBeforeRefund = await walletBalance({ systemKey: 'PLATFORM_FEES' });

    // Dispute opened on Day 2 (after settlement) -> Admin refunds 100,000 VND (90k from worker, 10k from PLATFORM_FEES)
    await ordersService.dispute(order.id, customerId, {
      reason: 'Phát hiện lỗi tái phát ngày thứ 2',
    });
    await drainEvents();
    await ordersService.resolveCompletedDispute(
      order.id,
      adminId,
      {
        action: 'refund',
        refundAmountVnd: '100000',
        resolutionNote: 'Hoàn 50% sau giải ngân',
        idempotencyKey: randomUUID(),
      },
      ['Admin'],
    );
    await drainEvents();

    expect(await walletBalance({ userId: customerId })).toBe(100000n);
    expect(await walletBalance({ userId: workerId })).toBe(90000n);
    expect(await walletBalance({ systemKey: 'PLATFORM_FEES' })).toBe(feeBeforeRefund - 10000n);
  });

  it('Scenario 7: Non-retroactivity on legacy completed orders, escrow conservation invariant, and static DDL migration audit', async () => {
    // 7a. Legacy settled/receivable orders with releaseAt = null are never touched by SettlementDisbursementService
    const legacyCustomer = randomUUID();
    const legacyWorker = randomUUID();
    const legacyPayment = await paymentStore.client.payment.create({
      data: {
        orderId: randomUUID(),
        customerUserId: legacyCustomer,
        workerUserId: legacyWorker,
        baseAmount: 150000n,
        amount: 150000n,
        commissionRuleId: ruleId,
        commissionRatePercent: '10.00',
        platformFee: 15000n,
        workerEarning: 135000n,
        method: 'point',
        status: 'succeeded',
        orderCompletedAt: new Date('2026-10-15T00:00:00.000Z'),
        paidAt: new Date('2026-10-15T00:05:00.000Z'),
      },
    });
    const legacySettlement = await paymentStore.client.paymentSettlement.create({
      data: {
        paymentId: legacyPayment.id,
        status: 'settled',
        grossAmount: 150000n,
        platformFee: 15000n,
        workerEarning: 135000n,
        releaseAt: null,
        settledAt: new Date('2026-10-15T00:05:00.000Z'),
      },
    });

    expect(await settlementDisbursement.processDueSettlements(20, new Date('2027-01-01'))).toBe(0);
    expect(legacySettlement.status).toBe('settled');
    expect(legacySettlement.releaseAt).toBeNull();

    // Verify ORDER_ESCROW balance equals exact sum of remaining pending escrow settlements
    const pendingEscrowSum = [...paymentStore.settlements.values()]
      .filter((s) => s.status === 'pending')
      .reduce((sum, s) => sum + s.grossAmount, 0n);
    expect(await walletBalance({ systemKey: 'ORDER_ESCROW' })).toBe(pendingEscrowSum);

    // 7b. Static DDL audit of both HG-99 migration SQL files against DATABASE_CHANGES.md contracts
    const repoBackend = path.resolve(import.meta.dirname, '../../..');
    const orderMigrationSql = await readFile(
      path.join(
        repoBackend,
        'apps/order-service/prisma/migrations/20261129210000_hg99_order_extra_costs/migration.sql',
      ),
      'utf8',
    );
    const paymentMigrationSql = await readFile(
      path.join(
        repoBackend,
        'apps/payment-service/prisma/migrations/20261129100000_hg99_escrow_settlement_and_extra_charges/migration.sql',
      ),
      'utf8',
    );

    expect(orderMigrationSql).toContain('CREATE TYPE "order_service"."ExtraCostStatus"');
    expect(orderMigrationSql).toContain('CREATE TYPE "order_service"."PaymentFlow"');
    expect(orderMigrationSql).toContain('CREATE TYPE "order_service"."SettlementClaimState"');
    expect(orderMigrationSql).toContain(`DEFAULT 'legacy_postpaid'`);
    expect(orderMigrationSql).toContain(`SET DEFAULT 'upfront_escrow'`);
    expect(orderMigrationSql).toContain('"active_payment_attempt_id"');
    expect(orderMigrationSql).toContain('orders_extra_costs_total_nonnegative');
    expect(orderMigrationSql).toContain('order_extra_costs_amount_positive');
    expect(orderMigrationSql).toContain('CREATE TABLE "order_service"."order_extra_costs"');

    expect(paymentMigrationSql).toContain(`ADD VALUE IF NOT EXISTS 'cancelled'`);
    expect(paymentMigrationSql).toContain('CREATE TYPE "payment_service"."payment_flow"');
    expect(paymentMigrationSql).toContain(`DEFAULT 'legacy_postpaid'`);
    expect(paymentMigrationSql).toContain(`SET DEFAULT 'upfront_escrow'`);
    expect(paymentMigrationSql).toContain('UPDATE "payment_service"."payments"');
    expect(paymentMigrationSql).toContain('SET "base_amount" = "amount"');
    expect(paymentMigrationSql).toContain('payments_base_amount_check');
    expect(paymentMigrationSql).toContain('payment_settlements_due_scan_idx');
    expect(paymentMigrationSql).toContain('payment_settlements_processing_reconcile_idx');
    expect(paymentMigrationSql).toContain('"disbursement_operation_id"');
    expect(paymentMigrationSql).toContain('"order_claim_id"');
    expect(paymentMigrationSql).toContain('"is_extra_cost_compensation"');
    expect(paymentMigrationSql).toContain('CREATE TABLE "payment_service"."payment_extra_charges"');
    expect(paymentMigrationSql).toContain('payment_extra_charges_amount_check');
    expect(paymentMigrationSql).toContain('payment_attempts_extra_charge_id_fkey');

    const durableReleaseMigrationSql = await readFile(
      path.join(
        repoBackend,
        'apps/payment-service/prisma/migrations/20261203120000_hg99_durable_claim_release/migration.sql',
      ),
      'utf8',
    );
    expect(durableReleaseMigrationSql).toContain('"pending_release_claim_id"');
    expect(durableReleaseMigrationSql).toContain('"pending_release_settled"');
    expect(durableReleaseMigrationSql).toContain('"pending_release_settled_at"');
    expect(durableReleaseMigrationSql).toContain('payment_settlements_pending_release_idx');

    const leaseFencingMigrationSql = await readFile(
      path.join(
        repoBackend,
        'apps/payment-service/prisma/migrations/20261203150000_hg99_scanner_lease_fencing/migration.sql',
      ),
      'utf8',
    );
    expect(leaseFencingMigrationSql).toContain('"lease_token"');
    expect(leaseFencingMigrationSql).toContain('"lease_expires_at"');
    expect(leaseFencingMigrationSql).toContain('"lease_version"');
    expect(leaseFencingMigrationSql).toContain('"claim_generation"');
  });

  it('Scenario 8 (PR #116 P1 #01): Legacy upgraded orders (legacy_postpaid) in in_progress / awaiting_customer_confirmation / completed+unpaid complete and pay smoothly without getting stuck', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 500000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });

    // 8a. Upgraded legacy order already in `in_progress` + `unpaid` -> finishes, completes without paid, pays Point, and settles immediately (0ms hold)
    const reqId = randomUUID();
    const propId = randomUUID();
    const legacyOrder = await orderStore.prisma.order.create({
      data: {
        orderCode: `ORD-LEG-${randomUUID().slice(0, 6)}`,
        serviceRequestId: reqId,
        bookingProposalId: propId,
        customerUserId: customerId,
        workerUserId: workerId,
        serviceId: randomUUID(),
        selectionSource: 'bid',
        agreedPrice: 200000,
        agreedScope: 'Legacy order in progress before deploy',
        addressText: '123 Legacy St',
        latitude: 16.05,
        longitude: 108.2,
        status: 'in_progress',
        paymentState: 'unpaid',
        paymentFlow: 'legacy_postpaid',
      },
    });
    const legacyPayment = await paymentStore.client.payment.create({
      data: {
        orderId: legacyOrder.id,
        customerUserId: customerId,
        workerUserId: workerId,
        paymentFlow: 'legacy_postpaid',
        baseAmount: 200000n,
        amount: 200000n,
        commissionRuleId: ruleId,
        commissionRatePercent: '10.00',
        platformFee: 20000n,
        workerEarning: 180000n,
        status: 'pending',
      },
    });

    await ordersService.addEvidence(legacyOrder.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/legacy-work.jpg',
    });
    await ordersService.finish(legacyOrder.id, workerId);
    // Legacy order completes while unpaid (would have deadlocked before #01 fix!)
    const completedLegacy = await ordersService.confirmCompletion(legacyOrder.id, customerId);
    expect(completedLegacy.status).toBe('completed');
    await drainEvents();

    // Customer opens & pays Point AFTER completion
    const opened = await paymentOrders.open(customerId, { orderId: legacyOrder.id, method: 'point' });
    expect(opened.id).toBe(legacyPayment.id);
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();

    // Legacy Point order settles immediately (0ms hold window)
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();
    expect(await walletBalance({ userId: workerId })).toBe(180000n);
    expect(orderStore.orders.get(legacyOrder.id)!.settlementClaimState).toBe('settled');

    // 8b. Upgraded legacy order already `completed` + `failed` still supports Cash confirmation too
    const cashCustomerId = randomUUID();
    const cashWorkerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: cashCustomerId, balance: 0n } });
    await walletStore.prisma.wallet.create({ data: { userId: cashWorkerId, balance: 100000n } });
    const legacyCashOrder = await orderStore.prisma.order.create({
      data: {
        orderCode: `ORD-LEGCASH-${randomUUID().slice(0, 6)}`,
        serviceRequestId: randomUUID(),
        bookingProposalId: randomUUID(),
        customerUserId: cashCustomerId,
        workerUserId: cashWorkerId,
        serviceId: randomUUID(),
        selectionSource: 'bid',
        agreedPrice: 100000,
        agreedScope: 'Legacy completed unpaid cash order',
        addressText: '456 Legacy St',
        latitude: 16.05,
        longitude: 108.2,
        status: 'completed',
        paymentState: 'failed',
        paymentFlow: 'legacy_postpaid',
        completedAt: new Date('2026-11-28T00:00:00.000Z'),
      },
    });
    await paymentStore.client.payment.create({
      data: {
        orderId: legacyCashOrder.id,
        customerUserId: cashCustomerId,
        workerUserId: cashWorkerId,
        paymentFlow: 'legacy_postpaid',
        baseAmount: 100000n,
        amount: 100000n,
        commissionRuleId: ruleId,
        commissionRatePercent: '10.00',
        platformFee: 10000n,
        workerEarning: 90000n,
        status: 'failed',
        orderCompletedAt: new Date('2026-11-28T00:00:00.000Z'),
      },
    });
    const openedCash = await paymentOrders.open(cashCustomerId, {
      orderId: legacyCashOrder.id,
      method: 'cash',
    });
    expect(openedCash.method).toBe('cash');
  });

  it('Scenario 9 (PR #116 P1 #02 & P2 #06): Extra cost cancel-vs-debit reservation blocks cancel/finish during pending, out-of-order cancel tombstone prevents resurrection, and delayed event never corrupts finalTotalAmount', async () => {
    const customerId = randomUUID();
    const workerId = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: customerId, balance: 600000n } });
    await walletStore.prisma.wallet.create({ data: { userId: workerId, balance: 0n } });

    const order = await createOrderThroughProposal(customerId, workerId, 300000);
    await ordersService.confirmReadiness(order.id, workerId);
    const opened = await paymentOrders.open(customerId, { orderId: order.id, method: 'point' });
    await paymentOrders.payWithPoints(customerId, opened.id);
    await drainEvents();
    await ordersService.start(order.id, workerId);
    await ordersService.addEvidence(order.id, workerId, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/work-s9.jpg',
    });

    // 9a. Out-of-order: order.extra_cost.cancelled delivered BEFORE order.extra_cost.approved
    const oooExtra = await ordersService.createExtraCost(order.id, workerId, {
      itemName: 'Dây đồng phát sinh',
      amount: 80000,
      reason: 'Kéo dài dây',
    });
    await ordersService.approveExtraCost(order.id, oooExtra.id, customerId);
    await ordersService.cancelExtraCost(order.id, oooExtra.id, customerId);

    // Manually deliver cancelled BEFORE approved to Payment inbox!
    const pendingOrderEvents = orderStore.outbox.filter((e) => e.status === 'pending');
    const approvedEvt = pendingOrderEvents.find(
      (e) => e.eventType === 'order.extra_cost.approved' && (e.payload as any).extraCostId === oooExtra.id,
    )!;
    const cancelledEvt = pendingOrderEvents.find(
      (e) => e.eventType === 'order.extra_cost.cancelled' && (e.payload as any).extraCostId === oooExtra.id,
    )!;
    approvedEvt.status = 'published';
    cancelledEvt.status = 'published';

    await paymentInbox.handle('order.extra_cost.cancelled', {
      eventId: cancelledEvt.id,
      data: cancelledEvt.payload,
    });
    await paymentInbox.handle('order.extra_cost.approved', {
      eventId: approvedEvt.id,
      data: approvedEvt.payload,
    });
    await drainEvents();

    const tombstone = await paymentStore.client.paymentExtraCharge.findUnique({
      where: { extraCostId: oooExtra.id },
    });
    expect(tombstone?.status).toBe('cancelled');
    // Paying a cancelled extra cost is blocked with 409
    await expect(
      paymentOrders.payExtraCostWithPoints(customerId, opened.id, oooExtra.id),
    ).rejects.toMatchObject({ status: 409 });

    // 9b. Order-reserved extra cost blocks BOTH cancelExtraCost() and finish() while debit is in flight
    const liveExtra = await ordersService.createExtraCost(order.id, workerId, {
      itemName: 'Tụ quạt',
      amount: 100000,
      reason: 'Thay tụ mới',
    });
    await ordersService.approveExtraCost(order.id, liveExtra.id, customerId);
    await drainEvents();

    // Simulate Payment acquiring reservation on Order (HTTP reserve-payment) before Wallet completes
    const orderRow = orderStore.extraCosts.get(liveExtra.id)!;
    const internalOrderSvc = new InternalOrderService(orderStore.prisma as unknown as OrderPrismaService);
    const reserveRes = await internalOrderSvc.reserveExtraCostPayment(order.id, liveExtra.id, {
      attemptId: 'in-flight-attempt-9b',
    });
    expect(reserveRes.outcome).toBe('reserved');
    expect(orderRow.paymentState).toBe('pending');

    // Concurrent cancelExtraCost -> 409 EXTRA_COST_PAYMENT_IN_PROGRESS
    await expect(
      ordersService.cancelExtraCost(order.id, liveExtra.id, customerId),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'EXTRA_COST_PAYMENT_IN_PROGRESS' }),
    });
    // Concurrent finish -> 409 blocked while reservation pending
    await expect(ordersService.finish(order.id, workerId)).rejects.toMatchObject({ status: 409 });

    // Release after simulated failure -> now cancelExtraCost succeeds cleanly!
    await internalOrderSvc.releaseExtraCostPayment(order.id, liveExtra.id, {
      attemptId: 'in-flight-attempt-9b',
      outcome: 'failed',
    });
    await ordersService.cancelExtraCost(order.id, liveExtra.id, customerId);
    await drainEvents();

    // Even if a delayed payment.extra_cost.succeeded somehow arrives for cancelled liveExtra, Order ignores it!
    await orderPaymentConsumer.handlePaymentExtraCostSucceeded({
      eventId: randomUUID(),
      payload: { orderId: order.id, extraCostId: liveExtra.id, extraAmount: '100000' },
    } as never);
    expect(orderStore.extraCosts.get(liveExtra.id)!.paymentState).not.toBe('paid');
    expect(orderStore.orders.get(order.id)!.extraCostsTotal.toString()).toBe('0');

    // Order completes cleanly with finalTotalAmount = 300000 matching Payment.amount = 300000
    await ordersService.finish(order.id, workerId);
    await ordersService.confirmCompletion(order.id, customerId);
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();
    expect(await walletBalance({ userId: workerId })).toBe(270000n);
  });

  it('Scenario 10 (PR #116 P1 #03): Anti-TOCTOU settlement-claim vs dispute — dispute wins before claim AND claim wins before dispute with post-settlement Branch C refund', async () => {
    // 10a. Dispute wins before settlement-claim -> settlement frozen, Wallet never disbursed
    const c1 = randomUUID();
    const w1 = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: c1, balance: 400000n } });
    await walletStore.prisma.wallet.create({ data: { userId: w1, balance: 0n } });
    const o1 = await createOrderThroughProposal(c1, w1, 200000);
    await ordersService.confirmReadiness(o1.id, w1);
    const p1 = await paymentOrders.open(c1, { orderId: o1.id, method: 'point' });
    await paymentOrders.payWithPoints(c1, p1.id);
    await drainEvents();
    await ordersService.start(o1.id, w1);
    await ordersService.addEvidence(o1.id, w1, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/w1.jpg',
    });
    await ordersService.finish(o1.id, w1);
    await ordersService.confirmCompletion(o1.id, c1);
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));

    // Customer opens dispute BEFORE draining order.disputed to Payment -> Payment calls HTTP settlement-claim and gets DISPUTE_ACTIVE!
    await ordersService.dispute(o1.id, c1, { reason: 'Lỗi phát sinh ngay mốc 36h' });
    expect(await settlementDisbursement.processDueSettlements()).toBe(0);
    expect(await walletBalance({ userId: w1 })).toBe(0n);
    const s1 = await paymentStore.client.paymentSettlement.findUnique({ where: { paymentId: p1.id } });
    expect(s1?.status).toBe('pending');
    expect(s1?.disputeFrozenAt).not.toBeNull();
    await drainEvents();

    // 10b. Settlement claim wins BEFORE dispute -> dispute gets 409 SETTLEMENT_IN_PROGRESS while claimed,
    // then once settled, post-settlement dispute succeeds and refunds via Wallet Branch C!
    const c2 = randomUUID();
    const w2 = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: c2, balance: 400000n } });
    await walletStore.prisma.wallet.create({ data: { userId: w2, balance: 0n } });
    const o2 = await createOrderThroughProposal(c2, w2, 200000);
    await ordersService.confirmReadiness(o2.id, w2);
    const p2 = await paymentOrders.open(c2, { orderId: o2.id, method: 'point' });
    await paymentOrders.payWithPoints(c2, p2.id);
    await drainEvents();
    await ordersService.start(o2.id, w2);
    await ordersService.addEvidence(o2.id, w2, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/w2.jpg',
    });
    await ordersService.finish(o2.id, w2);
    await ordersService.confirmCompletion(o2.id, c2);
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));

    // Order grants settlement claim
    const internalOrderSvc = new InternalOrderService(orderStore.prisma as unknown as OrderPrismaService);
    const claimId = `settlement-claim:${p2.id}:1`;
    const claimRes = await internalOrderSvc.claimSettlement(o2.id, { paymentId: p2.id, claimId });
    expect(claimRes.outcome).toBe('claimed');

    // Customer tries dispute while settlement claim is active -> blocked with 409 SETTLEMENT_IN_PROGRESS!
    await expect(
      ordersService.dispute(o2.id, c2, { reason: 'Tranh chấp trùng lúc đang giải ngân' }),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'SETTLEMENT_IN_PROGRESS' }),
    });

    // Payment finishes settlement disbursement (idempotent claim replay -> Wallet commits -> Order marked settled)
    const s2 = await paymentStore.client.paymentSettlement.findUnique({ where: { paymentId: p2.id } });
    s2!.orderClaimId = claimId;
    expect(await settlementDisbursement.processDueSettlements()).toBe(1);
    await drainEvents();
    expect(orderStore.orders.get(o2.id)!.settlementClaimState).toBe('settled');
    expect(await walletBalance({ userId: w2 })).toBe(180000n);

    // Now post-settlement dispute within 7d succeeds and Admin partial refund recovers from worker + platform fee (Branch C)!
    await ordersService.dispute(o2.id, c2, { reason: 'Khiếu nại hậu giải ngân hợp lệ' });
    await ordersService.resolveCompletedDispute(
      o2.id,
      adminId,
      {
        action: 'refund',
        refundAmountVnd: '100000',
        resolutionNote: 'Hoàn 50% hậu giải ngân',
        idempotencyKey: `post-settle-${o2.id}`,
      },
      ['Admin'],
    );
    await drainEvents();
    expect(await walletBalance({ userId: c2 })).toBe(300000n); // 400k - 200k + 100k
    expect(await walletBalance({ userId: w2 })).toBe(90000n); // 180k - 90k proportional recovery
  });

  it('Scenario 11 (PR #116 P2 #04 & #05): Wallet commit + lost response + partial refund + retry finalizes committed snapshot without fingerprint mismatch, AND processing -> freeze -> dismiss recovers cleanly', async () => {
    // 11a. Wallet commits 200k settlement, response lost (row stays processing), then 50k partial refund completes,
    // then retry runs -> reconciles via Wallet getOperation and finalizes 200k without fingerprint conflict!
    const c1 = randomUUID();
    const w1 = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: c1, balance: 300000n } });
    await walletStore.prisma.wallet.create({ data: { userId: w1, balance: 0n } });
    const o1 = await createOrderThroughProposal(c1, w1, 200000);
    await ordersService.confirmReadiness(o1.id, w1);
    const p1 = await paymentOrders.open(c1, { orderId: o1.id, method: 'point' });
    await paymentOrders.payWithPoints(c1, p1.id);
    await drainEvents();
    await ordersService.start(o1.id, w1);
    await ordersService.addEvidence(o1.id, w1, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/w11a.jpg',
    });
    await ordersService.finish(o1.id, w1);
    await ordersService.confirmCompletion(o1.id, c1);
    await drainEvents();

    // Simulate: Wallet already committed settlement:p1.id for 200k, while Payment crashed before finalizing (stays processing)
    const walletDebitSvc = new PaymentDebitService(walletLedger);
    const committed = await walletDebitSvc.disburseSettlement({
      paymentId: p1.id,
      workerUserId: w1,
      grossAmount: '200000',
      workerEarning: '180000',
      platformFee: '20000',
    });
    const s1 = await paymentStore.client.paymentSettlement.findUnique({ where: { paymentId: p1.id } });
    Object.assign(s1!, {
      status: 'processing',
      disbursementOperationId: `settlement:${p1.id}`,
      disbursementDispatchedAt: new Date(),
      disbursementAttemptNo: 1,
      nextRetryAt: new Date(0),
    });

    // Meanwhile a 50k partial refund runs on Wallet (Branch C recovers from worker + platform fee)
    const partialRef = await paymentStore.client.refund.create({
      data: {
        paymentId: p1.id,
        requestedByUserId: c1,
        amountVnd: 50000n,
        reason: 'Partial refund after lost settlement response',
        idempotencyKey: `partial-after-lost-${p1.id}`,
        approvedByUserId: adminId,
        approvedAt: new Date(),
        status: 'needs_review',
      },
    });
    await refundsService.execute(partialRef.id);
    await drainEvents();

    // Retry settlement scanner -> MUST lookup Wallet getOperation FIRST and finalize 200k cleanly!
    expect(await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 60_000))).toBe(1);
    expect(s1!.status).toBe('settled');
    expect(s1!.walletTransferId).toBe(committed.transferId);
    expect(s1!.grossAmount).toBe(200000n);

    // 11b. Processing (Wallet NOT committed) -> frozen by order.disputed -> dismissed -> recovers and settles!
    const c2 = randomUUID();
    const w2 = randomUUID();
    await walletStore.prisma.wallet.create({ data: { userId: c2, balance: 300000n } });
    await walletStore.prisma.wallet.create({ data: { userId: w2, balance: 0n } });
    const o2 = await createOrderThroughProposal(c2, w2, 200000);
    await ordersService.confirmReadiness(o2.id, w2);
    const p2 = await paymentOrders.open(c2, { orderId: o2.id, method: 'point' });
    await paymentOrders.payWithPoints(c2, p2.id);
    await drainEvents();
    await ordersService.start(o2.id, w2);
    await ordersService.addEvidence(o2.id, w2, {
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/w11b.jpg',
    });
    await ordersService.finish(o2.id, w2);
    await ordersService.confirmCompletion(o2.id, c2);
    await drainEvents();
    await new Promise((r) => setTimeout(r, HOLD_MS + 40));

    // Put s2 in processing (simulating crash before Wallet committed) then freeze via dispute & dismiss!
    const s2 = await paymentStore.client.paymentSettlement.findUnique({ where: { paymentId: p2.id } });
    Object.assign(s2!, {
      status: 'processing',
      disbursementOperationId: `settlement:${p2.id}`,
      disbursementDispatchedAt: new Date(),
      disbursementAttemptNo: 1,
      nextRetryAt: new Date(0),
    });

    await ordersService.dispute(o2.id, c2, { reason: 'Kiểm tra xử lý freeze lúc processing' });
    await drainEvents();
    expect(s2!.disputeFrozenAt).not.toBeNull();

    // Scanner runs while frozen -> confirms Wallet missing -> safely returns to pending (preserving freeze)
    expect(await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 60_000))).toBe(0);
    expect(s2!.status).toBe('pending');
    expect(s2!.disputeFrozenAt).not.toBeNull();

    // Admin dismisses dispute -> unfreezes -> scanner recovers and disburses!
    await ordersService.resolveCompletedDispute(
      o2.id,
      adminId,
      {
        action: 'dismiss',
        resolutionNote: 'Khiếu nại không hợp lệ, tiếp tục giải ngân',
        idempotencyKey: `dismiss-s11b-${o2.id}`,
      },
      ['Admin'],
    );
    await drainEvents();
    expect(s2!.disputeFrozenAt).toBeNull();
    expect(await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 120_000))).toBe(1);
    expect(s2!.status).toBe('settled');
    expect(await walletBalance({ userId: w2 })).toBe(180000n);
  });

  it('Scenario 12 (PR #116 P1 #07): POST timeout -> GET 404 missing -> atomic Wallet fence defeats late commit before dispute/refund AND detects late commit winning lock before fence', async () => {
    const origDisburse = walletDebitService.disburseSettlement.bind(walletDebitService);
    const origWalletFindUnique = walletStore.prisma.wallet.findUnique;

    try {
      // 12a: POST attempt 1 hangs past WalletClient timeout -> GET 404 missing ->
      // active refund starts -> Wallet fence writes tombstone & releases Order claim ->
      // customer opens dispute -> stalled late attempt 1 fails 409 -> refund recovers from ORDER_ESCROW (Branch B)!
      const c1 = randomUUID();
      const w1 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c1, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w1, balance: 0n } });
      const o1 = await createOrderThroughProposal(c1, w1, 200000);
      await ordersService.confirmReadiness(o1.id, w1);
      const p1 = await paymentOrders.open(c1, { orderId: o1.id, method: 'point' });
      await paymentOrders.payWithPoints(c1, p1.id);
      await drainEvents();
      await ordersService.start(o1.id, w1);
      await ordersService.addEvidence(o1.id, w1, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w12a.jpg',
      });
      await ordersService.finish(o1.id, w1);
      await ordersService.confirmCompletion(o1.id, c1);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      let p1DisburseEntered!: () => void;
      const p1EnteredPromise = new Promise<void>((resolve) => {
        p1DisburseEntered = resolve;
      });
      let releaseP1LateDisburse!: () => void;
      const p1HoldPromise = new Promise<void>((resolve) => {
        releaseP1LateDisburse = resolve;
      });
      let p1LateOutcome: Promise<unknown> | null = null;

      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p1.id && dto.attemptNo === 1) {
          p1DisburseEntered();
          const exec = (async () => {
            await p1HoldPromise;
            return origDisburse(dto);
          })();
          p1LateOutcome = exec.catch((err) => err);
          return exec;
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      sharedTestConfig.upstreamTimeoutMs = 250;
      const sweep1P1 = await settlementDisbursement.processDueSettlements(20, new Date());
      await p1EnteredPromise;
      sharedTestConfig.upstreamTimeoutMs = 3000;

      expect(sweep1P1).toBe(0);
      const s1 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p1.id },
      });
      expect(s1?.status).toBe('processing');
      expect(s1?.disbursementOperationId).toBe(`settlement:${p1.id}:1`);
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('claimed');

      // While processing (not fenced yet), dispute() is still blocked 409 SETTLEMENT_IN_PROGRESS
      await expect(
        ordersService.dispute(o1.id, c1, { reason: 'Kiểm tra chặn trong lúc đang processing' }),
      ).rejects.toMatchObject({ status: 409 });

      // Pending refund created before Sweep 2 so Sweep 2 stays pending (not immediately re-dispatching attempt 2)
      const pendingRefund = await paymentStore.client.refund.create({
        data: {
          paymentId: p1.id,
          requestedByUserId: c1,
          amountVnd: 200000n,
          reason: 'Refund while uncertain settlement is awaiting fence',
          idempotencyKey: `s12a-refund-${o1.id}`,
          approvedByUserId: adminId,
          approvedAt: new Date(),
          status: 'needs_review',
        },
      });

      // Sweep 2 while late POST attempt 1 is STILL stalled before Wallet lock:
      // GET returns 404 missing -> Payment runs real HTTP POST /settlements/cancel -> returns cancelled ->
      // resets s1 to pending (does not re-dispatch due to active refund) and releases Order claim!
      expect(
        await settlementDisbursement.processDueSettlements(
          20,
          new Date(Date.now() + 60_000),
        ),
      ).toBe(0);
      expect(s1?.status).toBe('pending');
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('none');

      // Customer opens dispute after fence released claim -> order.disputed freezes settlement
      await ordersService.dispute(o1.id, c1, { reason: 'Tranh chấp sau khi fence giải phóng claim' });
      await drainEvents();
      expect(s1?.disputeFrozenAt).not.toBeNull();

      // Release stalled late attempt 1 -> hits Wallet advisory lock, sees failed tombstone, and rejects 409!
      releaseP1LateDisburse();
      const lateErr1 = (await p1LateOutcome) as { status?: number } | null;
      expect(lateErr1?.status).toBe(409);
      expect(await walletBalance({ userId: w1 })).toBe(0n);

      // Execute pending refund -> recovers full 200k directly from ORDER_ESCROW (Branch B) and cancels settlement
      await refundsService.execute(pendingRefund.id);
      await drainEvents();
      expect(await walletBalance({ userId: c1 })).toBe(300000n);
      expect(await walletBalance({ userId: w1 })).toBe(0n);
      expect(s1?.status).toBe('cancelled');

      // 12b: POST times out -> GET returns 404 -> in-flight POST enters Wallet lock BEFORE fence ->
      // fence observes completed transfer (already_completed) -> Payment finalizes settled + Branch C refund works!
      const c2 = randomUUID();
      const w2 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c2, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w2, balance: 0n } });
      const o2 = await createOrderThroughProposal(c2, w2, 200000);
      await ordersService.confirmReadiness(o2.id, w2);
      const p2 = await paymentOrders.open(c2, { orderId: o2.id, method: 'point' });
      await paymentOrders.payWithPoints(c2, p2.id);
      await drainEvents();
      await ordersService.start(o2.id, w2);
      await ordersService.addEvidence(o2.id, w2, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w12b.jpg',
      });
      await ordersService.finish(o2.id, w2);
      await ordersService.confirmCompletion(o2.id, c2);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      let p2DisburseEntered!: () => void;
      const p2EnteredPromise = new Promise<void>((resolve) => {
        p2DisburseEntered = resolve;
      });
      let releaseP2PreLock!: () => void;
      const p2PreLockHold = new Promise<void>((resolve) => {
        releaseP2PreLock = resolve;
      });
      let p2InsideLock!: () => void;
      const p2InsideLockPromise = new Promise<void>((resolve) => {
        p2InsideLock = resolve;
      });
      let releaseP2Commit!: () => void;
      const p2CommitHold = new Promise<void>((resolve) => {
        releaseP2Commit = resolve;
      });

      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p2.id && dto.attemptNo === 1) {
          p2DisburseEntered();
          await p2PreLockHold;
          return origDisburse(dto);
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      let holdP2InTx = true;
      walletStore.prisma.wallet.findUnique = async (args: any) => {
        const res = await origWalletFindUnique(args);
        if (holdP2InTx && args?.where?.userId === w2) {
          holdP2InTx = false;
          p2InsideLock();
          await p2CommitHold;
        }
        return res;
      };

      sharedTestConfig.upstreamTimeoutMs = 250;
      expect(await settlementDisbursement.processDueSettlements(20, new Date())).toBe(0);
      await p2EnteredPromise;
      sharedTestConfig.upstreamTimeoutMs = 3000;

      const s2 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p2.id },
      });
      expect(s2?.status).toBe('processing');

      // Let in-flight POST acquire Wallet lock first, pausing right before commit
      releaseP2PreLock();
      await p2InsideLockPromise;

      // Trigger reconciliation while POST holds lock (GET sees 404 missing, then POST /cancel queues behind lock!)
      const sweep2P2Promise = settlementDisbursement.processDueSettlements(
        20,
        new Date(Date.now() + 60_000),
      );
      await new Promise((r) => setTimeout(r, 30));
      releaseP2Commit();

      expect(await sweep2P2Promise).toBe(1);
      expect(s2?.status).toBe('settled');
      expect(orderStore.orders.get(o2.id)!.settlementClaimState).toBe('settled');
      expect(await walletBalance({ userId: w2 })).toBe(180000n);

      // Post-settlement dispute & 100k refund recovers proportionally via Branch C (no double payout!)
      await ordersService.dispute(o2.id, c2, { reason: 'Khiếu nại sau khi late commit đã giải ngân' });
      await ordersService.resolveCompletedDispute(
        o2.id,
        adminId,
        {
          action: 'refund',
          refundAmountVnd: '100000',
          resolutionNote: 'Hoàn 50% hậu giải ngân',
          idempotencyKey: `s12b-refund-${o2.id}`,
        },
        ['Admin'],
      );
      await drainEvents();
      expect(await walletBalance({ userId: c2 })).toBe(200000n); // 300k - 200k + 100k
      expect(await walletBalance({ userId: w2 })).toBe(90000n); // 180k - 90k

      // 12c: Ready settlement where attempt 1 times out -> Sweep 2 fences attempt 1 AND immediately dispatches attempt 2 ->
      // stalled late attempt 1 wakes up later and rejects 409 without double payout, while post-settlement Branch C refund uses attempt 2!
      const c3 = randomUUID();
      const w3 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c3, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w3, balance: 0n } });
      const o3 = await createOrderThroughProposal(c3, w3, 200000);
      await ordersService.confirmReadiness(o3.id, w3);
      const p3 = await paymentOrders.open(c3, { orderId: o3.id, method: 'point' });
      await paymentOrders.payWithPoints(c3, p3.id);
      await drainEvents();
      await ordersService.start(o3.id, w3);
      await ordersService.addEvidence(o3.id, w3, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w12c.jpg',
      });
      await ordersService.finish(o3.id, w3);
      await ordersService.confirmCompletion(o3.id, c3);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      let p3DisburseEntered!: () => void;
      const p3EnteredPromise = new Promise<void>((resolve) => {
        p3DisburseEntered = resolve;
      });
      let releaseP3LateAttempt1!: () => void;
      const p3HoldPromise = new Promise<void>((resolve) => {
        releaseP3LateAttempt1 = resolve;
      });
      let p3LateOutcome: Promise<unknown> | null = null;

      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p3.id && dto.attemptNo === 1) {
          p3DisburseEntered();
          const exec = (async () => {
            await p3HoldPromise;
            return origDisburse(dto);
          })();
          p3LateOutcome = exec.catch((err) => err);
          return exec;
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      sharedTestConfig.upstreamTimeoutMs = 250;
      expect(await settlementDisbursement.processDueSettlements(20, new Date())).toBe(0);
      await p3EnteredPromise;
      sharedTestConfig.upstreamTimeoutMs = 3000;

      // Sweep 2 fences attempt 1 AND dispatches attempt 2 -> settled once (180k)
      expect(
        await settlementDisbursement.processDueSettlements(
          20,
          new Date(Date.now() + 60_000),
        ),
      ).toBe(1);
      const s3 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p3.id },
      });
      expect(s3?.status).toBe('settled');
      expect(s3?.disbursementOperationId).toBe(`settlement:${p3.id}:2`);
      expect(await walletBalance({ userId: w3 })).toBe(180000n);

      // Stalled attempt 1 finally wakes up -> rejected 409, zero double payout
      releaseP3LateAttempt1();
      const lateErr3 = (await p3LateOutcome) as { status?: number } | null;
      expect(lateErr3?.status).toBe(409);
      expect(await walletBalance({ userId: w3 })).toBe(180000n);

      // Post-settlement dispute refund resolves via attempt 2 (Branch C)
      await ordersService.dispute(o3.id, c3, { reason: 'Kiểm tra Branch C qua attempt 2' });
      await ordersService.resolveCompletedDispute(
        o3.id,
        adminId,
        {
          action: 'refund',
          refundAmountVnd: '100000',
          resolutionNote: 'Hoàn 50% từ attempt 2',
          idempotencyKey: `s12c-refund-${o3.id}`,
        },
        ['Admin'],
      );
      await drainEvents();
      expect(await walletBalance({ userId: c3 })).toBe(200000n);
      expect(await walletBalance({ userId: w3 })).toBe(90000n);
    } finally {
      walletDebitService.disburseSettlement = origDisburse;
      walletStore.prisma.wallet.findUnique = origWalletFindUnique;
      sharedTestConfig.upstreamTimeoutMs = 3000;
    }
  });

  it('Scenario 13 (PR #116 P1 #08): Durable pendingReleaseClaimId survives crash/timeout before & after Order release, restart, and cancelled/refunded/frozen/settled rows without CLAIM_CONFLICT', async () => {
    const origRelease = orderEligibilityClientRef.releaseSettlementClaim.bind(
      orderEligibilityClientRef,
    );
    const origDisburse = walletDebitService.disburseSettlement.bind(walletDebitService);

    try {
      // 13a: Recovery commit succeeds -> release times out BEFORE Order receives, then AFTER Order commits release ->
      // restarted SettlementDisbursementService retries exact old claimId and finishes without CLAIM_CONFLICT!
      const c1 = randomUUID();
      const w1 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c1, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w1, balance: 0n } });
      const o1 = await createOrderThroughProposal(c1, w1, 200000);
      await ordersService.confirmReadiness(o1.id, w1);
      const p1 = await paymentOrders.open(c1, { orderId: o1.id, method: 'point' });
      await paymentOrders.payWithPoints(c1, p1.id);
      await drainEvents();
      await ordersService.start(o1.id, w1);
      await ordersService.addEvidence(o1.id, w1, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w13a.jpg',
      });
      await ordersService.finish(o1.id, w1);
      await ordersService.confirmCompletion(o1.id, c1);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      // Attempt 1 hangs before Wallet lock past client timeout -> stays processing with orderClaimId = settlement-claim:p1.id:1
      let p1DisburseEntered!: () => void;
      const p1EnteredPromise = new Promise<void>((resolve) => {
        p1DisburseEntered = resolve;
      });
      let releaseO1Disburse!: () => void;
      const o1DisburseHold = new Promise<void>((resolve) => {
        releaseO1Disburse = resolve;
      });
      let o1LateOutcome: Promise<unknown> | null = null;
      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p1.id && dto.attemptNo === 1) {
          p1DisburseEntered();
          const exec = (async () => {
            await o1DisburseHold;
            return origDisburse(dto);
          })();
          o1LateOutcome = exec.catch((err) => err);
          return exec;
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      sharedTestConfig.upstreamTimeoutMs = 150;
      expect(await settlementDisbursement.processDueSettlements(20, new Date())).toBe(0);
      await p1EnteredPromise;
      sharedTestConfig.upstreamTimeoutMs = 3000;

      const s1 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p1.id },
      });
      expect(s1?.status).toBe('processing');
      expect(s1?.orderClaimId).toBe(`settlement-claim:${p1.id}:1`);

      // Simulate: Sweep 2 fences attempt 1, commits recovery to DB, THEN release times out BEFORE Order commits!
      let releaseMode: 'timeout_before' | 'timeout_after' | 'normal' = 'timeout_before';
      orderEligibilityClientRef.releaseSettlementClaim = (async (orderId: string, body: any) => {
        if (orderId === o1.id) {
          if (releaseMode === 'timeout_before') {
            return { outcome: 'unknown', message: 'Timed out before reaching Order' };
          }
          if (releaseMode === 'timeout_after') {
            // Order actually executes release to 'none', then response is lost!
            await origRelease(orderId, body);
            return { outcome: 'unknown', message: 'Response lost after Order commit' };
          }
        }
        return origRelease(orderId, body);
      }) as typeof orderEligibilityClientRef.releaseSettlementClaim;

      expect(
        await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 60_000)),
      ).toBe(0);
      releaseO1Disburse();
      expect(((await o1LateOutcome) as { status?: number } | null)?.status).toBe(409);
      expect(s1?.status).toBe('pending');
      expect(s1?.orderClaimId).toBeNull();
      expect(s1?.pendingReleaseClaimId).toBe(`settlement-claim:${p1.id}:1`);
      expect(s1?.pendingReleaseSettled).toBe(false);
      // Order is still claimed so dispute() remains blocked
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('claimed');

      // Simulate restart with a brand-new SettlementDisbursementService instance while releaseMode = 'timeout_after':
      // Order transitions to 'none', response lost -> durable pendingReleaseClaimId stays intact!
      releaseMode = 'timeout_after';
      const restartedDisbursement = new SettlementDisbursementService(
        paymentDbRef,
        orderEligibilityClientRef,
        walletClientRef,
        paymentOutboxRef,
      );
      expect(
        await restartedDisbursement.processDueSettlements(20, new Date(Date.now() + 120_000)),
      ).toBe(0);
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('none');
      expect(s1?.pendingReleaseClaimId).toBe(`settlement-claim:${p1.id}:1`);

      // Next sweep (releaseMode = 'normal'): Order idempotently returns 'released' -> clears pendingReleaseClaimId ->
      // attempt 2 settles cleanly with ZERO CLAIM_CONFLICT!
      releaseMode = 'normal';
      expect(
        await restartedDisbursement.processDueSettlements(20, new Date(Date.now() + 180_000)),
      ).toBe(1);
      expect(s1?.pendingReleaseClaimId).toBeNull();
      expect(s1?.status).toBe('settled');
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('settled');
      expect(await walletBalance({ userId: w1 })).toBe(180000n);

      // 13b: Full refund cancels pending settlement holding an orderClaimId -> Payment status becomes 'refunded'
      // and settlement becomes 'cancelled' while release times out -> scanner STILL releases Order claim so dispute() unblocks!
      const c2 = randomUUID();
      const w2 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c2, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w2, balance: 0n } });
      const o2 = await createOrderThroughProposal(c2, w2, 200000);
      await ordersService.confirmReadiness(o2.id, w2);
      const p2 = await paymentOrders.open(c2, { orderId: o2.id, method: 'point' });
      await paymentOrders.payWithPoints(c2, p2.id);
      await drainEvents();
      await ordersService.start(o2.id, w2);
      await ordersService.addEvidence(o2.id, w2, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w13b.jpg',
      });
      await ordersService.finish(o2.id, w2);
      await ordersService.confirmCompletion(o2.id, c2);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      const internalOrderSvc = new InternalOrderService(
        orderStore.prisma as unknown as OrderPrismaService,
      );
      const claimO2 = `settlement-claim:${p2.id}:1`;
      await internalOrderSvc.claimSettlement(o2.id, { paymentId: p2.id, claimId: claimO2 });
      const s2 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p2.id },
      });
      s2!.orderClaimId = claimO2;

      // Full refund moves s2 to 'cancelled' and p2 to 'refunded' while preserving pendingReleaseClaimId!
      const fullRefund = await paymentStore.client.refund.create({
        data: {
          paymentId: p2.id,
          requestedByUserId: c2,
          amountVnd: 200000n,
          reason: 'Full escrow refund while orderClaimId held',
          idempotencyKey: `s13b-full-${o2.id}`,
          approvedByUserId: adminId,
          approvedAt: new Date(),
          status: 'needs_review',
        },
      });
      await refundsService.execute(fullRefund.id);
      expect(s2?.status).toBe('cancelled');
      expect(s2?.pendingReleaseClaimId).toBe(claimO2);
      expect((await paymentStore.client.payment.findUnique({ where: { id: p2.id } }))?.status).toBe(
        'refunded',
      );
      expect(orderStore.orders.get(o2.id)!.settlementClaimState).toBe('claimed');

      // Scanner STILL picks up cancelled/refunded row and releases Order claim back to 'none'!
      expect(
        await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 240_000)),
      ).toBe(0);
      expect(s2?.pendingReleaseClaimId).toBeNull();
      expect(orderStore.orders.get(o2.id)!.settlementClaimState).toBe('none');

      // Dispute is no longer deadlocked by CLAIM_CONFLICT / SETTLEMENT_IN_PROGRESS
      const disputed = await ordersService.dispute(o2.id, c2, {
        reason: 'Kiểm tra dispute mở được sau durable claim release',
      });
      expect(disputed.status).toBe('disputed');

      // 13c: Settled row whose settled=true ACK times out retains pendingReleaseClaimId/pendingReleaseSettled=true
      // and is retried by scanner until Order transitions to 'settled'!
      const c3 = randomUUID();
      const w3 = randomUUID();
      await walletStore.prisma.wallet.create({ data: { userId: c3, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w3, balance: 0n } });
      const o3 = await createOrderThroughProposal(c3, w3, 200000);
      await ordersService.confirmReadiness(o3.id, w3);
      const p3 = await paymentOrders.open(c3, { orderId: o3.id, method: 'point' });
      await paymentOrders.payWithPoints(c3, p3.id);
      await drainEvents();
      await ordersService.start(o3.id, w3);
      await ordersService.addEvidence(o3.id, w3, {
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/w13c.jpg',
      });
      await ordersService.finish(o3.id, w3);
      await ordersService.confirmCompletion(o3.id, c3);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));

      let failO3SettledAck = true;
      orderEligibilityClientRef.releaseSettlementClaim = (async (orderId: string, body: any) => {
        if (orderId === o3.id && failO3SettledAck) {
          failO3SettledAck = false;
          return { outcome: 'unknown', message: 'Settled ACK timed out' };
        }
        return origRelease(orderId, body);
      }) as typeof orderEligibilityClientRef.releaseSettlementClaim;

      expect(await settlementDisbursement.processDueSettlements(20, new Date())).toBe(1);
      const s3 = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p3.id },
      });
      expect(s3?.status).toBe('settled');
      expect(s3?.pendingReleaseClaimId).toBe(`settlement-claim:${p3.id}:1`);
      expect(s3?.pendingReleaseSettled).toBe(true);
      expect(orderStore.orders.get(o3.id)!.settlementClaimState).toBe('claimed');

      // Scanner retry (without draining outbox) flushes settled=true ACK to Order and clears durable intent!
      expect(
        await settlementDisbursement.processDueSettlements(20, new Date(Date.now() + 300_000)),
      ).toBe(0);
      expect(s3?.pendingReleaseClaimId).toBeNull();
      expect(s3?.pendingReleaseSettled).toBeNull();
      expect(orderStore.orders.get(o3.id)!.settlementClaimState).toBe('settled');
    } finally {
      orderEligibilityClientRef.releaseSettlementClaim = origRelease;
      walletDebitService.disburseSettlement = origDisburse;
      sharedTestConfig.upstreamTimeoutMs = 3000;
    }
  });

  it('Scenario 14 (PR #116 P1 #09): Concurrent scanners with lease expiry, event wakeup, delayed Wallet commit, and stale claimGeneration fence', async () => {
    const origClaim = orderEligibilityClientRef.claimSettlement.bind(orderEligibilityClientRef);
    const origDisburse = walletDebitService.disburseSettlement.bind(walletDebitService);
    const secondScanner = new SettlementDisbursementService(
      paymentDbRef,
      orderEligibilityClientRef,
      walletClientRef,
      paymentOutboxRef,
    );

    const completePointOrder = async (c: string, w: string, tag: string) => {
      await walletStore.prisma.wallet.create({ data: { userId: c, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w, balance: 0n } });
      const o = await createOrderThroughProposal(c, w, 200000);
      await ordersService.confirmReadiness(o.id, w);
      const p = await paymentOrders.open(c, { orderId: o.id, method: 'point' });
      await paymentOrders.payWithPoints(c, p.id);
      await drainEvents();
      await ordersService.start(o.id, w);
      await ordersService.addEvidence(o.id, w, {
        mediaType: 'image',
        mediaUrl: `https://cdn.example.com/${tag}.jpg`,
      });
      await ordersService.finish(o.id, w);
      await ordersService.confirmCompletion(o.id, c);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));
      return o;
    };

    try {
      // 14a: Two concurrent scanners across lease expiry -> Scanner 2 moves to processing with delayed Wallet commit;
      // stale Scanner 1 MUST skip (never release claim) and customer dispute remains blocked until Wallet commits & settles!
      const c1 = randomUUID();
      const w1 = randomUUID();
      const o1 = await completePointOrder(c1, w1, 'w14a');
      const p1 = (await paymentStore.client.payment.findUnique({ where: { orderId: o1.id } }))!;

      let s1EnteredClaim!: () => void;
      const s1EnteredClaimPromise = new Promise<void>((r) => {
        s1EnteredClaim = r;
      });
      let releaseS1Claim!: () => void;
      const s1ClaimGate = new Promise<void>((r) => {
        releaseS1Claim = r;
      });
      let o1ClaimCalls = 0;
      orderEligibilityClientRef.claimSettlement = (async (orderId: string, body: any) => {
        if (orderId === o1.id) {
          o1ClaimCalls += 1;
          if (o1ClaimCalls === 1) {
            const res = await origClaim(orderId, body);
            s1EnteredClaim();
            await s1ClaimGate;
            return res;
          }
        }
        return origClaim(orderId, body);
      }) as typeof orderEligibilityClientRef.claimSettlement;

      let w1WalletEntered!: () => void;
      const w1WalletEnteredPromise = new Promise<void>((r) => {
        w1WalletEntered = r;
      });
      let releaseW1Wallet!: () => void;
      const w1WalletGate = new Promise<void>((r) => {
        releaseW1Wallet = r;
      });
      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p1.id) {
          w1WalletEntered();
          await w1WalletGate;
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      const t0 = new Date();
      const s1Promise = settlementDisbursement.processDueSettlements(20, t0);
      await s1EnteredClaimPromise;

      // Clock advances past 30s lease expiry: Scanner 2 steals lease, claims, moves processing, pauses at Wallet commit.
      const t1 = new Date(t0.getTime() + 31_000);
      const s2Promise = secondScanner.processDueSettlements(20, t1);
      await w1WalletEnteredPromise;

      const s1Row = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p1.id },
      });
      expect(s1Row?.status).toBe('processing');
      expect(s1Row?.orderClaimId).toBe(`settlement-claim:${p1.id}:1`);

      // Stale Scanner 1 resumes -> MUST skip without releasing Order claim or touching Scanner 2's lease!
      releaseS1Claim();
      expect(await s1Promise).toBe(0);
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('claimed');
      expect(orderStore.orders.get(o1.id)!.settlementClaimId).toBe(`settlement-claim:${p1.id}:1`);

      // Customer dispute attempt while Wallet commit is delayed MUST be rejected 409 SETTLEMENT_IN_PROGRESS!
      await expect(
        ordersService.dispute(o1.id, c1, { reason: 'Cố dispute khi Scanner 2 đang giải ngân' }),
      ).rejects.toMatchObject({ status: 409 });

      // Wallet commit completes -> Scanner 2 finishes settlement cleanly with zero double payout!
      releaseW1Wallet();
      expect(await s2Promise).toBe(1);
      expect(s1Row?.status).toBe('settled');
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('settled');
      expect(await walletBalance({ userId: w1 })).toBe(180000n);

      // 14b: Active-lease event wakeup (onDisputed + onDisputeResolved('dismiss')) cannot wake nextRetryAt
      // or break Worker 1's active lease so Scanner 2 cannot interleave!
      orderEligibilityClientRef.claimSettlement = origClaim;
      walletDebitService.disburseSettlement = origDisburse;

      const c2 = randomUUID();
      const w2 = randomUUID();
      const o2 = await completePointOrder(c2, w2, 'w14b');
      const p2 = (await paymentStore.client.payment.findUnique({ where: { orderId: o2.id } }))!;

      let o2ClaimEntered!: () => void;
      const o2ClaimEnteredPromise = new Promise<void>((r) => {
        o2ClaimEntered = r;
      });
      let releaseO2Claim!: () => void;
      const o2ClaimGate = new Promise<void>((r) => {
        releaseO2Claim = r;
      });
      orderEligibilityClientRef.claimSettlement = (async (orderId: string, body: any) => {
        if (orderId === o2.id) {
          o2ClaimEntered();
          await o2ClaimGate;
        }
        return origClaim(orderId, body);
      }) as typeof orderEligibilityClientRef.claimSettlement;

      const t2 = new Date(t1.getTime() + 60_000);
      const o2Scanner1Promise = settlementDisbursement.processDueSettlements(20, t2);
      await o2ClaimEnteredPromise;

      const s2Row = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p2.id },
      });
      const activeLeaseBeforeEvent = s2Row?.leaseToken;
      expect(activeLeaseBeforeEvent).toEqual(expect.any(String));

      // Concurrent order.disputed & order.dispute.resolved('dismiss') events arrive mid-lease ->
      // update disputeFrozenAt immediately but NEVER clear active lease or reset active nextRetryAt!
      const leasedNextRetryAt = s2Row?.nextRetryAt;
      await orderEventsService.onDisputed(
        {
          orderId: o2.id,
          customerUserId: c2,
          workerUserId: w2,
          disputedAt: new Date(t2.getTime() + 1_000).toISOString(),
        },
        paymentDbRef.client as any,
      );
      expect(s2Row?.disputeFrozenAt).not.toBeNull();
      expect(s2Row?.leaseToken).toBe(activeLeaseBeforeEvent);
      expect(s2Row?.nextRetryAt).toEqual(leasedNextRetryAt);

      await orderEventsService.onDisputeResolved(
        {
          orderId: o2.id,
          customerUserId: c2,
          workerUserId: w2,
          action: 'dismiss',
          resolvedAt: new Date(t2.getTime() + 1_500).toISOString(),
        },
        paymentDbRef.client as any,
      );
      expect(s2Row?.disputeFrozenAt).toBeNull();
      expect(s2Row?.leaseToken).toBe(activeLeaseBeforeEvent);
      expect(s2Row?.nextRetryAt).toEqual(leasedNextRetryAt);

      // Re-freeze while active lease is still held so Step 3 observes disputeFrozenAt under FOR UPDATE
      await orderEventsService.onDisputed(
        {
          orderId: o2.id,
          customerUserId: c2,
          workerUserId: w2,
          disputedAt: new Date(t2.getTime() + 1_800).toISOString(),
        },
        paymentDbRef.client as any,
      );
      expect(s2Row?.disputeFrozenAt).not.toBeNull();
      expect(s2Row?.leaseToken).toBe(activeLeaseBeforeEvent);

      // Concurrent Scanner 2 running right now CANNOT steal or wake the leased row!
      expect(await secondScanner.processDueSettlements(20, new Date(t2.getTime() + 2_000))).toBe(0);
      expect(s2Row?.leaseToken).toBe(activeLeaseBeforeEvent);

      // Worker 1 completes claimSettlement, reads disputeFrozenAt in Step 3 FOR UPDATE, and durably aborts + releases claim!
      releaseO2Claim();
      expect(await o2Scanner1Promise).toBe(0);
      expect(s2Row?.status).toBe('pending');
      expect(s2Row?.pendingReleaseClaimId).toBeNull();
      expect(s2Row?.orderClaimId).toBeNull();
      expect(s2Row?.claimGeneration).toBe(1);
      expect(orderStore.orders.get(o2.id)!.settlementClaimState).toBe('none');

      // 14c: Stale generation release request is rejected as claim_mismatch without touching generation 2 claim!
      const c3 = randomUUID();
      const w3 = randomUUID();
      const o3 = await completePointOrder(c3, w3, 'w14c');
      const p3 = (await paymentStore.client.payment.findUnique({ where: { orderId: o3.id } }))!;

      // Inject active refund mid-claimSettlement so Step 3 aborts generation 1 and releases it
      orderEligibilityClientRef.claimSettlement = (async (orderId: string, body: any) => {
        if (orderId === o3.id) {
          const res = await origClaim(orderId, body);
          await paymentStore.client.refund.create({
            data: {
              paymentId: p3.id,
              requestedByUserId: c3,
              amountVnd: 50000n,
              reason: 'Transient pending refund during claim gen 1',
              idempotencyKey: `s14c-pending-${o3.id}`,
              status: 'needs_review',
            },
          });
          return res;
        }
        return origClaim(orderId, body);
      }) as typeof orderEligibilityClientRef.claimSettlement;

      const t3 = new Date(t2.getTime() + 60_000);
      expect(await settlementDisbursement.processDueSettlements(20, t3)).toBe(0);
      const s3Row = await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p3.id },
      });
      expect(s3Row?.claimGeneration).toBe(1);
      expect(s3Row?.orderClaimId).toBeNull();
      expect(orderStore.orders.get(o3.id)!.settlementClaimState).toBe('none');

      // Clear transient refund & simulate generation 2 claim on Order while paused in Wallet
      orderEligibilityClientRef.claimSettlement = origClaim;
      const pendingRefund = await paymentStore.client.refund.findUnique({
        where: { idempotencyKey: `s14c-pending-${o3.id}` },
      });
      await paymentStore.client.refund.update({
        where: { id: pendingRefund!.id },
        data: { status: 'failed' },
      });

      let p3WalletEntered!: () => void;
      const p3WalletEnteredPromise = new Promise<void>((r) => {
        p3WalletEntered = r;
      });
      let releaseP3Wallet!: () => void;
      const p3WalletGate = new Promise<void>((r) => {
        releaseP3Wallet = r;
      });
      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p3.id) {
          p3WalletEntered();
          await p3WalletGate;
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      const t4 = new Date(t3.getTime() + 40_000);
      const p3SettlePromise = settlementDisbursement.processDueSettlements(20, t4);
      await p3WalletEnteredPromise;

      expect(s3Row?.claimGeneration).toBe(2);
      expect(s3Row?.orderClaimId).toBe(`settlement-claim:${p3.id}:2`);
      expect(orderStore.orders.get(o3.id)!.settlementClaimId).toBe(`settlement-claim:${p3.id}:2`);

      // Delayed stale generation-1 release against Order HTTP endpoint returns claim_mismatch; gen-2 claim stays safe!
      const staleReleaseRes = await orderEligibilityClientRef.releaseSettlementClaim(o3.id, {
        claimId: `settlement-claim:${p3.id}:1`,
        settled: false,
      });
      expect(staleReleaseRes).toEqual({
        outcome: 'claim_mismatch',
        settlementClaimState: 'claimed',
      });
      expect(orderStore.orders.get(o3.id)!.settlementClaimState).toBe('claimed');
      expect(orderStore.orders.get(o3.id)!.settlementClaimId).toBe(`settlement-claim:${p3.id}:2`);

      releaseP3Wallet();
      expect(await p3SettlePromise).toBe(1);
      expect(s3Row?.status).toBe('settled');
      expect(orderStore.orders.get(o3.id)!.settlementClaimState).toBe('settled');
      expect(await walletBalance({ userId: w3 })).toBe(180000n);
    } finally {
      orderEligibilityClientRef.claimSettlement = origClaim;
      walletDebitService.disburseSettlement = origDisburse;
      sharedTestConfig.upstreamTimeoutMs = 3000;
    }
  });

  it('Scenario 15: PR #116 Round 3 (#10 + #11) — blocks claim resurrection on delayed POST after release & release-before-claim, and enforces atomic CAS between leaseToken read and settlement update', async () => {
    const origClaim = orderEligibilityClientRef.claimSettlement.bind(orderEligibilityClientRef);
    const origDisburse = walletDebitService.disburseSettlement.bind(walletDebitService);
    const origGetOp = walletClientRef.getOperation.bind(walletClientRef);
    const origFindSettlement = paymentStore.client.paymentSettlement.findUnique;
    const secondScanner = new SettlementDisbursementService(
      paymentDbRef,
      orderEligibilityClientRef,
      walletClientRef,
      paymentOutboxRef,
    );

    const completePointOrder = async (c: string, w: string, tag: string) => {
      await walletStore.prisma.wallet.create({ data: { userId: c, balance: 300000n } });
      await walletStore.prisma.wallet.create({ data: { userId: w, balance: 0n } });
      const o = await createOrderThroughProposal(c, w, 200000);
      await ordersService.confirmReadiness(o.id, w);
      const p = await paymentOrders.open(c, { orderId: o.id, method: 'point' });
      await paymentOrders.payWithPoints(c, p.id);
      await drainEvents();
      await ordersService.start(o.id, w);
      await ordersService.addEvidence(o.id, w, {
        mediaType: 'image',
        mediaUrl: `https://cdn.example.com/${tag}.jpg`,
      });
      await ordersService.finish(o.id, w);
      await ordersService.confirmCompletion(o.id, c);
      await drainEvents();
      await new Promise((r) => setTimeout(r, HOLD_MS + 40));
      return o;
    };

    try {
      // 15a (#10): Delayed POST claim A times out -> retry A succeeds -> Wallet fenced -> Payment releases A ->
      // delayed POST claim A finally hits Order HTTP endpoint -> rejected CLAIM_RELEASED, dispute() unblocked, claim B settles!
      const c1 = randomUUID();
      const w1 = randomUUID();
      const o1 = await completePointOrder(c1, w1, 'w15a');
      const p1 = (await paymentStore.client.payment.findUnique({ where: { orderId: o1.id } }))!;

      let releaseDelayedFirstPost!: () => void;
      const delayedFirstPostGate = new Promise<void>((r) => {
        releaseDelayedFirstPost = r;
      });
      let delayedFirstPostResult!: Promise<any>;
      let claimAttempts = 0;

      orderEligibilityClientRef.claimSettlement = (async (orderId: string, body: any) => {
        if (orderId === o1.id) {
          claimAttempts += 1;
          if (claimAttempts === 1) {
            // Simulate HTTP timeout on caller while the in-flight request stays stalled in transit!
            delayedFirstPostResult = delayedFirstPostGate.then(() => origClaim(orderId, body));
            return { outcome: 'unknown', message: 'Order settlement-claim timed out in transit' };
          }
        }
        return origClaim(orderId, body);
      }) as typeof orderEligibilityClientRef.claimSettlement;

      // FirstWallet dispatch fails with unknown (timeout before reaching Wallet) so reconcile fences it!
      let blockFirstDisburse = true;
      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p1.id && blockFirstDisburse) {
          blockFirstDisburse = false;
          throw new Error('Transient upstream timeout before Wallet commit');
        }
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      const t0 = new Date();
      // Sweep 1: POST claim A times out -> orderClaimId = settlement-claim:<p1>:1 persisted
      expect(await settlementDisbursement.processDueSettlements(20, t0)).toBe(0);

      // Sweep 2: Retry of claim A succeeds on Order -> Step 3 dispatches Wallet -> fails before commit -> stays processing (or rejected)
      const t1 = new Date(t0.getTime() + 31_000);
      expect(await settlementDisbursement.processDueSettlements(20, t1)).toBe(0);
      // Force processing reconcile path where Wallet lookup returns missing -> Wallet fence cancels attempt 1 -> releases claim A!
      const s1Row = (await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p1.id },
      }))!;
      await paymentStore.client.paymentSettlement.update({
        where: { id: s1Row.id },
        data: { status: 'processing', nextRetryAt: new Date(t1.getTime() + 31_000) },
      });

      const t2 = new Date(t1.getTime() + 31_000);
      // Freeze temporarily so reconcileProcessingRow returns to pending & releases claim A without immediately claiming B yet
      await paymentStore.client.paymentSettlement.update({
        where: { id: s1Row.id },
        data: { disputeFrozenAt: t2 },
      });
      expect(await settlementDisbursement.processDueSettlements(20, t2)).toBe(0);
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('none');
      expect(s1Row.orderClaimId).toBeNull();
      expect(s1Row.pendingReleaseClaimId).toBeNull();

      // Now the stalled original POST claim A arrives at Order HTTP endpoint AFTER A was already released!
      releaseDelayedFirstPost();
      const lateClaimARes = await delayedFirstPostResult;
      expect(lateClaimARes).toMatchObject({
        outcome: 'denied',
        denyCode: 'CLAIM_RELEASED',
      });
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('none');

      // Customer dispute is NOT blocked because claim A was NOT resurrected!
      await ordersService.dispute(o1.id, c1, { reason: 'Kiểm tra dispute không bị chặn bởi stale claim' });
      await drainEvents();
      expect(orderStore.orders.get(o1.id)!.status).toBe('disputed');

      // Admin dismisses dispute -> Order returns to completed -> release-before-claim on gen 2 -> gen 3 settles cleanly!
      await ordersService.resolveCompletedDispute(
        o1.id,
        adminId,
        {
          action: 'dismiss',
          resolutionNote: 'Đơn đạt yêu cầu sau kiểm tra',
          idempotencyKey: randomUUID(),
        },
        ['Admin'],
      );
      await drainEvents();

      const preReleasedGen2 = `settlement-claim:${p1.id}:2`;
      const preRelRes = await orderEligibilityClientRef.releaseSettlementClaim(o1.id, {
        claimId: preReleasedGen2,
        settled: false,
      });
      expect(preRelRes).toEqual({ outcome: 'released', settlementClaimState: 'none' });
      const lateGen2Claim = await origClaim(o1.id, {
        paymentId: p1.id,
        claimId: preReleasedGen2,
      });
      expect(lateGen2Claim).toMatchObject({ outcome: 'denied', denyCode: 'CLAIM_RELEASED' });

      // Next sweep allocates gen 2 in Payment -> Order replies CLAIM_RELEASED -> Payment clears orderClaimId -> next sweep allocates gen 3 and settles!
      orderEligibilityClientRef.claimSettlement = origClaim;
      const t3 = new Date(t2.getTime() + 60_000);
      expect(await settlementDisbursement.processDueSettlements(20, t3)).toBe(0);
      expect(s1Row.orderClaimId).toBeNull();

      const t4 = new Date(t3.getTime() + 1_000);
      expect(await settlementDisbursement.processDueSettlements(20, t4)).toBe(1);
      expect(s1Row.claimGeneration).toBe(3);
      expect(s1Row.status).toBe('settled');
      expect(orderStore.orders.get(o1.id)!.settlementClaimState).toBe('settled');
      expect(await walletBalance({ userId: w1 })).toBe(180000n);

      // 15b (#11): Barrier AFTER reading leaseToken snapshot and BEFORE updating settlement in Step 3
      const c2 = randomUUID();
      const w2 = randomUUID();
      const o2 = await completePointOrder(c2, w2, 'w15b');
      const p2 = (await paymentStore.client.payment.findUnique({ where: { orderId: o2.id } }))!;
      const s2Row = (await paymentStore.client.paymentSettlement.findUnique({
        where: { paymentId: p2.id },
      }))!;

      let s2Finds = 0;
      let pausedAfterTokenRead!: () => void;
      const pausedAfterTokenReadPromise = new Promise<void>((r) => {
        pausedAfterTokenRead = r;
      });
      let resumeStaleWriter!: () => void;
      const resumeStaleWriterGate = new Promise<void>((r) => {
        resumeStaleWriter = r;
      });

      // Temporarily bypass paymentStore's single-queue lockChain on stale read pause to simulate two concurrent DB sessions
      // where session B runs acquireWorkerLease between session A's unlocked read and write:
      paymentStore.client.paymentSettlement.findUnique = async (args: any) => {
        const res = await origFindSettlement(args);
        if (res && res.id === s2Row.id && !args?.include) {
          s2Finds += 1;
          const snapshot = { ...res };
          if (s2Finds === 2) {
            pausedAfterTokenRead();
            await resumeStaleWriterGate;
          }
          return snapshot;
        }
        return res;
      };
      // Allow non-blocking $transaction entry during this subtest so secondScanner can run concurrently while first is paused inside tx
      const origPaymentTx = paymentStore.client.$transaction;
      paymentStore.client.$transaction = async (arg: any) =>
        Array.isArray(arg) ? Promise.all(arg) : arg(paymentStore.client);

      let disburseCallsForP2 = 0;
      walletDebitService.disburseSettlement = (async (dto: any) => {
        if (dto.paymentId === p2.id) disburseCallsForP2 += 1;
        return origDisburse(dto);
      }) as typeof walletDebitService.disburseSettlement;

      const t5 = new Date(t4.getTime() + 60_000);
      const staleSweepPromise = settlementDisbursement.processDueSettlements(20, t5);
      await pausedAfterTokenReadPromise;

      // Second scanner steals expired lease at t5 + 31s and settles cleanly!
      const t6 = new Date(t5.getTime() + 31_000);
      expect(await secondScanner.processDueSettlements(20, t6)).toBe(1);
      expect(disburseCallsForP2).toBe(1);
      expect(s2Row.status).toBe('settled');

      // Stale first scanner resumes right before its Step 3 CAS update -> CAS sees count=0 and skips cleanly!
      resumeStaleWriter();
      expect(await staleSweepPromise).toBe(0);
      expect(disburseCallsForP2).toBe(1);
      expect(s2Row.status).toBe('settled');
      expect(await walletBalance({ userId: w2 })).toBe(180000n);
      paymentStore.client.$transaction = origPaymentTx;
    } finally {
      orderEligibilityClientRef.claimSettlement = origClaim;
      walletDebitService.disburseSettlement = origDisburse;
      walletClientRef.getOperation = origGetOp;
      paymentStore.client.paymentSettlement.findUnique = origFindSettlement;
    }
  });
});
