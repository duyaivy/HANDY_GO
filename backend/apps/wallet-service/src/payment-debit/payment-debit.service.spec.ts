import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { WalletLedgerService } from '../wallet-ledger/wallet-ledger.service.js';
import { PaymentDebitController } from './payment-debit.controller.js';
import { PaymentDebitService } from './payment-debit.service.js';

interface InMemoryWallet {
  id: string;
  userId: string | null;
  systemKey: string | null;
  balance: bigint;
  reservedBalance: bigint;
  status: 'active' | 'frozen' | 'closed';
}

interface InMemoryTransfer {
  id: string;
  operationId: string;
  idempotencyKey: string;
  kind: string;
  totalAmount: bigint;
  status: 'pending' | 'completed' | 'reversed' | 'failed';
  metadata: unknown;
  createdAt: Date;
}

interface InMemoryTransaction {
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

function createInMemoryWalletPrisma(seedWallets: InMemoryWallet[]) {
  const wallets = new Map<string, InMemoryWallet>(
    seedWallets.map((w) => [w.id, { ...w }]),
  );
  const transfers: InMemoryTransfer[] = [];
  const transactions: InMemoryTransaction[] = [];
  const outboxEvents: Array<{ eventType: string; payload: unknown }> = [];
  const rawQueries: Array<{ strings: readonly string[]; values: unknown[] }> = [];

  const api = {
    wallets,
    transfers,
    transactions,
    outboxEvents,
    rawQueries,
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      rawQueries.push({ strings: Array.from(strings), values });
      return [];
    }),
    wallet: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; userId?: string; systemKey?: string } }) => {
        for (const wallet of wallets.values()) {
          if (where.id && wallet.id === where.id) return { ...wallet };
          if (where.userId && wallet.userId === where.userId) return { ...wallet };
          if (where.systemKey && wallet.systemKey === where.systemKey) return { ...wallet };
        }
        return null;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { balance: { increment?: bigint; decrement?: bigint } };
        }) => {
          const current = wallets.get(where.id);
          if (!current) throw new Error('Wallet not found');
          if (data.balance.decrement !== undefined) {
            current.balance -= data.balance.decrement;
          }
          if (data.balance.increment !== undefined) {
            current.balance += data.balance.increment;
          }
          return { ...current };
        },
      ),
    },
    walletTransfer: {
      findUnique: vi.fn(
        async ({ where }: { where: { operationId?: string; idempotencyKey?: string; id?: string } }) => {
          const found = transfers.find(
            (t) =>
              (where.operationId && t.operationId === where.operationId) ||
              (where.idempotencyKey && t.idempotencyKey === where.idempotencyKey) ||
              (where.id && t.id === where.id),
          );
          return found ? { ...found } : null;
        },
      ),
      create: vi.fn(async ({ data }: { data: Omit<InMemoryTransfer, 'id' | 'createdAt'> }) => {
        const created: InMemoryTransfer = {
          id: randomUUID(),
          createdAt: new Date(),
          ...data,
        };
        transfers.push(created);
        return { ...created };
      }),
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
          const created: InMemoryTransaction = {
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
          transactions.push(created);
          return { ...created };
        },
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: {
            walletId?: string;
            referenceId?: string;
            status?: string;
            transferId?: string;
          };
        }) => {
          return transactions
            .filter((tx) => {
              if (where?.walletId && tx.walletId !== where.walletId) return false;
              if (where?.referenceId && tx.referenceId !== where.referenceId) return false;
              if (where?.status && tx.status !== where.status) return false;
              if (where?.transferId && tx.transferId !== where.transferId) return false;
              return true;
            })
            .map((tx) => ({ ...tx }));
        },
      ),
    },
    outboxEvent: {
      create: vi.fn(async ({ data }: { data: { eventType: string; payload: unknown } }) => {
        outboxEvents.push(data);
        return { id: randomUUID(), ...data };
      }),
    },
    $transaction: vi.fn(async (fn: (tx: typeof api) => Promise<unknown>) => fn(api)),
  };

  return api;
}

