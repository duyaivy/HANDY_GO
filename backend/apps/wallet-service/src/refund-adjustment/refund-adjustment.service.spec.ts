import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PaymentDebitService } from '../payment-debit/payment-debit.service.js';
import { WalletLedgerService } from '../wallet-ledger/wallet-ledger.service.js';
import {
  REFUND_CANCELLED_FAILURE_CODE,
  RefundAdjustmentService,
} from './refund-adjustment.service.js';

interface LedgerWallet {
  id: string;
  userId: string | null;
  systemKey: string | null;
  balance: bigint;
  reservedBalance: bigint;
  status: 'active' | 'frozen' | 'closed';
}

interface LedgerTransfer {
  id: string;
  operationId: string;
  idempotencyKey: string;
  kind: string;
  totalAmount: bigint;
  status: 'pending' | 'completed' | 'reversed' | 'failed';
  metadata: unknown;
  createdAt: Date;
}

interface LedgerTxEntry {
  id: string;
  walletId: string;
  transferId: string | null;
  type: string;
  direction: 'debit' | 'credit';
  amount: bigint;
  balanceBefore: bigint | null;
  balanceAfter: bigint | null;
  status: 'pending' | 'completed' | 'reversed' | 'failed';
  operationId: string | null;
  referenceId: string | null;
  createdAt: Date;
}

