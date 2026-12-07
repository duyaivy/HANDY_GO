import { Injectable, HttpStatus } from '@nestjs/common';
import { AppException, ERROR_CODES } from '@app/common';
import { WalletLedgerService } from '../wallet-ledger/wallet-ledger.service.js';
import { CancelSettlementOperationDto } from './dto/cancel-settlement-operation.dto.js';
import { DebitPaymentDto } from './dto/debit-payment.dto.js';
import { DisburseSettlementDto } from './dto/disburse-settlement.dto.js';

export const SETTLEMENT_CANCELLED_FAILURE_CODE = 'CANCELLED_FOR_RECOVERY';

export interface CancelSettlementOperationResult {
  outcome: 'cancelled' | 'already_completed';
  operationId: string;
  transferId: string;
  kind: string;
  status: string;
  amount: string;
  failureCode?: string;
  idempotentReplay: boolean;
}

function resolveSettlementOperationId(
  paymentId: string,
  attemptNo?: number,
): string {
  if (attemptNo !== undefined) {
    return `settlement:${paymentId}:${attemptNo}`;
  }
  return `settlement:${paymentId}`;
}

function isValidSettlementOperationId(
  paymentId: string,
  operationId: string,
): boolean {
  if (operationId === `settlement:${paymentId}`) return true;
  const prefix = `settlement:${paymentId}:`;
  if (!operationId.startsWith(prefix)) return false;
  return /^[1-9]\d*$/.test(operationId.slice(prefix.length));
}

function extractFailureCode(metadata: unknown): string {
  if (
    metadata &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata) &&
    typeof (metadata as Record<string, unknown>).failureCode === 'string' &&
    ((metadata as Record<string, unknown>).failureCode as string).trim()
  ) {
    return ((metadata as Record<string, unknown>).failureCode as string).trim();
  }
  return SETTLEMENT_CANCELLED_FAILURE_CODE;
}

function toCompletedSettlementCancelResult(transfer: {
  id: string;
  operationId: string;
  kind: string;
  status: string;
  totalAmount: bigint;
}): CancelSettlementOperationResult {
  return {
    outcome: 'already_completed',
    operationId: transfer.operationId,
    transferId: transfer.id,
    kind: transfer.kind,
    status: transfer.status,
    amount: transfer.totalAmount.toString(),
    idempotentReplay: true,
  };
}

@Injectable()
export class PaymentDebitService {
  constructor(private readonly ledger: WalletLedgerService) {}

  private isRetryableSerializationError(error: unknown): boolean {
    const detail = error as {
      code?: string;
      meta?: {
        code?: string;
        driverAdapterError?: { cause?: { originalCode?: string } };
      };
    } | null;
    const sqlState =
      detail?.meta?.code ??
      detail?.meta?.driverAdapterError?.cause?.originalCode;
    return (
      detail?.code === 'P2034' ||
      detail?.code === 'P2002' ||
      (detail?.code === 'P2010' &&
        (sqlState === '40001' || sqlState === '40P01'))
    );
  }

  private async runSerializableWithRetry<T>(
    work: (
      tx: Parameters<Parameters<WalletLedgerService['prisma']['$transaction']>[0]>[0],
    ) => Promise<T>,
  ): Promise<T> {
    for (let retry = 0; ; retry++) {
      try {
        return await this.ledger.prisma.$transaction(work, {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        if (retry >= 4 || !this.isRetryableSerializationError(error)) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** retry));
      }
    }
  }

  private buildSettlementPostings(
    paymentId: string,
    escrowWalletId: string,
    workerWalletId: string,
    platformWalletId: string | null,
    gross: bigint,
    earning: bigint,
    fee: bigint,
  ) {
    const postings: Array<{
      walletId: string;
      direction: 'debit' | 'credit';
      amount: bigint;
      type: string;
      referenceId: string;
    }> = [
      {
        walletId: escrowWalletId,
        direction: 'debit',
        amount: gross,
        type: 'escrow_release',
        referenceId: paymentId,
      },
    ];
    if (earning > 0n) {
      postings.push({
        walletId: workerWalletId,
        direction: 'credit',
        amount: earning,
        type: 'worker_earning',
        referenceId: paymentId,
      });
    }
    if (fee > 0n && platformWalletId) {
      postings.push({
        walletId: platformWalletId,
        direction: 'credit',
        amount: fee,
        type: 'platform_fee',
        referenceId: paymentId,
      });
    }
    return postings;
  }

