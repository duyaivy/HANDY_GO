import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { PaymentPrismaService } from '../common/database/payment-prisma.service.js';
import { OrderEligibilityClient, type InspectionResolution } from '../common/clients/order-eligibility.client.js';
import { PermanentInboundError, RetryableInboundError, requireUuid } from '../common/inbound/inbound-event.js';
import { type PaymentTx, paymentCancelledEvent, paymentInspectionResolvedEvent } from '../common/outbox/payment-events.js';
import { PaymentOutboxService } from '../common/outbox/payment-outbox.service.js';
import { backgroundJobEnabled, startLoop } from '../common/runtime/background-job.js';

type Disposition = InspectionResolution['disposition'];
const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';

export function allocateInspectionRefund(paid: bigint, snapshot: bigint, disposition: Disposition, refunded: bigint) {
  if (paid < 0n || snapshot < 0n || snapshot > paid || refunded < 0n) throw new RangeError('Invalid inspection funds');
  const entitlement = disposition === 'valid_inspection_fee' ? snapshot : 0n;
  const target = paid - entitlement;
  if (refunded > target) throw new RangeError('Previously refunded amount exceeds disposition');
  return { target, remaining: target - refunded, entitlement };
}

/** Inbox records a durable intent; verification HTTP and Wallet execution are never called under the inbox transaction. */
@Injectable()
export class InspectionResolutionService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private readonly logger = new Logger(InspectionResolutionService.name);
  constructor(private readonly db: PaymentPrismaService, private readonly order: OrderEligibilityClient,
    private readonly outbox: PaymentOutboxService) {}

  onModuleInit() {
    if (!backgroundJobEnabled('PAYMENT_INSPECTION_RESOLUTION_ENABLED')) return;
    this.timer = startLoop(() => this.processDue(), 5000, () => this.logger.warn('Inspection refund intent scan failed'));
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  async record(data: Record<string, unknown>, tx: PaymentTx, appealUpdate = false): Promise<void> {
    const orderId = requireUuid(data, 'orderId');
    const decisionId = requireUuid(data, 'decisionId');
    const customer = requireUuid(data, 'customerUserId', 'customerId');
    const worker = requireUuid(data, 'workerUserId', 'workerId');
    const disposition = data.inspectionDisposition;
    const raw = data.inspectionFeeSnapshot;
    if ((disposition !== 'valid_inspection_fee' && disposition !== 'no_inspection_fee') ||
      typeof raw !== 'string' || !/^(0|[1-9]\d{0,9})$/.test(raw)) {
      throw new PermanentInboundError('Inspection cancellation fields are invalid');
    }
    const fee = BigInt(raw);
    await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE order_id = ${orderId}::uuid FOR UPDATE`;
    const payment = await tx.payment.findUnique({ where: { orderId } });
    if (!payment) throw new RetryableInboundError('Waiting for inspection payment snapshot');
    if (!payment.inspectionPolicyVersion || payment.inspectionFeeSnapshot !== fee ||
      payment.customerUserId !== customer || payment.workerUserId !== worker) {
      throw new PermanentInboundError('Inspection intent contradicts payment snapshot');
    }
    const previous = await tx.paymentInspectionResolution.findUnique({ where: { paymentId: payment.id } });
    if (previous) {
      if (previous.decisionId !== decisionId || previous.feeSnapshot !== fee) throw new PermanentInboundError('Inspection resolution ID changed');
      if (appealUpdate && !previous.appealResolvedAt && previous.state !== 'settled' && previous.state !== 'no_payment' && previous.state !== 'needs_review') {
        await tx.paymentInspectionResolution.update({ where: { paymentId: payment.id }, data: { state: 'pending_verification', nextRetryAt: new Date() } });
      }
      return;
    }
    await tx.paymentInspectionResolution.create({ data: { paymentId: payment.id, decisionId, disposition, feeSnapshot: fee } });
    // Prevent generic settlement scans until T08 provides a verified inspection-purpose claim.
    await tx.paymentSettlement.updateMany({ where: { paymentId: payment.id, status: 'pending' }, data: { releaseAt: null, disputeFrozenAt: new Date() } });
  }

  async processDue(now = new Date(), limit = 30): Promise<number> {
    const rows = await this.db.client.paymentInspectionResolution.findMany({
      where: { state: { in: ['pending_verification', 'waiting_refund', 'refund_verified'] }, nextRetryAt: { lte: now } },
      orderBy: [{ nextRetryAt: 'asc' }, { paymentId: 'asc' }], take: limit,
      include: { payment: { select: { orderId: true } } },
    });
    for (const row of rows) {
      try {
        const source = await this.order.getInspectionResolution(row.payment.orderId);
        await this.reserveVerified(row.paymentId, source, now);
      } catch {
        await this.db.client.paymentInspectionResolution.updateMany({
          where: { paymentId: row.paymentId, state: { in: ['pending_verification','waiting_refund','refund_verified'] } },
          data: { nextRetryAt: new Date(now.getTime() + 30_000), failureReason: 'Awaiting verified Order/payment state' },
        });
      }
    }
    return rows.length;
  }

  async reserveVerified(paymentId: string, source: InspectionResolution, now = new Date()) {
    return this.db.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM payment_service.payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      const intent = await tx.paymentInspectionResolution.findUniqueOrThrow({ where: { paymentId } });
      if (['settled','no_payment','needs_review','settlement_ready'].includes(intent.state)) return;
      const set = (data: Parameters<typeof tx.paymentInspectionResolution.update>[0]['data']) =>
        tx.paymentInspectionResolution.update({ where: { paymentId }, data: { ...data, nextRetryAt: new Date(now.getTime() + 30_000) } });
      const review = (reason: string) => set({ state: 'needs_review', failureReason: reason });
      if (source.decisionId !== intent.decisionId || source.orderId !== payment.orderId ||
          source.customerUserId !== payment.customerUserId || source.workerUserId !== payment.workerUserId ||
          source.inspectionFeeSnapshot !== intent.feeSnapshot || payment.inspectionFeeSnapshot !== intent.feeSnapshot ||
          !payment.inspectionPolicyVersion || payment.paymentFlow !== 'upfront_escrow') {
        return review('Order resolution contradicts Payment snapshot');
      }
      // A confirmed final no-fee appeal can never be reversed by a stale valid-fee response.
      if (intent.appealResolvedAt && intent.disposition !== source.disposition) return;
      if (intent.disposition !== source.disposition && !source.appealResolvedAt) return review('Unverified disposition change');
      const metadata = { disposition: source.disposition, appealDeadlineAt: source.appealDeadlineAt, appealResolvedAt: source.appealResolvedAt };
      const active = await tx.paymentAttempt.count({ where: { paymentId, status: { in: ['pending','processing'] } } });
      if (active || payment.status === 'processing') return set({ state: 'pending_verification', failureReason: 'Payment attempt unresolved' });
      if (['pending','failed','cancelled'].includes(payment.status)) {
        if (source.disposition !== 'no_inspection_fee') return review('Inspection fee requires funded escrow');
        if (payment.status !== 'cancelled') {
          await tx.payment.update({ where: { id: paymentId }, data: { status: 'cancelled' } });
          await this.outbox.enqueue(tx, paymentCancelledEvent(payment));
        }
        await this.outbox.enqueue(tx, paymentInspectionResolvedEvent(payment, { ...metadata, decisionId: intent.decisionId,
          feeSnapshot: intent.feeSnapshot, paidAmount: 0n, priorRefundAmount: 0n, refundTarget: 0n }, now));
        return set({ ...metadata, state: 'no_payment', paidAmount: 0n, priorRefundAmount: 0n, refundTarget: 0n, failureReason: null });
      }
      if (!['succeeded','partially_refunded','refunded'].includes(payment.status) || payment.method !== 'point' || !payment.paidAt) {
        return review('No verified Point escrow funding');
      }
      const extra = await tx.paymentExtraCharge.aggregate({ where: { paymentId, status: 'succeeded' }, _sum: { amount: true } });
      if (payment.baseAmount == null || payment.amount !== payment.baseAmount + (extra._sum.amount ?? 0n) ||
          (intent.paidAmount != null && intent.paidAmount !== payment.amount)) return review('Payment amount contradicts funded charges');
      const settlement = await tx.paymentSettlement.findUnique({ where: { paymentId } });
      if (!settlement || (!['pending','cancelled'].includes(settlement.status)) ||
          settlement.orderClaimId || settlement.pendingReleaseClaimId) return review('Settlement has unresolved or irreversible claims');
      if (settlement.status === 'pending') await tx.paymentSettlement.updateMany({ where: { paymentId, status: 'pending' }, data: { releaseAt: null, disputeFrozenAt: settlement.disputeFrozenAt ?? now } });
      const refunds = await tx.refund.findMany({ where: { paymentId, isExtraCostCompensation: false } });
      const completed = refunds.filter(r => r.status === 'completed');
      if (completed.some(r => !r.walletTransferId)) return review('Previously completed refund has no verified Wallet transfer');
      const refunded = completed.reduce((total,r) => total + r.amountVnd, 0n);
      const own = refunds.filter(r => r.id === intent.refundId || r.id === intent.appealRefundId);
      if (own.some(r => ['failed','cancelled'].includes(r.status))) return review('Inspection refund requires reconciliation');
      if (refunds.some(r => ['pending','processing','needs_review'].includes(r.status))) {
        return set({ ...metadata, state: 'waiting_refund', failureReason: null });
      }
      let allocation: ReturnType<typeof allocateInspectionRefund>;
      try { allocation = allocateInspectionRefund(payment.amount, intent.feeSnapshot, source.disposition, refunded); }
      catch { return review('Refund amount conflicts with inspection entitlement'); }
      const prior = intent.priorRefundAmount ?? refunded;
      const amounts = { paidAmount: payment.amount, priorRefundAmount: prior, refundTarget: allocation.target };
      if (allocation.remaining === 0n) {
        const eligibleAt = source.appealResolvedAt ?? source.appealDeadlineAt;
        const eligible = source.orderStatus === 'cancelled' &&
          (source.disposition === 'no_inspection_fee' || (eligibleAt != null && eligibleAt <= now));
        if (!eligible) return set({ ...metadata, ...amounts, state: 'refund_verified', failureReason: null });
        if (allocation.entitlement === 0n) {
          await this.outbox.enqueue(tx, paymentInspectionResolvedEvent(payment, { ...metadata, ...amounts,
            decisionId: intent.decisionId, feeSnapshot: intent.feeSnapshot }, now));
          return set({ ...metadata, ...amounts, state: 'settled', failureReason: null });
        }
        if (settlement.status !== 'pending' || !eligibleAt) return review('Inspection payout requires a pending escrow settlement');
        await tx.paymentSettlement.updateMany({ where: { paymentId, status: 'pending' }, data: {
          grossAmount: allocation.entitlement, workerEarning: allocation.entitlement, platformFee: 0n,
          releaseAt: eligibleAt, disputeFrozenAt: null, nextRetryAt: now,
        } });
        return set({ ...metadata, ...amounts, state: 'settlement_ready', failureReason: null });
      }
      const isAppeal = Boolean(intent.refundId);
      if (isAppeal && (intent.appealRefundId || source.disposition !== 'no_inspection_fee' || !source.appealResolvedAt)) {
        return review('Unexpected further inspection refund obligation');
      }
      const refund = await tx.refund.create({ data: {
        paymentId, requestedByUserId: null, amountVnd: allocation.remaining,
        reason: isAppeal ? 'Inspection appeal fee refund' : 'Inspection cancellation refund',
        idempotencyKey: `inspection:${intent.decisionId}:${isAppeal ? 'appeal' : 'refund'}`,
        approvedByUserId: SYSTEM_ACTOR, approvedAt: now,
        decisionNote: 'Verified inspection cancellation; refund funded escrow only', status: 'needs_review',
        failureReason: 'Awaiting Wallet refund confirmation',
      } });
      return set({ ...metadata, ...amounts, ...(isAppeal ? { appealRefundId: refund.id } : { refundId: refund.id }), state: 'waiting_refund', failureReason: null });
    });
  }
}