function createTransactionalWalletPrisma(seedWallets: LedgerWallet[]) {
  let wallets = new Map<string, LedgerWallet>(
    seedWallets.map((w) => [w.id, { ...w }]),
  );
  let transfers: LedgerTransfer[] = [];
  let transactions: LedgerTxEntry[] = [];
  let outboxEvents: Array<{ eventType: string; payload: Record<string, unknown> }> = [];
  let auditLogs: Array<Record<string, unknown>> = [];

  const buildTxApi = (
    wMap: Map<string, LedgerWallet>,
    tList: LedgerTransfer[],
    txList: LedgerTxEntry[],
    oList: Array<{ eventType: string; payload: Record<string, unknown> }>,
    aList: Array<Record<string, unknown>>,
  ) => ({
    $queryRaw: vi.fn(async () => []),
    wallet: {
      findUnique: vi.fn(
        async ({ where }: { where: { id?: string; userId?: string; systemKey?: string } }) => {
          for (const w of wMap.values()) {
            if (where.id && w.id === where.id) return { ...w };
            if (where.userId && w.userId === where.userId) return { ...w };
            if (where.systemKey && w.systemKey === where.systemKey) return { ...w };
          }
          return null;
        },
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { balance: { increment?: bigint; decrement?: bigint } };
        }) => {
          const w = wMap.get(where.id);
          if (!w) throw new Error('Wallet not found');
          if (data.balance.decrement !== undefined) w.balance -= data.balance.decrement;
          if (data.balance.increment !== undefined) w.balance += data.balance.increment;
          return { ...w };
        },
      ),
    },
    walletTransfer: {
      findUnique: vi.fn(
        async ({ where }: { where: { id?: string; operationId?: string; idempotencyKey?: string } }) => {
          const found = tList.find(
            (t) =>
              (where.id && t.id === where.id) ||
              (where.operationId && t.operationId === where.operationId) ||
              (where.idempotencyKey && t.idempotencyKey === where.idempotencyKey),
          );
          return found ? { ...found } : null;
        },
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where?: {
            kind?: string;
            status?: string;
            operationId?: { startsWith?: string };
          };
        }) => {
          const found = tList.find((t) => {
            if (where?.kind && t.kind !== where.kind) return false;
            if (where?.status && t.status !== where.status) return false;
            if (
              where?.operationId?.startsWith &&
              !t.operationId.startsWith(where.operationId.startsWith)
            )
              return false;
            return true;
          });
          return found ? { ...found } : null;
        },
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: {
            kind?: string;
            status?: string;
            operationId?: { startsWith?: string };
          };
        }) => {
          return tList
            .filter((t) => {
              if (where?.kind && t.kind !== where.kind) return false;
              if (where?.status && t.status !== where.status) return false;
              if (
                where?.operationId?.startsWith &&
                !t.operationId.startsWith(where.operationId.startsWith)
              )
                return false;
              return true;
            })
            .map((t) => ({ ...t }));
        },
      ),
      aggregate: vi.fn(
        async ({
          where,
        }: {
          where?: {
            kind?: string;
            status?: string;
            operationId?: { startsWith?: string };
          };
        }) => {
          const matching = tList.filter((t) => {
            if (where?.kind && t.kind !== where.kind) return false;
            if (where?.status && t.status !== where.status) return false;
            if (
              where?.operationId?.startsWith &&
              !t.operationId.startsWith(where.operationId.startsWith)
            )
              return false;
            return true;
          });
          const sum = matching.reduce((acc, row) => acc + row.totalAmount, 0n);
          return { _sum: { totalAmount: matching.length > 0 ? sum : null } };
        },
      ),
      create: vi.fn(async ({ data }: { data: Omit<LedgerTransfer, 'id' | 'createdAt'> }) => {
        const created: LedgerTransfer = {
          id: randomUUID(),
          createdAt: new Date(),
          ...data,
        };
        tList.push(created);
        return { ...created };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Partial<LedgerTransfer> }) => {
          const found = tList.find((t) => t.id === where.id);
          if (!found) throw new Error('Transfer not found');
          Object.assign(found, data);
          return { ...found };
        },
      ),
    },
    walletTransaction: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            walletId: string;
            transferId?: string;
            type: string;
            direction: 'debit' | 'credit';
            amount: bigint;
            balanceBefore?: bigint;
            balanceAfter?: bigint;
            operationId?: string;
            referenceId?: string;
          };
        }) => {
          const created: LedgerTxEntry = {
            id: randomUUID(),
            walletId: data.walletId,
            transferId: data.transferId ?? null,
            type: data.type,
            direction: data.direction,
            amount: data.amount,
            balanceBefore: data.balanceBefore ?? null,
            balanceAfter: data.balanceAfter ?? null,
            status: 'completed',
            operationId: data.operationId ?? null,
            referenceId: data.referenceId ?? null,
            createdAt: new Date(),
          };
          txList.push(created);
          return { ...created };
        },
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: {
            transferId?: string | { in?: string[] };
            walletId?: string;
            referenceId?: string;
            status?: string;
          };
        }) => {
          return txList
            .filter((e) => {
              if (typeof where?.transferId === 'string' && e.transferId !== where.transferId)
                return false;
              if (
                where?.transferId &&
                typeof where.transferId === 'object' &&
                where.transferId.in &&
                (!e.transferId || !where.transferId.in.includes(e.transferId))
              )
                return false;
              if (where?.walletId && e.walletId !== where.walletId) return false;
              if (where?.referenceId && e.referenceId !== where.referenceId) return false;
              if (where?.status && e.status !== where.status) return false;
              return true;
            })
            .sort((a, b) => a.walletId.localeCompare(b.walletId))
            .map((e) => ({ ...e }));
        },
      ),
      groupBy: vi.fn(
        async ({
          where,
        }: {
          by: string[];
          where?: {
            walletId?: { in?: string[] };
            direction?: string;
            type?: string;
            referenceId?: string;
          };
        }) => {
          const sums = new Map<string, bigint>();
          for (const e of txList) {
            if (where?.walletId?.in && !where.walletId.in.includes(e.walletId)) continue;
            if (where?.direction && e.direction !== where.direction) continue;
            if (where?.type && e.type !== where.type) continue;
            if (where?.referenceId && e.referenceId !== where.referenceId) continue;
            sums.set(e.walletId, (sums.get(e.walletId) ?? 0n) + e.amount);
          }
          return Array.from(sums.entries()).map(([walletId, amount]) => ({
            walletId,
            _sum: { amount },
          }));
        },
      ),
    },
    outboxEvent: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where?: { eventType?: string; payload?: { path?: string[]; equals?: string } };
        }) => {
          const found = oList.find((ev) => {
            if (where?.eventType && ev.eventType !== where.eventType) return false;
            if (
              where?.payload?.path?.[0] === 'eventId' &&
              ev.payload.eventId !== where.payload.equals
            )
              return false;
            return true;
          });
          return found ?? null;
        },
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { eventType: string; payload: Record<string, unknown> };
        }) => {
          oList.push(data);
          return { id: randomUUID(), ...data };
        },
      ),
    },
    walletAuditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        aList.push(data);
        return { id: randomUUID(), ...data };
      }),
    },
  });

  const rootApi = {
    get wallets() {
      return wallets;
    },
    get transfers() {
      return transfers;
    },
    get transactions() {
      return transactions;
    },
    get outboxEvents() {
      return outboxEvents;
    },
    get auditLogs() {
      return auditLogs;
    },
    ...buildTxApi(wallets, transfers, transactions, outboxEvents, auditLogs),
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg !== 'function') {
        return Promise.all(arg as Promise<unknown>[]);
      }
      // Snapshot state so rolled-back transactions do not mutate ledger state!
      const snapWallets = new Map(
        Array.from(wallets.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const snapTransfers = transfers.map((t) => ({ ...t }));
      const snapTransactions = transactions.map((e) => ({ ...e }));
      const snapOutbox = outboxEvents.map((o) => ({ ...o }));
      const snapAudit = auditLogs.map((a) => ({ ...a }));
      const txApi = buildTxApi(
        snapWallets,
        snapTransfers,
        snapTransactions,
        snapOutbox,
        snapAudit,
      );
      const result = await (arg as (tx: typeof txApi) => Promise<unknown>)(txApi);
      wallets.clear();
      for (const [k, v] of snapWallets.entries()) wallets.set(k, v);
      transfers.splice(0, transfers.length, ...snapTransfers);
      transactions.splice(0, transactions.length, ...snapTransactions);
      outboxEvents.splice(0, outboxEvents.length, ...snapOutbox);
      auditLogs.splice(0, auditLogs.length, ...snapAudit);
      return result;
    }),
  };

  return rootApi;
}