  private computeFingerprint(
    operationId: string,
    kind: string,
    postings: Array<{
      walletId: string;
      direction: 'debit' | 'credit';
      amount: bigint;
      type: string;
      referenceId?: string;
    }>,
  ): string {
    return JSON.stringify({
      operationId,
      kind,
      postings: postings
        .map((p) => ({
          walletId: p.walletId,
          direction: p.direction,
          amount: p.amount.toString(),
          type: p.type,
          referenceId: p.referenceId ?? null,
        }))
        .sort((a, b) =>
          `${a.walletId}:${a.direction}`.localeCompare(
            `${b.walletId}:${b.direction}`,
          ),
        ),
    });
  }

  async debit(customerUserId: string, dto: DebitPaymentDto) {
    if (
      !customerUserId ||
      !dto.workerUserId ||
      customerUserId === dto.workerUserId
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Customer and worker must be distinct users',
      );
    }
    const gross = BigInt(dto.grossAmount);
    if (gross <= 0n) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Gross amount must be positive',
      );
    }
    if (dto.workerEarning !== undefined || dto.platformFee !== undefined) {
      if (dto.workerEarning === undefined || dto.platformFee === undefined) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ERROR_CODES.VALIDATION_ERROR,
          'Gross amount must equal worker earning plus platform fee',
        );
      }
      const earning = BigInt(dto.workerEarning);
      const fee = BigInt(dto.platformFee);
      if (earning < 0n || fee < 0n || earning + fee !== gross) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ERROR_CODES.VALIDATION_ERROR,
          'Gross amount must equal worker earning plus platform fee',
        );
      }
    }

    const operationId = `${dto.paymentId}:${dto.attemptId}`;
    const [customer, escrow] = await Promise.all([
      this.ledger.prisma.wallet.findUnique({
        where: { userId: customerUserId },
      }),
      this.ledger.prisma.wallet.findUnique({
        where: { systemKey: 'ORDER_ESCROW' },
      }),
    ]);
    if (!customer || !escrow) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'One or more wallets are missing',
      );
    }

    const result = await this.ledger.createBalancedTransfer({
      operationId,
      idempotencyKey: operationId,
      kind: 'payment',
      persistInsufficientFunds: true,
      postings: [
        {
          walletId: customer.id,
          direction: 'debit',
          amount: gross,
          type: dto.isExtraCost ? 'extra_cost_debit' : 'payment_debit',
          referenceId: dto.paymentId,
        },
        {
          walletId: escrow.id,
          direction: 'credit',
          amount: gross,
          type: 'escrow_hold',
          referenceId: dto.paymentId,
        },
      ],
    });

    return {
      operationId,
      status: result.status,
      failureCode: result.failureCode,
      idempotentReplay: result.idempotentReplay,
    };
  }

  async disburseSettlement(dto: DisburseSettlementDto) {
    if (!dto.paymentId?.trim() || !dto.workerUserId?.trim()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'paymentId and workerUserId are required',
      );
    }
    if (
      dto.attemptNo !== undefined &&
      (!Number.isSafeInteger(dto.attemptNo) || dto.attemptNo < 1)
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'attemptNo must be a positive integer',
      );
    }
    const gross = BigInt(dto.grossAmount);
    const earning = BigInt(dto.workerEarning);
    const fee = BigInt(dto.platformFee);
    if (gross <= 0n || earning < 0n || fee < 0n || earning + fee !== gross) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Gross amount must equal worker earning plus platform fee',
      );
    }

    const operationId = resolveSettlementOperationId(
      dto.paymentId,
      dto.attemptNo,
    );
    const idempotencyKey = operationId;

    return this.runSerializableWithRetry(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${dto.paymentId}))::text`;

      const existing =
        (await tx.walletTransfer.findUnique({ where: { operationId } })) ??
        (await tx.walletTransfer.findUnique({ where: { idempotencyKey } }));

      if (existing) {
        if (existing.status === 'failed') {
          throw new AppException(
            HttpStatus.CONFLICT,
            ERROR_CODES.CONFLICT,
            'Settlement operation was cancelled',
          );
        }
        if (
          existing.operationId !== operationId ||
          existing.idempotencyKey !== idempotencyKey ||
          existing.kind !== 'settlement' ||
          existing.status !== 'completed' ||
          existing.totalAmount !== gross
        ) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ERROR_CODES.CONFLICT,
            'Settlement operation conflicts with an existing transfer',
          );
        }

        const existingFingerprint =
          existing.metadata &&
          typeof existing.metadata === 'object' &&
          !Array.isArray(existing.metadata) &&
          'fingerprint' in existing.metadata &&
          typeof existing.metadata.fingerprint === 'string'
            ? existing.metadata.fingerprint
            : undefined;

        if (existingFingerprint && tx.wallet?.findUnique) {
          const [escrow, worker, platform] = await Promise.all([
            tx.wallet.findUnique({ where: { systemKey: 'ORDER_ESCROW' } }),
            tx.wallet.findUnique({ where: { userId: dto.workerUserId } }),
            fee > 0n
              ? tx.wallet.findUnique({ where: { systemKey: 'PLATFORM_FEES' } })
              : Promise.resolve(null),
          ]);
          if (!escrow || !worker || (fee > 0n && !platform)) {
            throw new AppException(
              HttpStatus.CONFLICT,
              ERROR_CODES.CONFLICT,
              'Settlement replay payload does not match original disbursement',
            );
          }
          const expectedPostings = this.buildSettlementPostings(
            dto.paymentId,
            escrow.id,
            worker.id,
            platform?.id ?? null,
            gross,
            earning,
            fee,
          );
          if (
            existingFingerprint !==
            this.computeFingerprint(operationId, 'settlement', expectedPostings)
          ) {
            throw new AppException(
              HttpStatus.CONFLICT,
              ERROR_CODES.CONFLICT,
              'Settlement replay payload does not match original disbursement',
            );
          }
        }

        return {
          operationId,
          transferId: existing.id,
          status: existing.status,
          amount: existing.totalAmount.toString(),
          idempotentReplay: true,
        };
      }

      const [escrow, worker, platform] = await Promise.all([
        tx.wallet.findUnique({ where: { systemKey: 'ORDER_ESCROW' } }),
        tx.wallet.findUnique({ where: { userId: dto.workerUserId } }),
        fee > 0n
          ? tx.wallet.findUnique({ where: { systemKey: 'PLATFORM_FEES' } })
          : Promise.resolve(null),
      ]);
      if (!escrow || !worker || (fee > 0n && !platform)) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ERROR_CODES.NOT_FOUND,
          'One or more settlement wallets are missing',
        );
      }

      const escrowEntries = await tx.walletTransaction.findMany({
        where: {
          walletId: escrow.id,
          referenceId: dto.paymentId,
          status: 'completed',
        },
      });
      const held = escrowEntries
        .filter((e) => e.direction === 'credit' && e.type === 'escrow_hold')
        .reduce((sum, e) => sum + e.amount, 0n);
      const refundedFromEscrow = escrowEntries
        .filter((e) => e.direction === 'debit' && e.type === 'refund_recovery')
        .reduce((sum, e) => sum + e.amount, 0n);
      const released = escrowEntries
        .filter((e) => e.direction === 'debit' && e.type === 'escrow_release')
        .reduce((sum, e) => sum + e.amount, 0n);

      if (released > 0n) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          'Settlement has already been disbursed for this payment',
        );
      }

      if (gross > held - refundedFromEscrow - released) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          'Settlement amount exceeds remaining escrowed funds',
        );
      }

      const postings = this.buildSettlementPostings(
        dto.paymentId,
        escrow.id,
        worker.id,
        platform?.id ?? null,
        gross,
        earning,
        fee,
      );

      try {
        const transfer = await this.ledger.createBalancedTransferInTx(tx, {
          operationId,
          idempotencyKey,
          kind: 'settlement',
          postings,
        });
        return {
          operationId,
          transferId: transfer.id,
          status: transfer.status,
          amount: transfer.totalAmount.toString(),
          idempotentReplay: transfer.idempotentReplay,
        };
      } catch (error) {
        if (
          error instanceof AppException ||
          this.isRetryableSerializationError(error)
        ) {
          throw error;
        }
        if (
          error instanceof Error &&
          (error.message === 'Insufficient available balance' ||
            error.message === 'Wallet is missing or inactive' ||
            error.message === 'Idempotency key is already used by another operation')
        ) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ERROR_CODES.CONFLICT,
            error.message,
          );
        }
        throw error;
      }
    });
  }

  /**
   * Linearizable cancellation fence for a settlement operationId (HG-99 PR #116 P1 #07).
   * Serializes with `disburseSettlement` and `refundTx` via `pg_advisory_xact_lock(hashtext(paymentId))`
   * so an in-flight timed-out disbursement can never commit late after recovery/dispute.
   */
  async cancelSettlementOperation(
    dto: CancelSettlementOperationDto,
  ): Promise<CancelSettlementOperationResult> {
    if (!dto.paymentId?.trim() || !dto.operationId?.trim()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'paymentId and operationId are required',
      );
    }
    if (!isValidSettlementOperationId(dto.paymentId, dto.operationId)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        'Settlement operation identity mismatch',
      );
    }
    const gross = BigInt(dto.grossAmount);
    if (gross <= 0n) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Gross amount must be positive',
      );
    }
    const reason = dto.reason?.trim().slice(0, 500);
    if (!reason) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_ERROR,
        'Cancellation reason is required',
      );
    }
    const failureCode = dto.failureCode ?? SETTLEMENT_CANCELLED_FAILURE_CODE;

    return this.runSerializableWithRetry(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${dto.paymentId}))::text`;

      const existing =
        (await tx.walletTransfer.findUnique({
          where: { operationId: dto.operationId },
        })) ??
        (await tx.walletTransfer.findUnique({
          where: { idempotencyKey: dto.operationId },
        }));

      if (existing) {
        if (
          existing.operationId !== dto.operationId ||
          existing.idempotencyKey !== dto.operationId ||
          existing.kind !== 'settlement'
        ) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ERROR_CODES.CONFLICT,
            'Settlement operation identity mismatch',
          );
        }
        if (existing.status === 'completed') {
          return toCompletedSettlementCancelResult(existing);
        }
        if (existing.status === 'failed') {
          return {
            outcome: 'cancelled',
            operationId: existing.operationId,
            transferId: existing.id,
            kind: existing.kind,
            status: existing.status,
            amount: existing.totalAmount.toString(),
            failureCode: extractFailureCode(existing.metadata),
            idempotentReplay: true,
          };
        }
        throw new AppException(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          `Settlement operation cannot be cancelled from status ${existing.status}`,
        );
      }

      const escrow = tx.wallet?.findUnique
        ? await tx.wallet.findUnique({ where: { systemKey: 'ORDER_ESCROW' } })
        : null;
      if (escrow) {
        const escrowEntries = await tx.walletTransaction.findMany({
          where: {
            walletId: escrow.id,
            referenceId: dto.paymentId,
            status: 'completed',
          },
        });
        const priorRelease = escrowEntries.find(
          (e) =>
            e.direction === 'debit' &&
            e.type === 'escrow_release' &&
            typeof e.transferId === 'string',
        );
        if (priorRelease?.transferId) {
          const priorTransfer = await tx.walletTransfer.findUnique({
            where: { id: priorRelease.transferId },
          });
          if (
            priorTransfer &&
            priorTransfer.kind === 'settlement' &&
            priorTransfer.status === 'completed'
          ) {
            return toCompletedSettlementCancelResult(priorTransfer);
          }
        }
      }

      if (typeof tx.walletTransfer.findMany === 'function') {
        const priorCompleted = await tx.walletTransfer.findMany({
          where: {
            kind: 'settlement',
            status: 'completed',
            operationId: { startsWith: `settlement:${dto.paymentId}` },
          },
        });
        const matchingCompleted = priorCompleted.find((t) =>
          isValidSettlementOperationId(dto.paymentId, t.operationId),
        );
        if (matchingCompleted) {
          return toCompletedSettlementCancelResult(matchingCompleted);
        }
      }

      const tombstone = await tx.walletTransfer.create({
        data: {
          operationId: dto.operationId,
          idempotencyKey: dto.operationId,
          kind: 'settlement',
          totalAmount: gross,
          status: 'failed',
          metadata: {
            fenced: true,
            paymentId: dto.paymentId,
            failureCode,
            reason,
            cancelledAt: new Date().toISOString(),
          },
        },
      });

      return {
        outcome: 'cancelled',
        operationId: tombstone.operationId,
        transferId: tombstone.id,
        kind: tombstone.kind,
        status: tombstone.status,
        amount: tombstone.totalAmount.toString(),
        failureCode,
        idempotentReplay: false,
      };
    });
  }

  async getStatus(operationId: string) {
    const operation = await this.ledger.getOperation(operationId);
    if (!operation)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'Payment operation not found',
      );
    return operation;
  }
}
