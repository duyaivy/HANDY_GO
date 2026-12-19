import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ERROR_CODES } from '@app/common';
import type { Prisma } from '@prisma/payment-client';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import {
  PaymentPaginationDto,
  PaymentQueryDto,
} from './dto/payment-query.dto.js';

export type EscrowStatus =
  | 'not_held'
  | 'held'
  | 'frozen_dispute'
  | 'released'
  | 'refunded';

const paymentSelect = {
  id: true,
  orderId: true,
  customerUserId: true,
  workerUserId: true,
  baseAmount: true,
  amount: true,
  currency: true,
  method: true,
  status: true,
  platformFee: true,
  workerEarning: true,
  orderCompletedAt: true,
  paidAt: true,
  createdAt: true,
  updatedAt: true,
  settlement: {
    select: {
      status: true,
      grossAmount: true,
      platformFee: true,
      workerEarning: true,
      releaseAt: true,
      settledAt: true,
      disputeFrozenAt: true,
    },
  },
  extraCharges: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      extraCostId: true,
      amount: true,
      status: true,
      paidAt: true,
      failureReason: true,
      createdAt: true,
    },
  },
  refunds: {
    where: { status: 'completed', isExtraCostCompensation: false },
    select: { amountVnd: true },
  },
} satisfies Prisma.PaymentSelect;

type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof paymentSelect }>;

function deriveEscrowStatus(payment: PaymentRecord): EscrowStatus {
  const settlement = payment.settlement ?? null;
  if (payment.method === 'cash' || settlement?.status === 'receivable') {
    return 'not_held';
  }
  if (payment.status === 'refunded' || settlement?.status === 'cancelled') {
    return 'refunded';
  }
  if (settlement?.status === 'settled') {
    return 'released';
  }
  if (
    settlement &&
    ['pending', 'processing', 'failed'].includes(settlement.status)
  ) {
    return settlement.disputeFrozenAt ? 'frozen_dispute' : 'held';
  }
  return 'not_held';
}

@Injectable()
export class PaymentQueryService {
  constructor(private readonly database: PaymentPrismaService) {}

  private visibleTo(userId: string): Prisma.PaymentWhereInput {
    return { OR: [{ customerUserId: userId }, { workerUserId: userId }] };
  }

  private serialize(payment: PaymentRecord) {
    const { refunds, settlement, extraCharges, ...fields } = payment;
    const chargeList = extraCharges ?? [];
    const extraCostsTotal =
      extraCharges !== undefined
        ? chargeList
            .filter((charge) => charge.status === 'succeeded')
            .reduce((sum, charge) => sum + charge.amount, 0n)
        : payment.baseAmount !== null &&
            payment.baseAmount !== undefined &&
            payment.amount > payment.baseAmount
          ? payment.amount - payment.baseAmount
          : 0n;

    return {
      ...fields,
      baseAmount: (payment.baseAmount ?? payment.amount).toString(),
      extraCostsTotal: extraCostsTotal.toString(),
      amount: payment.amount.toString(),
      platformFee: payment.platformFee.toString(),
      workerEarning: payment.workerEarning.toString(),
      refundedAmount: refunds.reduce((sum, refund) => sum + refund.amountVnd, 0n).toString(),
      settlement: settlement
        ? {
            status: settlement.status,
            grossAmount: settlement.grossAmount.toString(),
            platformFee: settlement.platformFee.toString(),
            workerEarning: settlement.workerEarning.toString(),
            releaseAt: settlement.releaseAt ?? null,
            settledAt: settlement.settledAt ?? null,
            disputeFrozenAt: settlement.disputeFrozenAt ?? null,
          }
        : null,
      escrowStatus: deriveEscrowStatus(payment),
      extraCharges: chargeList.map((charge) => ({
        id: charge.id,
        extraCostId: charge.extraCostId,
        amount: charge.amount.toString(),
        status: charge.status,
        paidAt: charge.paidAt ?? null,
        failureReason: charge.failureReason ?? null,
        createdAt: charge.createdAt,
      })),
    };
  }