function buildLedgerEnv(customerBalance = 1_000_000n) {
  const customerId = randomUUID();
  const workerId = randomUUID();
  const customerWalletId = `00000000-0000-4000-8000-000000000001`;
  const workerWalletId = `00000000-0000-4000-8000-000000000002`;
  const escrowWalletId = `00000000-0000-4000-8000-000000000003`;
  const platformWalletId = `00000000-0000-4000-8000-000000000004`;

  const prisma = createTransactionalWalletPrisma([
    {
      id: customerWalletId,
      userId: customerId,
      systemKey: null,
      balance: customerBalance,
      reservedBalance: 0n,
      status: 'active',
    },
    {
      id: workerWalletId,
      userId: workerId,
      systemKey: null,
      balance: 0n,
      reservedBalance: 0n,
      status: 'active',
    },
    {
      id: escrowWalletId,
      userId: null,
      systemKey: 'ORDER_ESCROW',
      balance: 0n,
      reservedBalance: 0n,
      status: 'active',
    },
    {
      id: platformWalletId,
      userId: null,
      systemKey: 'PLATFORM_FEES',
      balance: 0n,
      reservedBalance: 0n,
      status: 'active',
    },
  ]);

  const ledger = new WalletLedgerService(prisma as never);
  const debitService = new PaymentDebitService(ledger);
  const refundService = new RefundAdjustmentService(ledger);

  return {
    customerId,
    workerId,
    customerWalletId,
    workerWalletId,
    escrowWalletId,
    platformWalletId,
    prisma,
    ledger,
    debitService,
    refundService,
  };
}