function buildFixture(customerBalance = 500_000n) {
  const customerId = randomUUID();
  const workerId = randomUUID();
  const customerWalletId = randomUUID();
  const workerWalletId = randomUUID();
  const escrowWalletId = randomUUID();
  const platformWalletId = randomUUID();

  const prisma = createInMemoryWalletPrisma([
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
  const service = new PaymentDebitService(ledger);

  return {
    customerId,
    workerId,
    customerWalletId,
    workerWalletId,
    escrowWalletId,
    platformWalletId,
    prisma,
    ledger,
    service,
  };
}

describe('PaymentDebitService', () => {
  it('rejects unbalanced payment allocation when workerEarning and platformFee are provided', async () => {
    const ledger = {
      prisma: { wallet: { findUnique: vi.fn() } },
      createBalancedTransfer: vi.fn(),
    };
    const service = new PaymentDebitService(ledger as never);
    await expect(
      service.debit('customer', {
        paymentId: 'p1',
        attemptId: 'a1',
        workerUserId: 'worker',
        grossAmount: '100',
        workerEarning: '80',
        platformFee: '10',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(ledger.createBalancedTransfer).not.toHaveBeenCalled();
  });

  it('debit() holds full grossAmount in ORDER_ESCROW without crediting worker or PLATFORM_FEES', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      workerWalletId,
      escrowWalletId,
      platformWalletId,
      prisma,
      service,
    } = buildFixture(500_000n);
    const paymentId = randomUUID();

    const res = await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-1',
      workerUserId: workerId,
      grossAmount: '200000',
    });

    expect(res).toEqual({
      operationId: `${paymentId}:attempt-1`,
      status: 'completed',
      failureCode: undefined,
      idempotentReplay: false,
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(300_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(200_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(0n);

    expect(prisma.transactions).toHaveLength(2);
    expect(prisma.transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          walletId: customerWalletId,
          direction: 'debit',
          type: 'payment_debit',
          amount: 200_000n,
          balanceBefore: 500_000n,
          balanceAfter: 300_000n,
          referenceId: paymentId,
        }),
        expect.objectContaining({
          walletId: escrowWalletId,
          direction: 'credit',
          type: 'escrow_hold',
          amount: 200_000n,
          balanceBefore: 0n,
          balanceAfter: 200_000n,
          referenceId: paymentId,
        }),
      ]),
    );
  });

  it('debit() records extra_cost_debit when isExtraCost is true and accumulates into ORDER_ESCROW', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      escrowWalletId,
      workerWalletId,
      prisma,
      service,
    } = buildFixture(500_000n);
    const paymentId = randomUUID();

    await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-base',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-extra-1',
      workerUserId: workerId,
      grossAmount: '50000',
      isExtraCost: true,
      extraCostId: 'extra-1',
    });

    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(250_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(250_000n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          walletId: customerWalletId,
          direction: 'debit',
          type: 'extra_cost_debit',
          amount: 50_000n,
          referenceId: paymentId,
        }),
        expect.objectContaining({
          walletId: escrowWalletId,
          direction: 'credit',
          type: 'escrow_hold',
          amount: 50_000n,
          referenceId: paymentId,
        }),
      ]),
    );
  });

  it('debit() returns failed with INSUFFICIENT_FUNDS when customer lacks balance and leaves all balances unchanged', async () => {
    const {
      customerId,
      workerId,
      customerWalletId,
      escrowWalletId,
      workerWalletId,
      prisma,
      service,
    } = buildFixture(100_000n);
    const paymentId = randomUUID();

    const res = await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-insufficient',
      workerUserId: workerId,
      grossAmount: '250000',
    });

    expect(res).toEqual({
      operationId: `${paymentId}:attempt-insufficient`,
      status: 'failed',
      failureCode: 'INSUFFICIENT_FUNDS',
      idempotentReplay: false,
    });
    expect(prisma.wallets.get(customerWalletId)!.balance).toBe(100_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);
    expect(prisma.transactions).toHaveLength(0);
  });

  it('disburseSettlement() releases ORDER_ESCROW to worker and PLATFORM_FEES, acquires advisory lock, and replays idempotently', async () => {
    const {
      customerId,
      workerId,
      escrowWalletId,
      workerWalletId,
      platformWalletId,
      prisma,
      service,
    } = buildFixture(500_000n);
    const paymentId = randomUUID();

    await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-1',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await service.debit(customerId, {
      paymentId,
      attemptId: 'attempt-extra',
      workerUserId: workerId,
      grossAmount: '50000',
      isExtraCost: true,
      extraCostId: 'extra-1',
    });

    const first = await service.disburseSettlement({
      paymentId,
      workerUserId: workerId,
      grossAmount: '250000',
      workerEarning: '225000',
      platformFee: '25000',
    });

    expect(first).toMatchObject({
      operationId: `settlement:${paymentId}`,
      status: 'completed',
      amount: '250000',
      idempotentReplay: false,
    });
    expect(typeof first.transferId).toBe('string');
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(0n);
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(225_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(25_000n);

    const hasAdvisoryLock = prisma.rawQueries.some(
      (q) =>
        q.strings.join('?').includes('pg_advisory_xact_lock(hashtext(') &&
        q.values.includes(paymentId),
    );
    expect(hasAdvisoryLock).toBe(true);

    const replay = await service.disburseSettlement({
      paymentId,
      workerUserId: workerId,
      grossAmount: '250000',
      workerEarning: '225000',
      platformFee: '25000',
    });
    expect(replay).toEqual({
      ...first,
      idempotentReplay: true,
    });
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(225_000n);
    expect(prisma.wallets.get(platformWalletId)!.balance).toBe(25_000n);

    // Mutated replay split or amount must be rejected with 409 Conflict
    await expect(
      service.disburseSettlement({
        paymentId,
        workerUserId: workerId,
        grossAmount: '250000',
        workerEarning: '200000',
        platformFee: '50000',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('disburseSettlement() enforces Escrow Conservation Guard (409 Conflict) when exceeding remaining escrowed funds for paymentId', async () => {
    const {
      customerId,
      workerId,
      escrowWalletId,
      workerWalletId,
      prisma,
      service,
    } = buildFixture(1_000_000n);
    const paymentA = randomUUID();
    const paymentB = randomUUID();

    // Even when ORDER_ESCROW has plenty of funds from paymentB, paymentA cannot over-disburse!
    await service.debit(customerId, {
      paymentId: paymentA,
      attemptId: 'a1',
      workerUserId: workerId,
      grossAmount: '200000',
    });
    await service.debit(customerId, {
      paymentId: paymentB,
      attemptId: 'b1',
      workerUserId: workerId,
      grossAmount: '300000',
    });

    // Simulate a prior partial refund of 50_000 from ORDER_ESCROW for paymentA
    prisma.wallets.get(escrowWalletId)!.balance -= 50_000n;
    prisma.transactions.push({
      id: randomUUID(),
      walletId: escrowWalletId,
      transferId: randomUUID(),
      type: 'refund_recovery',
      direction: 'debit',
      amount: 50_000n,
      balanceBefore: 500_000n,
      balanceAfter: 450_000n,
      status: 'completed',
      operationId: `${paymentA}:refund:r1`,
      referenceId: paymentA,
      createdAt: new Date(),
    });

    await expect(
      service.disburseSettlement({
        paymentId: paymentA,
        workerUserId: workerId,
        grossAmount: '200000',
        workerEarning: '180000',
        platformFee: '20000',
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(0n);

    // Disbursing exact remaining 150_000 succeeds
    const ok = await service.disburseSettlement({
      paymentId: paymentA,
      workerUserId: workerId,
      grossAmount: '150000',
      workerEarning: '135000',
      platformFee: '15000',
    });
    expect(ok.status).toBe('completed');
    expect(prisma.wallets.get(workerWalletId)!.balance).toBe(135_000n);
    expect(prisma.wallets.get(escrowWalletId)!.balance).toBe(300_000n);
  });

  it('PaymentDebitController exposes POST /internal/wallets/settlements/disburse with secret check', async () => {
    const disburseSettlement = vi.fn().mockResolvedValue({
      operationId: 'settlement:p1',
      transferId: 't1',
      status: 'completed',
      amount: '100000',
      idempotentReplay: false,
    });
    const config = {
      internalServiceSecret: 'super-secret-value',
      gatewayInternalSecret: 'gw-secret',
      trustProxyIps: [],
    };
    const controller = new PaymentDebitController(
      { disburseSettlement } as never,
      config as never,
    );

    await expect(
      controller.disburseSettlement(
        'wrong-secret',
        {
          paymentId: 'p1',
          workerUserId: 'w1',
          grossAmount: '100000',
          workerEarning: '90000',
          platformFee: '10000',
        },
        { headers: {} } as never,
        '127.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 403 });

    const response = await controller.disburseSettlement(
      'super-secret-value',
      {
        paymentId: 'p1',
        workerUserId: 'w1',
        grossAmount: '100000',
        workerEarning: '90000',
        platformFee: '10000',
      },
      { headers: {} } as never,
      '127.0.0.1',
    );
    expect(disburseSettlement).toHaveBeenCalledTimes(1);
    expect(response.data).toMatchObject({
      operationId: 'settlement:p1',
      status: 'completed',
    });
  });
});