  async findById(id: string, userId: string, admin = false) {
    const payment = await this.database.client.payment.findFirst({
      where: { id, ...(admin ? {} : this.visibleTo(userId)) },
      select: paymentSelect,
    });
    if (!payment)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'Payment not found',
      );
    return this.serialize(payment);
  }

  async findByOrder(orderId: string, userId: string) {
    const payment = await this.database.client.payment.findFirst({
      where: { orderId, ...this.visibleTo(userId) },
      select: paymentSelect,
    });
    if (!payment)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'Payment not found',
      );
    return this.serialize(payment);
  }

  /** Internal, read-only preflight. The consumer repeats this check under a Payment lock. */
  async refundableByOrder(orderId: string) {
    const payment = await this.database.client.payment.findUnique({
      where: { orderId },
      select: { id: true, status: true, amount: true },
    });
    if (!payment) return { paymentId: null, status: 'missing', refundableAmountVnd: '0' };
    const reserved = await this.database.client.refund.aggregate({
      where: {
        paymentId: payment.id,
        status: { in: ['pending', 'processing', 'needs_review', 'completed'] },
        isExtraCostCompensation: false,
      },
      _sum: { amountVnd: true },
    });
    const remaining = payment.amount - (reserved._sum.amountVnd ?? 0n);
    return {
      paymentId: payment.id,
      status: payment.status,
      refundableAmountVnd: remaining > 0n ? remaining.toString() : '0',
    };
  }

  async getWorkerEscrowSummary(userId: string) {
    const where: Prisma.PaymentSettlementWhereInput = {
      status: { in: ['pending', 'processing', 'failed'] },
      payment: {
        workerUserId: userId,
        method: 'point',
        status: { in: ['succeeded', 'partially_refunded'] },
      },
    };
    const [totalAgg, frozenAgg] = await this.database.client.$transaction([
      this.database.client.paymentSettlement.aggregate({
        where,
        _sum: { workerEarning: true },
        _count: { _all: true },
      }),
      this.database.client.paymentSettlement.aggregate({
        where: { ...where, disputeFrozenAt: { not: null } },
        _sum: { workerEarning: true },
        _count: { _all: true },
      }),
    ]);
    const pendingSettlement = totalAgg._sum.workerEarning ?? 0n;
    const frozenDisputeAmount = frozenAgg._sum.workerEarning ?? 0n;
    const heldAmount =
      pendingSettlement > frozenDisputeAmount
        ? pendingSettlement - frozenDisputeAmount
        : 0n;
    return {
      pendingSettlement: pendingSettlement.toString(),
      heldAmount: heldAmount.toString(),
      frozenDisputeAmount: frozenDisputeAmount.toString(),
      pendingCount: totalAgg._count._all,
      frozenDisputeCount: frozenAgg._count._all,
    };
  }

  async list(userId: string, query: PaymentQueryDto, admin = false) {
    const statusWhere: Prisma.PaymentWhereInput['status'] = query.status
      ? Array.isArray(query.status)
        ? query.status.length > 0
          ? { in: query.status }
          : undefined
        : { in: [query.status] }
      : undefined;

    const where: Prisma.PaymentWhereInput = {
      ...(admin ? {} : this.visibleTo(userId)),
      ...(statusWhere ? { status: statusWhere } : {}),
      ...(query.method ? { method: query.method } : {}),
    };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.payment.findMany({
        where,
        select: paymentSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.database.client.payment.count({ where }),
    ]);
    return {
      items: items.map((item) => this.serialize(item)),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async listAttempts(id: string, userId: string, query: PaymentPaginationDto) {
    const payment = await this.database.client.payment.findFirst({
      where: { id, ...this.visibleTo(userId) },
      select: { id: true },
    });
    if (!payment)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ERROR_CODES.NOT_FOUND,
        'Payment not found',
      );
    const where: Prisma.PaymentAttemptWhereInput = { paymentId: payment.id };
    const [items, total] = await this.database.client.$transaction([
      this.database.client.paymentAttempt.findMany({
        where,
        select: {
          id: true,
          attemptNo: true,
          method: true,
          status: true,
          attemptedAt: true,
          completedAt: true,
        },
        orderBy: { attemptNo: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.database.client.paymentAttempt.count({ where }),
    ]);
    return {
      items,
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    };
  }
}