describe('RefundAdjustmentService', () => {
  it('keeps new Cash refunds in review in production without posting a transfer', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const tx = { $queryRaw: vi.fn(), walletTransfer: { findUnique: vi.fn().mockResolvedValue(null) } };
      const prisma = {
        $transaction: vi.fn(async (arg: unknown) => typeof arg === 'function' ? arg(tx) : Promise.all(arg as unknown[])),
        outboxEvent: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
        walletAuditLog: { create: vi.fn().mockResolvedValue({}) },
      };
      const posting = vi.fn();
      const service = new RefundAdjustmentService({ prisma, createBalancedTransferInTx: posting } as never);
      await expect(service.refund('u1', { paymentId: 'p1', refundId: 'r1', amount: '10', method: 'cash', grossAmount: '10' })).rejects.toMatchObject({ status: 409 });
      expect(posting).not.toHaveBeenCalled();
      expect(prisma.walletAuditLog.create).toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it('rejects a refund with no original payment', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      walletTransfer: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const ledger = { prisma: { $transaction: vi.fn(async (fn) => fn(tx)) } };
    const service = new RefundAdjustmentService(ledger as never);
    await expect(service.refund('u1', { paymentId: 'p1', refundId: 'r1', amount: '10' })).rejects.toMatchObject({ status: 404 });
  });

  it('refund thiếu nguồn → 409, ghi needs_review (audit + outbox), không tạo posting', async () => {
    const tx = {
      walletTransfer: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue({ id: 'orig' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'orig' }]),
      },
      $queryRaw: vi.fn(),
      walletTransaction: { findMany: vi.fn().mockResolvedValue([{ direction: 'debit', walletId: 'w', amount: 10n }]) },
    };
    const prisma = {
      $transaction: vi.fn(async (arg: unknown) => (typeof arg === 'function' ? arg(tx) : Promise.all(arg as unknown[]))),
      outboxEvent: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
      walletAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = new RefundAdjustmentService({ prisma } as never);
    await expect(service.refund('u1', { paymentId: 'p1', refundId: 'r1', amount: '10' })).rejects.toMatchObject({ status: 409 });
    expect(prisma.walletAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'wallet.refund.needs_review', targetUserId: 'u1' }) }),
    );
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'wallet.refund.needs_review' }) }),
    );
  });

  it('cancelRefundOperation writes a durable failed tombstone under advisory lock and replays idempotently', async () => {
    const paymentId = randomUUID();
    const refundId = randomUUID();
    const customerUserId = randomUUID();
    const actorUserId = randomUUID();
    const tombstoneId = randomUUID();
    const operationId = `${paymentId}:refund:${refundId}`;
    const idempotencyKey = `refund:${refundId}`;
    let stored: Record<string, unknown> | null = null;
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      walletTransfer: {
        findUnique: vi.fn(async () => stored),
        create: vi.fn(async ({ data }: any) => {
          stored = { id: tombstoneId, ...data };
          return stored;
        }),
      },
      walletAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: any) => fn(tx)),
    };
    const service = new RefundAdjustmentService({ prisma } as never);

    const first = await service.cancelRefundOperation({
      paymentId,
      refundId,
      customerUserId,
      amount: '200000',
      actorUserId,
      reason: 'Superseded by admin override',
    });
    expect(first).toEqual({
      outcome: 'cancelled',
      operationId,
      transferId: tombstoneId,
      kind: 'refund',
      status: 'failed',
      amount: '200000',
      failureCode: REFUND_CANCELLED_FAILURE_CODE,
      idempotentReplay: false,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.walletTransfer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          operationId,
          idempotencyKey,
          kind: 'refund',
          totalAmount: 200000n,
          status: 'failed',
        }),
      }),
    );
    expect(tx.walletAuditLog.create).toHaveBeenCalledTimes(1);

    const replay = await service.cancelRefundOperation({
      paymentId,
      refundId,
      customerUserId,
      amount: '200000',
      actorUserId,
      reason: 'Superseded by admin override',
    });
    expect(replay).toEqual({
      outcome: 'cancelled',
      operationId,
      transferId: tombstoneId,
      kind: 'refund',
      status: 'failed',
      amount: '200000',
      failureCode: REFUND_CANCELLED_FAILURE_CODE,
      idempotentReplay: true,
    });
    expect(tx.walletTransfer.create).toHaveBeenCalledTimes(1);
  });

  it('cancelRefundOperation reports already_completed and never overwrites a committed refund', async () => {
    const paymentId = randomUUID();
    const refundId = randomUUID();
    const customerUserId = randomUUID();
    const transferId = randomUUID();
    const operationId = `${paymentId}:refund:${refundId}`;
    const idempotencyKey = `refund:${refundId}`;
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      walletTransfer: {
        findUnique: vi.fn().mockResolvedValue({
          id: transferId,
          operationId,
          idempotencyKey,
          kind: 'refund',
          totalAmount: 200000n,
          status: 'completed',
          metadata: {},
        }),
        create: vi.fn(),
      },
      walletAuditLog: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: any) => fn(tx)),
    };
    const service = new RefundAdjustmentService({ prisma } as never);

    const res = await service.cancelRefundOperation({
      paymentId,
      refundId,
      customerUserId,
      amount: '200000',
      reason: 'Attempt override after commit',
    });
    expect(res).toEqual({
      outcome: 'already_completed',
      operationId,
      transferId,
      kind: 'refund',
      status: 'completed',
      amount: '200000',
      idempotentReplay: true,
    });
    expect(tx.walletTransfer.create).not.toHaveBeenCalled();
    expect(tx.walletAuditLog.create).not.toHaveBeenCalled();
  });

  it('refund rejects a fenced/cancelled operationId with 409 without posting or emitting needs_review', async () => {
    const paymentId = randomUUID();
    const refundId = randomUUID();
    const userId = randomUUID();
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      walletTransfer: {
        findUnique: vi.fn().mockResolvedValue({
          id: randomUUID(),
          operationId: `${paymentId}:refund:${refundId}`,
          idempotencyKey: `refund:${refundId}`,
          kind: 'refund',
          totalAmount: 0n,
          status: 'failed',
          metadata: { failureCode: REFUND_CANCELLED_FAILURE_CODE },
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: any) => fn(tx)),
      outboxEvent: { findFirst: vi.fn(), create: vi.fn() },
      walletAuditLog: { create: vi.fn() },
    };
    const posting = vi.fn();
    const service = new RefundAdjustmentService({
      prisma,
      createBalancedTransferInTx: posting,
    } as never);

    await expect(
      service.refund(userId, {
        paymentId,
        refundId,
        amount: '200000',
        method: 'point',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(posting).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    expect(prisma.walletAuditLog.create).not.toHaveBeenCalled();
  });

  it('Branch A (Legacy): recovers proportionally from worker + PLATFORM_FEES when payment did not use ORDER_ESCROW', async () => {
    const {
      customerId,
      customerWalletId,
      workerWalletId,
      escrowWalletId,
      platformWalletId,
      prisma,
      ledger,
      refundService,
    } = buildLedgerEnv(500_000n);
    const paymentId = randomUUID();

    // Simulate pre-HG-99 1-step payment: Customer -> Worker (180k) + PLATFORM_FEES (20k)
    await ledger.createBalancedTransfer({
      operationId: `${paymentId}:legacy-attempt`,
      idempotencyKey: `${paymentId}:legacy-attempt`,
      kind: 'payment',
      postings: [
        {
          walletId: customerWalletId,
          direction: 'debit',
          amount: 200_000n,
          type: 'payment_debit',
          referenceId: paymentId,
        },
        {
          walletId: workerWalletId,
          direction: 'credit',
          amount: 180_000n,
          type: 'worker_earning',
          referenceId: paymentId,
        },
        {
          walletId: platformWalletId,
          direction: 'credit',
          amount: 20_000n,
          type: 'platform_fee',
          referenceId: paymentId,
        },
      ],
    });

    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-legacy-1',
      amount: '50000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(350_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(135_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(15_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);

    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-legacy-2',
      amount: '150000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(500_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
  });

  it('Branch B (Escrow unsettled): aggregates base + extra cost payments and refunds directly from ORDER_ESCROW', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      workerWalletId,
      escrowWalletId,
      platformWalletId,
      prisma,
      debitService,
      refundService,
    } = buildLedgerEnv(500_000n);
    const paymentId = randomUUID();

    // Base order 200k + Extra cost 50k = 250k in ORDER_ESCROW
    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-extra-1',
      workerUserId: workerId,
      grossAmount: '50000',
      isExtraCost: true,
      extraCostId: 'extra-1',
    });

    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(250_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(250_000n);

    // Full refund of 250k (base + extra cost) before settlement
    const refundRes = await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-escrow-full',
      amount: '250000',
      method: 'point',
    });

    expect(refundRes.status).toBe('completed');
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(500_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(0n);

    // Over-refund beyond aggregated totalPaid (250k) must be rejected
    await expect(
      refundService.refund(customerId, {
        paymentId,
        refundId: 'r-escrow-over',
        amount: '1',
        method: 'point',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('Branch C (Escrow settled): recovers proportionally from worker + PLATFORM_FEES after settlement, excluding prior pre-settlement escrow refunds', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      workerWalletId,
      escrowWalletId,
      platformWalletId,
      prisma,
      debitService,
      refundService,
    } = buildLedgerEnv(500_000n);
    const paymentId = randomUUID();

    // 1. Base 200k + Extra 50k = 250k held in ORDER_ESCROW
    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-extra',
      workerUserId: workerId,
      grossAmount: '50000',
      isExtraCost: true,
      extraCostId: 'extra-1',
    });

    // 2. Partial refund of 50k BEFORE settlement (recovered from ORDER_ESCROW)
    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-pre-settlement',
      amount: '50000',
      method: 'point',
    });
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(200_000n);
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(300_000n);

    // 3. After 36h, remaining 200k is disbursed: worker gets 180k (90%), platform gets 20k (10%)
    await debitService.disburseSettlement({
      paymentId,
      workerUserId: workerId,
      grossAmount: '200000',
      workerEarning: '180000',
      platformFee: '20000',
    });
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(180_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(20_000n);

    // 4. Post-settlement refund of 100k (within 7-day window): recovers 90k from worker + 10k from PLATFORM_FEES
    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-post-settlement-1',
      amount: '100000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(400_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(90_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(10_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);

    // 5. Post-settlement refund of remaining 100k brings customer back to 500k and zeroes worker + PLATFORM_FEES
    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-post-settlement-2',
      amount: '100000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(500_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(0n);
  });

  it('Branch C (Escrow settled): emits wallet.refund.needs_review when worker already withdrew funds after settlement', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      workerWalletId,
      platformWalletId,
      prisma,
      debitService,
      refundService,
    } = buildLedgerEnv(300_000n);
    const paymentId = randomUUID();

    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await debitService.disburseSettlement({
      paymentId,
      workerUserId: workerId,
      grossAmount: '200000',
      workerEarning: '180000',
      platformFee: '20000',
    });

    // Simulate worker withdrawing all 180k
    prisma.wallets.get(workerWalletId)!.balance = 0n;

    await expect(
      refundService.refund(customerId, {
        paymentId,
        refundId: 'r-needs-review',
        amount: '200000',
        method: 'point',
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Customer and platform balances remain untouched after rollback; needs_review recorded
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(100_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(20_000n);
    expect(prisma.auditLogs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'wallet.refund.needs_review',
          targetUserId: customerId,
        }),
      ]),
    );
    expect(prisma.outboxEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: 'wallet.refund.needs_review',
        }),
      ]),
    );
  });

  it('routes refunds via Branch B after a fenced settlement attempt and via Branch C when an attempt-scoped settlement succeeded (PR #116 P1 #07)', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      workerWalletId,
      escrowWalletId,
      platformWalletId,
      prisma,
      debitService,
      refundService,
    } = buildLedgerEnv(500_000n);
    const paymentId = randomUUID();

    await debitService.debit(customerId, {
      paymentId,
      attemptId: 'att-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });

    // Attempt 1 is fenced/cancelled (failed tombstone) -> escrow remains unsettled
    await debitService.cancelSettlementOperation({
      paymentId,
      operationId: `settlement:${paymentId}:1`,
      grossAmount: '200000',
      reason: 'Timed out before commit',
    });

    // Partial 50k refund recovers directly from ORDER_ESCROW (Branch B)
    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-after-fence',
      amount: '50000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(350_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(150_000n);

    // Attempt 2 disburses remaining 150k (135k worker, 15k fee)
    await debitService.disburseSettlement({
      paymentId,
      attemptNo: 2,
      workerUserId: workerId,
      grossAmount: '150000',
      workerEarning: '135000',
      platformFee: '15000',
    });
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(135_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(15_000n);

    // Post-settlement refund of 50k discovers attempt 2 and recovers proportionally from worker + PLATFORM_FEES (Branch C)
    await refundService.refund(customerId, {
      paymentId,
      refundId: 'r-after-attempt2',
      amount: '50000',
      method: 'point',
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(400_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(90_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(10_000n);
  });
});
