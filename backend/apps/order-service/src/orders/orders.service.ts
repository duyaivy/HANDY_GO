import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { CloudinaryService } from '@app/cloudinary';
import { Prisma, type Order, type OrderStatus } from '@prisma/order-client';
import {
  EVENT_PATTERNS,
  normalizeMultiSelectValues,
  toPrismaMultiFilter,
  type OrderCreatedPayload,
  type OrderStatusChangedPayload,
} from '@app/common';
import { assertProposalAmount, assertProposalMinimum } from '../common/utils/assert-proposal-minimum.js';
import { inspectionCanStart } from '../common/utils/inspection-decision.js';
import { hasInspectionAcknowledgement } from '../common/utils/inspection-acknowledgement.js';
import { ProposalSourceVerifierService } from '../booking-proposals/services/proposal-source-verifier.service.js';
import { CatalogPricingClient } from '../service-requests/services/catalog-pricing.client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrderOutboxRepository } from '../common/outbox/order-outbox.repository.js';
import { generateOrderCode } from '../common/utils/code-generator.util.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../common/constants/order-errors.js';
import type { QueryOrderDto } from './dto/query-order.dto.js';
import type { DecideInspectionDto } from './dto/decide-inspection.dto.js';
import type { SubmitInspectionDto } from './dto/submit-inspection.dto.js';
import type { InspectionViewDto } from './dto/inspection-view.dto.js';
import type { AcknowledgeInspectionDto } from './dto/acknowledge-inspection.dto.js';
import type { AdminQueryOrderDto } from './dto/admin-query-order.dto.js';
import {
  DisputeSortBy,
  SortOrder,
  type AdminQueryDisputesDto,
} from './dto/admin-query-disputes.dto.js';
import type { AdminDisputeListResponseDto } from './dto/admin-dispute-list-response.dto.js';
import type { CreateOrderEvidenceDto } from './dto/create-order-evidence.dto.js';
import type { OrderEvidenceResponseDto } from './dto/order-evidence-response.dto.js';
import type { CreateOrderExtraCostDto } from './dto/create-order-extra-cost.dto.js';
import type { RejectOrderExtraCostDto } from './dto/reject-order-extra-cost.dto.js';
import type { OrderExtraCostResponseDto } from './dto/order-extra-cost-response.dto.js';
import type { RequestReworkDto } from './dto/request-rework.dto.js';
import type { CancelOrderDto } from './dto/cancel-order.dto.js';
import type { DisputeOrderDto } from './dto/dispute-order.dto.js';
import type {
  Hg82ResolutionAction,
  ResolveDisputeDto,
} from './dto/resolve-dispute.dto.js';
import { PaymentRefundClient } from './payment-refund.client.js';
import type {
  OrderResponseDto,
  OrderStatusHistoryItemDto,
} from './dto/order-response.dto.js';

function assertAcceptanceDeadlines(expiresAt: Date, selectionExpiresAt: Date | null, now: Date) {
  if (expiresAt <= now) {
    throw new BadRequestException({
      code: ORDER_ERROR_CODES.DEADLINE_EXPIRED,
      message: 'This booking proposal has expired',
    });
  }
  if (selectionExpiresAt && selectionExpiresAt <= now) {
    throw new BadRequestException({
      code: ORDER_ERROR_CODES.DEADLINE_EXPIRED,
      message: 'Selection deadline for this service request has expired',
    });
  }
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxRepo: OrderOutboxRepository,
    @Optional() private readonly paymentRefundClient?: PaymentRefundClient,
    @Optional() private readonly proposalSourceVerifier?: ProposalSourceVerifierService,
    private readonly catalogPricing?: CatalogPricingClient,
    @Optional() private readonly cloudinary?: CloudinaryService,
  ) { }

  /**
   * Worker accepts a booking proposal to create an official order atomically (ORD-06).
   * Executes a single ACID transaction with pessimistic locking, concurrency guards,
   * address snapshotting, proposal finalization, competing proposal supersession,
   * status history recording, and outbox event publishing.
   */
  async acceptProposal(
    proposalId: string,
    workerUserId: string,
  ): Promise<OrderResponseDto> {
    // 1. Initial query to resolve serviceRequestId for consistent hierarchical locking
    const initialProposal = await this.prisma.bookingProposal.findUnique({
      where: { id: proposalId },
      select: {
        id: true,
        serviceRequestId: true,
        workerUserId: true,
        serviceRequest: {
          select: { serviceId: true, minimumBidPriceSnapshot: true, inspectionPolicyVersion: true },
        },
      },
    });

    if (!initialProposal) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.PROPOSAL_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.PROPOSAL_NOT_FOUND,
      });
    }

    if (initialProposal.workerUserId !== workerUserId) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.NOT_PROPOSAL_PARTICIPANT,
        message: 'Only the assigned worker can accept this booking proposal',
      });
    }

    const initialRequest = initialProposal.serviceRequest;
    const inspectionPolicyVersion = initialRequest?.inspectionPolicyVersion ?? null;
    let inspectionPricing: Awaited<ReturnType<CatalogPricingClient['getInspectionPricing']>> | null = null;
    if (inspectionPolicyVersion !== null) {
      if (!this.catalogPricing) throw new ServiceUnavailableException('Catalog pricing unavailable');
      inspectionPricing = await this.catalogPricing.getInspectionPricing(initialRequest);
    }

    return this.prisma.$transaction(async (tx) => {
      // 2. Strict hierarchical locking: lock ServiceRequest FIRST, then BookingProposal
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`
          SELECT id FROM order_service.service_requests
          WHERE id = ${initialProposal.serviceRequestId}::uuid
          FOR UPDATE
        `;
        await tx.$queryRaw`
          SELECT id FROM order_service.booking_proposals
          WHERE id = ${proposalId}::uuid
          FOR UPDATE
        `;
      }

      // 3. Query Proposal along with Service Request
      const proposal = await tx.bookingProposal.findUnique({
        where: { id: proposalId },
        include: { serviceRequest: true },
      });

      if (!proposal) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.PROPOSAL_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.PROPOSAL_NOT_FOUND,
        });
      }

      // 4. Verify caller is the assigned Worker
      if (proposal.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_PROPOSAL_PARTICIPANT,
          message: 'Only the assigned worker can accept this booking proposal',
        });
      }

      // 5. Verify Proposal status is proposed
      if (proposal.status !== 'proposed') {
        if (proposal.status === 'finalized') {
          throw new ConflictException({
            code: ORDER_ERROR_CODES.PROPOSAL_ALREADY_FINALIZED,
            message: ORDER_ERROR_MESSAGES.PROPOSAL_ALREADY_FINALIZED,
          });
        }
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Cannot accept proposal with status '${proposal.status}'. Only proposed proposals can be accepted.`,
        });
      }

      // 7. Verify Service Request invariants
      const request = proposal.serviceRequest;
      if (!request) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
        });
      }

      if (
        request.status !== 'open_for_bidding' &&
        request.status !== 'bidding_closed'
      ) {
        if (request.status === 'converted_to_order') {
          throw new ConflictException({
            code: ORDER_ERROR_CODES.REQUEST_ALREADY_CONVERTED,
            message: ORDER_ERROR_MESSAGES.REQUEST_ALREADY_CONVERTED,
          });
        }
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Service request status '${request.status}' cannot be converted to order`,
        });
      }

      assertAcceptanceDeadlines(proposal.expiresAt, request.selectionExpiresAt, new Date());

      const minimumPrice = request.minimumBidPriceSnapshot == null ? null : Number(request.minimumBidPriceSnapshot);
      const agreedPrice = Number(proposal.agreedPrice);
      if ((request.inspectionPolicyVersion ?? null) !== inspectionPolicyVersion ||
        (inspectionPricing && (request.serviceId !== initialRequest.serviceId ||
          minimumPrice !== Number(initialRequest.minimumBidPriceSnapshot)))) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Request inspection terms changed. Reload the proposal and retry.',
        });
      }
      // Persisted terms on legacy requests keep their price floor exemption. Payment still requires whole VND.
      if (inspectionPricing) assertProposalMinimum(agreedPrice, inspectionPricing.minimumAllowedPrice);
      else if (minimumPrice === null) assertProposalAmount(agreedPrice);
      else assertProposalMinimum(agreedPrice, minimumPrice);
      if (proposal.selectionSource === 'bid' || inspectionPricing) {
        if (!this.proposalSourceVerifier) throw new ServiceUnavailableException('Bidding verification unavailable');
        // shortcut: Verify under Order locks until Bidding can guarantee eligibility across the commit.
        await this.proposalSourceVerifier.verifyProposalSource({
          selectionSource: proposal.selectionSource,
          serviceRequestId: request.id,
          workerUserId,
          sourceBidId: proposal.sourceBidId ?? undefined,
          ...(inspectionPricing && { sourceMatchResultId: proposal.sourceMatchResultId ?? undefined }),
          minimumPrice,
          purpose: 'accept-proposal',
        });
        assertAcceptanceDeadlines(proposal.expiresAt, request.selectionExpiresAt, new Date());
      }

      // 8. Double Order Protection: Verify no existing order exists for this service request
      const existingOrder = await tx.order.findUnique({
        where: { serviceRequestId: request.id },
      });
      if (existingOrder) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.ORDER_ALREADY_EXISTS,
          message: ORDER_ERROR_MESSAGES.ORDER_ALREADY_EXISTS,
        });
      }

      // 8.1. Worker Capacity Guard (Lean Dispatch Rule 2: Max 3 active orders)
      const activeOrderCount =
        typeof tx.order.count === 'function'
          ? ((await tx.order.count({
            where: {
              workerUserId,
              status: { in: ['created', 'confirmed', 'in_progress'] },
            },
          })) ?? 0)
          : 0;
      if (activeOrderCount >= ORDER_CONSTANTS.MAX_ACTIVE_ORDERS_PER_WORKER) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.WORKER_CAPACITY_EXCEEDED,
          message: ORDER_ERROR_MESSAGES.WORKER_CAPACITY_EXCEEDED,
        });
      }

      // 8.2. Schedule Conflict Guard (Lean Dispatch Rule 1: Min 60 min gap between scheduled orders)
      const candidateScheduledAt = proposal.scheduledAt ?? request.scheduledAt;
      if (candidateScheduledAt && typeof tx.order.findMany === 'function') {
        const candidateTime = new Date(candidateScheduledAt).getTime();
        const existingScheduledOrders =
          (await tx.order.findMany({
            where: {
              workerUserId,
              status: { in: ['created', 'confirmed', 'in_progress'] },
              scheduledAt: { not: null },
            },
            select: { id: true, orderCode: true, scheduledAt: true },
          })) ?? [];

        for (const ord of existingScheduledOrders) {
          const existingTime = new Date(ord.scheduledAt!).getTime();
          const diffMinutes =
            Math.abs(candidateTime - existingTime) / (60 * 1000);
          if (diffMinutes < ORDER_CONSTANTS.MIN_SCHEDULE_GAP_MINUTES) {
            throw new ConflictException({
              code: ORDER_ERROR_CODES.SCHEDULE_CONFLICT,
              message: `Lịch hẹn bị trùng hoặc quá gần đơn #${ord.orderCode} (khoảng cách tối thiểu giữa 2 đơn là ${ORDER_CONSTANTS.MIN_SCHEDULE_GAP_MINUTES} phút).`,
            });
          }
        }
      }

      // 9. Generate Order Code and Snapshot Immutable Data
      const now = new Date();
      assertAcceptanceDeadlines(proposal.expiresAt, request.selectionExpiresAt, now);
      const orderCode = generateOrderCode();
      const createdOrder = await tx.order.create({
        data: {
          orderCode,
          serviceRequestId: request.id,
          bookingProposalId: proposal.id,
          customerUserId: proposal.customerUserId,
          workerUserId: proposal.workerUserId,
          serviceId: request.serviceId!,
          selectionSource: proposal.selectionSource,
          selectedBidId: proposal.sourceBidId,
          selectedMatchResultId: proposal.sourceMatchResultId,
          agreedPrice: proposal.agreedPrice,
          ...(inspectionPricing && {
            inspectionFeeSnapshot: inspectionPricing.inspectionFee,
            inspectionPolicyVersion,
          }),
          agreedScope: proposal.agreedScope,
          scheduledAt: proposal.scheduledAt ?? request.scheduledAt,
          addressText: request.addressText ?? '',
          latitude: request.latitude ?? new Prisma.Decimal(0),
          longitude: request.longitude ?? new Prisma.Decimal(0),
          status: 'created',
          paymentState: 'unpaid',
          paymentFlow: 'upfront_escrow',
        },
      });

      // 10. Conditional atomic update on proposal
      const propUpdate = await tx.bookingProposal.updateMany({
        where: {
          id: proposal.id,
          status: 'proposed',
        },
        data: {
          status: 'finalized',
          finalizedAt: now,
        },
      });

      if (propUpdate.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.PROPOSAL_ALREADY_FINALIZED,
          message: ORDER_ERROR_MESSAGES.PROPOSAL_ALREADY_FINALIZED,
        });
      }

      // 11. Invalidate/supersede all other proposals belonging to this request
      await tx.bookingProposal.updateMany({
        where: {
          serviceRequestId: request.id,
          id: { not: proposal.id },
          status: { in: ['proposed', 'changes_requested'] },
        },
        data: {
          status: 'superseded',
        },
      });

      // 12. Conditional atomic update on Service Request to converted_to_order
      const reqUpdate = await tx.serviceRequest.updateMany({
        where: {
          id: request.id,
          status: { in: ['open_for_bidding', 'bidding_closed'] },
        },
        data: {
          status: 'converted_to_order',
          version: { increment: 1 },
        },
      });

      if (reqUpdate.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.REQUEST_ALREADY_CONVERTED,
          message: ORDER_ERROR_MESSAGES.REQUEST_ALREADY_CONVERTED,
        });
      }

      // 13. Create initial order status history
      const historyEntry = await tx.orderStatusHistory.create({
        data: {
          orderId: createdOrder.id,
          fromStatus: null,
          toStatus: 'created',
          changedByUserId: workerUserId,
          reason: 'Order created upon worker acceptance of booking proposal',
        },
      });

      // 14. Publish outbox event order.created in the SAME transaction
      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: createdOrder.id,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_CREATED,
          eventVersion: 1,
          payload: {
            orderId: createdOrder.id,
            orderCode: createdOrder.orderCode,
            serviceRequestId: request.id,
            requestId: request.id,
            bookingProposalId: proposal.id,
            customerUserId: createdOrder.customerUserId,
            customerId: createdOrder.customerUserId,
            workerUserId: createdOrder.workerUserId,
            workerId: createdOrder.workerUserId,
            selectionSource: createdOrder.selectionSource,
            selectedBidId: createdOrder.selectedBidId ?? null,
            selectedMatchResultId: createdOrder.selectedMatchResultId ?? null,
            serviceId: createdOrder.serviceId,
            agreedPrice: createdOrder.agreedPrice.toString(),
            ...(inspectionPricing && {
              inspectionFeeSnapshot: inspectionPricing.inspectionFee.toString(),
              inspectionPolicyVersion,
            }),
            currency: 'VND',
            paymentFlow:
              (createdOrder as { paymentFlow?: 'legacy_postpaid' | 'upfront_escrow' })
                .paymentFlow ?? 'upfront_escrow',
            scheduledAt: createdOrder.scheduledAt?.toISOString() ?? null,
            addressText: createdOrder.addressText,
            latitude: Number(createdOrder.latitude),
            longitude: Number(createdOrder.longitude),
            createdAt: createdOrder.createdAt.toISOString(),
          } satisfies OrderCreatedPayload,
        },
        tx,
      );

      this.logger.log(
        `Order ${createdOrder.id} (${createdOrder.orderCode}) created atomically from proposal ${proposal.id} by worker ${workerUserId}`,
      );

      return this.formatOrderResponse({
        ...createdOrder,
        statusHistory: [historyEntry],
      });
    });
  }

  async acknowledgeInspection(orderId: string, customerUserId: string, dto: AcknowledgeInspectionDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);
      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the customer can acknowledge inspection terms for this order.',
        });
      }
      const inspectionFeeSnapshot = order.inspectionFeeSnapshot?.toString();
      const policyVersion = order.inspectionPolicyVersion;
      if (inspectionFeeSnapshot === undefined || !policyVersion ||
        inspectionFeeSnapshot !== dto.inspectionFeeSnapshot || policyVersion !== dto.policyVersion) {
        throw new ConflictException({
          code: 'INSPECTION_TERMS_CHANGED',
          message: 'Inspection terms changed. Reload the order and review the terms.',
        });
      }
      if (hasInspectionAcknowledgement(order)) {
        return { inspectionFeeSnapshot, policyVersion, acknowledgedAt: order.inspectionAcknowledgedAt };
      }
      if (!['created', 'confirmed'].includes(order.status) ||
        !['unpaid', 'pending', 'failed'].includes(order.paymentState)) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Inspection terms cannot be acknowledged after checkout has closed.',
        });
      }
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          inspectionAcknowledgedBy: customerUserId,
          inspectionAcknowledgedVersion: policyVersion,
          inspectionAcknowledgedAt: new Date(),
        },
      });
      return { inspectionFeeSnapshot, policyVersion, acknowledgedAt: updated.inspectionAcknowledgedAt };
    });
  }

  /**
   * Worker confirms readiness to execute the order (created -> confirmed) (ORD-07).
   */
  async confirmReadiness(
    orderId: string,
    workerUserId: string,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message:
            'Only the assigned worker can confirm readiness for this order',
        });
      }

      if (order.status !== 'created') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Order in status '${order.status}' cannot be confirmed. Status must be 'created'.`,
        });
      }

      const now = new Date();
      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'created',
        },
        data: {
          status: 'confirmed',
          confirmedAt: now,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Order status changed concurrently and cannot be confirmed',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'created',
          toStatus: 'confirmed',
          changedByUserId: workerUserId,
          reason: 'Worker confirmed readiness to execute work',
        },
      });

      await this.emitOrderStatusChangedEvent(
        tx,
        order,
        'created',
        'confirmed',
        { confirmedAt: now.toISOString() },
      );

      this.logger.log(`Order ${orderId} confirmed by worker ${workerUserId}`);
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Worker starts executing the order (confirmed -> in_progress) (ORD-07).
   * Enforces upfront Point payment (order.paymentState === 'paid') before starting work (HG-99).
   */
  async start(
    orderId: string,
    workerUserId: string,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the assigned worker can start work on this order',
        });
      }

      if (order.status !== 'confirmed') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Order in status '${order.status}' cannot be started. Status must be 'confirmed'.`,
        });
      }

      const isLegacyPostpaid =
        (order as { paymentFlow?: string }).paymentFlow === 'legacy_postpaid';
      if (!isLegacyPostpaid && order.paymentState !== 'paid') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Đơn hàng chưa được thanh toán. Khách hàng cần thanh toán bằng Point trước khi thợ bắt đầu làm việc.',
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const report = await tx.orderInspection.findUnique({ where: { orderId }, include: { extraCost: true } });
        if (!inspectionCanStart(order, report)) {
          throw new ConflictException({
            code: report?.decision === 'accept_extra_cost'
              ? 'INSPECTION_EXTRA_PAYMENT_REQUIRED' : 'INSPECTION_APPROVAL_REQUIRED',
            message: 'Inspection approval and payment of the linked extra cost are required before repair.',
          });
        }
      }

      // Lean Dispatch Rule 3: Single in_progress order per worker
      const activeWorkingOrder =
        typeof tx.order.findFirst === 'function'
          ? await tx.order.findFirst({
            where: {
              workerUserId,
              status: 'in_progress',
              id: { not: orderId },
            },
            select: { id: true, orderCode: true },
          })
          : null;
      if (activeWorkingOrder) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.WORKER_ALREADY_BUSY,
          message: `Bạn đang thi công đơn #${activeWorkingOrder.orderCode}. Vui lòng nghiệm thu hoặc hoàn thành đơn này trước khi bắt đầu đơn mới!`,
        });
      }

      // Lean Dispatch Rule 3 (Early Guard): Chặn bấm bắt đầu quá sớm đối với đơn hẹn trước (> 30 phút)
      if (order.scheduledAt) {
        const diffMinutes =
          (new Date(order.scheduledAt).getTime() - Date.now()) / (60 * 1000);
        if (diffMinutes > ORDER_CONSTANTS.MAX_EARLY_START_MINUTES) {
          throw new BadRequestException({
            code: ORDER_ERROR_CODES.TOO_EARLY_TO_START,
            message: `Chưa tới giờ hẹn! Bạn chỉ có thể bấm bắt đầu trước giờ hẹn tối đa ${ORDER_CONSTANTS.MAX_EARLY_START_MINUTES} phút.`,
          });
        }
      }

      const now = new Date();
      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'confirmed',
        },
        data: {
          status: 'in_progress',
          startedAt: now,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Order status changed concurrently and cannot be started',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'confirmed',
          toStatus: 'in_progress',
          changedByUserId: workerUserId,
          reason: 'Worker started work execution',
        },
      });

      await this.emitOrderStatusChangedEvent(
        tx,
        order,
        'confirmed',
        'in_progress',
        { startedAt: now.toISOString() },
      );

      this.logger.log(`Order ${orderId} started by worker ${workerUserId}`);
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Worker reports work completion (in_progress -> awaiting_customer_confirmation) (ORD-07, ORD-10).
   * Strictly enforces that at least one piece of evidence has been attached!
   */
  async finish(
    orderId: string,
    workerUserId: string,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the assigned worker can finish this order',
        });
      }

      if (order.status !== 'in_progress') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Order in status '${order.status}' cannot be marked as finished. Status must be 'in_progress'.`,
        });
      }

      const blockingExtraCount =
        typeof tx.orderExtraCost?.count === 'function'
          ? await tx.orderExtraCost.count({
              where: {
                orderId,
                OR: [
                  { status: 'pending_approval' },
                  { status: 'approved', paymentState: { not: 'paid' } },
                ],
              },
            })
          : 0;

      if (blockingExtraCount > 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Đơn hàng còn khoản chi phí phát sinh đang chờ duyệt hoặc chưa thanh toán. Vui lòng hoàn tất thanh toán hoặc hủy khoản phát sinh trước khi báo xong việc.',
        });
      }

      // ORD-10 Guard: Verify at least one work evidence image/video exists inside the locked transaction
      const evidenceCount = await tx.orderEvidence.count({
        where: {
          orderId,
          evidenceType: 'work',
        },
      });

      if (evidenceCount === 0) {
        throw new BadRequestException({
          code: ORDER_ERROR_CODES.MISSING_EVIDENCE,
          message: ORDER_ERROR_MESSAGES.MISSING_EVIDENCE,
        });
      }

      const now = new Date();
      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'in_progress',
        },
        data: {
          status: 'awaiting_customer_confirmation',
          workerFinishedAt: now,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Order status changed concurrently and cannot be finished',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'in_progress',
          toStatus: 'awaiting_customer_confirmation',
          changedByUserId: workerUserId,
          reason:
            'Worker completed work and submitted evidence for confirmation',
        },
      });

      await this.emitOrderStatusChangedEvent(
        tx,
        order,
        'in_progress',
        'awaiting_customer_confirmation',
        { finishedAt: now.toISOString() },
      );

      this.logger.log(
        `Order ${orderId} marked as finished by worker ${workerUserId}`,
      );
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Customer confirms completion (awaiting_customer_confirmation -> completed) (ORD-07).
   * Emits exactly 1 transactional 'order.completed' event to Payment Service for settlement.
   */
  async confirmCompletion(
    orderId: string,
    customerUserId: string,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message:
            'Only the ordering customer can confirm completion of this order',
        });
      }

      if (order.status !== 'awaiting_customer_confirmation') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Order in status '${order.status}' cannot be completed. Status must be 'awaiting_customer_confirmation'.`,
        });
      }

      const isLegacyPostpaid =
        (order as { paymentFlow?: string }).paymentFlow === 'legacy_postpaid';
      if (!isLegacyPostpaid && order.paymentState !== 'paid') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Đơn hàng chưa được thanh toán, không thể xác nhận hoàn thành.',
        });
      }

      const unpaidApprovedExtraCount =
        typeof tx.orderExtraCost?.count === 'function'
          ? await tx.orderExtraCost.count({
              where: {
                orderId,
                status: 'approved',
                paymentState: { not: 'paid' },
              },
            })
          : 0;

      if (unpaidApprovedExtraCount > 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Đơn hàng còn khoản chi phí phát sinh đã duyệt nhưng chưa thanh toán, không thể xác nhận hoàn thành.',
        });
      }

      const now = new Date();
      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'awaiting_customer_confirmation',
        },
        data: {
          status: 'completed',
          completedAt: now,
          ...(!order.firstCompletedAt ? { firstCompletedAt: now } : {}),
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Order was already completed or status changed concurrently',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'awaiting_customer_confirmation',
          toStatus: 'completed',
          changedByUserId: customerUserId,
          reason: 'Customer accepted work and confirmed order completion',
        },
      });

      const completionAmounts = this.computeOrderFinancialStrings(
        updatedOrder ?? order,
      );

      // Warranty completion does not open a second payment cycle.
      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: order.firstCompletedAt ? ORDER_CONSTANTS.EVENT_ORDER_WARRANTY_COMPLETED : ORDER_CONSTANTS.EVENT_ORDER_COMPLETED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            customerUserId,
            customerId: customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            serviceId: order.serviceId,
            agreedPrice: completionAmounts.agreedPrice,
            extraCostsTotal: completionAmounts.extraCostsTotal,
            finalTotalAmount: completionAmounts.finalTotalAmount,
            currency: 'VND',
            completedAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Order ${orderId} completed and confirmed by customer ${customerUserId}`,
      );
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Customer requests rework (awaiting_customer_confirmation -> in_progress) (ORD-07).
   */
  async requestRework(
    orderId: string,
    customerUserId: string,
    dto: RequestReworkDto,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message:
            'Only the ordering customer can request rework for this order',
        });
      }

      if (order.status !== 'awaiting_customer_confirmation') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Rework can only be requested when order is in 'awaiting_customer_confirmation' status`,
        });
      }

      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'awaiting_customer_confirmation',
        },
        data: {
          status: 'in_progress',
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Order status changed concurrently and rework cannot be requested',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'awaiting_customer_confirmation',
          toStatus: 'in_progress',
          changedByUserId: customerUserId,
          reason: dto.reason,
        },
      });

      const now = new Date();

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_REWORK_REQUESTED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            customerUserId,
            customerId: customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            reason: dto.reason,
            reworkReason: dto.reason,
            requestedAt: now.toISOString(),
          },
        },
        tx,
      );

      await this.emitOrderStatusChangedEvent(
        tx,
        order,
        'awaiting_customer_confirmation',
        'in_progress',
        {
          reason: dto.reason,
          reworkReason: dto.reason,
          reworkRequestedAt: now.toISOString(),
        },
      );

      this.logger.log(
        `Customer ${customerUserId} requested rework on order ${orderId}: ${dto.reason}`,
      );
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Cancel an order in created or confirmed status (ORD-08).
   */
  async cancel(
    orderId: string,
    userId: string,
    dto: CancelOrderDto,
    roles: string[] = [],
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      const isAdmin = roles.includes('Admin');
      const isParticipant =
        order.customerUserId === userId || order.workerUserId === userId;

      if (!isAdmin && !isParticipant) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'You are not authorized to cancel this order',
        });
      }

      if (order.status !== 'created' && order.status !== 'confirmed') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Orders can only be cancelled while in 'created' or 'confirmed' status. Current status is '${order.status}'.`,
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const report = await tx.orderInspection.findUnique({ where: { orderId } });
        if (report && order.customerUserId !== userId) {
          throw new ConflictException({ code: 'INSPECTION_RESOLUTION_REQUIRED', message: 'Open a dispute to cancel after inspection as a worker or administrator.' });
        }
        if ((report && dto.inspectionReportId !== report.id) || (!report && dto.inspectionReportId)) {
          throw new ConflictException({ code: 'INSPECTION_CANCEL_TERMS_REQUIRED', message: 'Reload the order and confirm the current inspection report and fee before cancelling.' });
        }
        return this.cancelInspectionTx(tx, order, {
          disposition: report ? 'valid_inspection_fee' : 'no_inspection_fee',
          cause: report ? 'customer_cancel' : 'before_report',
          actorId: userId, note: dto.reason, report,
        });
      }

      const now = new Date();
      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: { in: ['created', 'confirmed'] },
        },
        data: {
          status: 'cancelled',
          cancelledAt: now,
          cancelReason: dto.reason,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Order was already cancelled or status changed concurrently',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: order.status,
          toStatus: 'cancelled',
          changedByUserId: userId,
          reason: dto.reason,
        },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_CANCELLED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            customerUserId: order.customerUserId,
            customerId: order.customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            paymentState: order.paymentState,
            cancelledByUserId: userId,
            cancelReason: dto.reason,
            cancelledAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(`Order ${orderId} cancelled by user ${userId}`);
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /** One durable cancellation ID; the later appeal may alter the fee, not create a second cancellation. */
  private async cancelInspectionTx(
    tx: Prisma.TransactionClient,
    order: Order,
    input: {
      disposition: 'valid_inspection_fee' | 'no_inspection_fee';
      cause: 'before_report' | 'reject_repair' | 'customer_cancel' | 'timeout' | 'admin_dispute';
      actorId: string | null;
      note: string;
      requestId?: string;
      report: { id: string; extraCostId: string | null } | null;
      now?: Date;
    },
  ): Promise<OrderResponseDto> {
    const now = input.now ?? new Date();
    if (!order.inspectionPolicyVersion || order.inspectionFeeSnapshot == null || order.inspectionResolutionId ||
        order.startedAt || order.settlementClaimState === 'claimed' || order.settlementClaimState === 'settled' ||
        order.paymentState === 'pending' || order.paymentState === 'partially_refunded' || order.paymentState === 'refunded' ||
        (input.disposition === 'valid_inspection_fee' && (!input.report || order.paymentState !== 'paid'))) {
      throw new ConflictException({ code: 'INSPECTION_RESOLUTION_UNAVAILABLE', message: 'Inspection cancellation is not safe in the current state.' });
    }
    const extra = input.report?.extraCostId
      ? await tx.orderExtraCost.findFirst({ where: { id: input.report.extraCostId, orderId: order.id } }) : null;
    if (input.report?.extraCostId && (!extra || extra.paymentState === 'pending' || extra.activePaymentAttemptId ||
        (input.cause === 'reject_repair' && !['unpaid','failed'].includes(extra.paymentState)))) {
      throw new ConflictException({ code: ORDER_ERROR_CODES.EXTRA_COST_PAYMENT_IN_PROGRESS, message: 'Resolve the linked payment before cancelling.' });
    }
    const id = randomUUID();
    const appealDeadline = input.disposition === 'valid_inspection_fee' ? new Date(now.getTime() + 86_400_000) : null;
    const data = {
      status: 'cancelled' as const, cancelledAt: now, cancelReason: input.note,
      inspectionResolutionId: id, inspectionDisposition: input.disposition,
      inspectionCancellationReason: input.cause, inspectionResolutionActorId: input.actorId,
      inspectionResolutionRequestId: input.requestId ?? null, inspectionAppealDeadlineAt: appealDeadline,
      ...(order.status === 'disputed' && { disputeResolvedAt: now, disputeResolutionNote: input.note }),
      version: { increment: 1 },
    };
    const updated = await tx.order.updateMany({ where: { id: order.id, status: order.status, inspectionResolutionId: null }, data });
    if (!updated.count) throw new ConflictException({ code: 'INSPECTION_RESOLUTION_CONFLICT', message: 'Order changed concurrently.' });
    if (extra && ['pending_approval', 'approved'].includes(extra.status) && ['unpaid','failed'].includes(extra.paymentState)) {
      const cancelled = await tx.orderExtraCost.update({ where: { id: extra.id }, data: { status: 'cancelled', cancelledAt: now, version: { increment: 1 } } });
      await this.outboxRepo.createEvent({
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: order.id,
        eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_CANCELLED, eventVersion: 1,
        payload: { orderId: order.id, orderCode: order.orderCode, extraCostId: extra.id, customerUserId: order.customerUserId,
          customerId: order.customerUserId, workerUserId: order.workerUserId, workerId: order.workerUserId,
          cancelledByUserId: input.actorId, itemName: extra.itemName, amount: extra.amount.toString(), currency: 'VND',
          extraCostVersion: cancelled.version, cancelledAt: now.toISOString(), reportId: input.report!.id },
      }, tx);
    }
    const history = await tx.orderStatusHistory.create({ data: {
      orderId: order.id, fromStatus: order.status, toStatus: 'cancelled', changedByUserId: input.actorId, reason: input.note,
    } });
    const cancelledOrder = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
    await this.outboxRepo.createEvent({
      aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: order.id,
      eventType: ORDER_CONSTANTS.EVENT_ORDER_CANCELLED, eventVersion: 1,
      payload: {
        orderId: order.id, orderCode: order.orderCode, customerUserId: order.customerUserId, customerId: order.customerUserId,
        workerUserId: order.workerUserId, workerId: order.workerUserId, paymentState: order.paymentState,
        cancelledByUserId: input.actorId, cancelReason: input.note, cancelledAt: now.toISOString(),
        decisionId: id, inspectionDisposition: input.disposition, inspectionFeeSnapshot: order.inspectionFeeSnapshot.toString(),
        inspectionAppealDeadlineAt: appealDeadline?.toISOString() ?? null, inspectionCancellationReason: input.cause,
        ...(input.report && { reportId: input.report.id }),
      },
    }, tx);
    return this.formatOrderResponse({ ...cancelledOrder, statusHistory: [history] });
  }

  /** Queue the five-minute reminder under the same Order lock as decision and expiry. */
  async remindInspection(orderId: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async tx => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);
      if (!order.inspectionPolicyVersion || order.status !== 'confirmed' || order.paymentState !== 'paid' || order.inspectionResolutionId) return false;
      const report = await tx.orderInspection.findUnique({ where: { orderId } });
      if (!report || report.decisionId || report.decisionResumedAt || report.reminderEnqueuedAt ||
          report.decisionDeadlineAt <= now || report.decisionDeadlineAt.getTime() > now.getTime() + 300_000) return false;
      await tx.orderInspection.update({ where: { orderId }, data: { reminderEnqueuedAt: now } });
      await this.outboxRepo.createEvent({
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: order.id,
        eventType: EVENT_PATTERNS.ORDER_INSPECTION_REMINDER, eventVersion: 1,
        payload: { orderId, reportId: report.id, customerUserId: order.customerUserId, workerUserId: order.workerUserId,
          recommendation: report.recommendation, occurredAt: now.toISOString(), decisionDeadlineAt: report.decisionDeadlineAt.toISOString() },
      }, tx);
      return true;
    });
  }

  /** DB-backed polling rechecks the same Order row lock used by decision/dispute/start. */
  async expireInspection(orderId: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async tx => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);
      if (!order.inspectionPolicyVersion || order.status !== 'confirmed' || order.paymentState !== 'paid' || order.inspectionResolutionId) return false;
      const report = await tx.orderInspection.findUnique({ where: { orderId } });
      if (!report || report.decisionId || report.decisionResumedAt || report.decisionDeadlineAt > now) return false;
      await this.cancelInspectionTx(tx, order, { disposition: 'valid_inspection_fee', cause: 'timeout',
        actorId: null, note: 'Inspection decision timed out', report, now });
      return true;
    });
  }

  private inspectionRejectionView(report: Parameters<OrdersService['formatInspection']>[0], order: Order) {
    return { ...this.formatInspection(report), decision: 'reject_repair', decisionId: order.inspectionResolutionId,
      decidedAt: order.cancelledAt, orderStatus: order.status };
  }

  private formatInspection(report: {
    id: string; submittedAt: Date; decisionDeadlineAt: Date; actualCondition: string;
    recommendation: string; extraCostId: string | null; decision?: string | null; decisionId?: string | null; decidedAt?: Date | null; decisionResumedAt?: Date | null; photos: { id: string; mediaUrl: string }[];
  }): InspectionViewDto {
    return {
      reportId: report.id, submittedAt: report.submittedAt,
      decisionDeadlineAt: report.decisionDeadlineAt, actualCondition: report.actualCondition,
      recommendation: report.recommendation, extraCostId: report.extraCostId,
      photos: [...report.photos].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, mediaUrl }) => ({ id, mediaUrl })),
      decision: report.decision ?? null, decisionId: report.decisionId ?? null, decidedAt: report.decidedAt ?? null, decisionResumedAt: report.decisionResumedAt ?? null, financialStatus: null, breakdown: null,
    };
  }

  /** T04: one authenticated report per inspection-enabled order, no financial disposition. */
  async submitInspection(orderId: string, workerUserId: string, dto: SubmitInspectionDto): Promise<InspectionViewDto> {
    const condition = typeof dto.actualCondition === 'string' ? dto.actualCondition.trim() : '';
    const extra = dto.extraCost;
    const normalizedExtra = extra && {
      itemName: typeof extra.itemName === 'string' ? extra.itemName.trim() : '',
      reason: typeof extra.reason === 'string' ? extra.reason.trim() : '',
      amount: extra.amount,
    };
    if (dto.arrivalConfirmed !== true || !condition || condition.length > 2000 ||
        typeof dto.clientReportId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(dto.clientReportId) ||
        !Array.isArray(dto.photos) || dto.photos.length < 1 || dto.photos.length > 5 ||
        dto.photos.some(photo => !photo || typeof photo.publicId !== 'string' ||
          photo.publicId.length > 512 || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(photo.publicId) ||
          typeof photo.uploadReceipt !== 'string' || !/^[a-f0-9]{64}$/.test(photo.uploadReceipt)) ||
        new Set(dto.photos.map(photo => photo.publicId)).size !== dto.photos.length ||
        (dto.recommendation !== 'retain_price' && dto.recommendation !== 'additional_cost') ||
        (dto.recommendation === 'retain_price' && extra !== undefined) ||
        (dto.recommendation === 'additional_cost' && (!normalizedExtra ||
          normalizedExtra.itemName.length < 2 || normalizedExtra.itemName.length > 200 ||
          normalizedExtra.reason.length < 3 || normalizedExtra.reason.length > 2000 ||
          !Number.isSafeInteger(normalizedExtra.amount) || normalizedExtra.amount < 1 ||
          normalizedExtra.amount > 9_999_999_999))) {
      throw new BadRequestException({ code: 'INSPECTION_REPORT_INVALID', message: 'Invalid inspection report or photos.' });
    }
    const fingerprint = createHash('sha256').update(JSON.stringify({
      condition, recommendation: dto.recommendation, extra: normalizedExtra ?? null,
      photos: dto.photos.map(({ publicId, uploadReceipt }) => ({ publicId, uploadReceipt })),
    })).digest('hex');

    // Read-only preflight preserves replay even when the media provider is unavailable.
    // Repeat every check under the Order lock after the network request.
    const checkSubmission = async (order: Order, client: Pick<Prisma.TransactionClient, 'orderInspection'>) => {
      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({ code: ORDER_ERROR_CODES.NOT_ORDER_OWNER, message: 'Only the assigned worker can submit inspection.' });
      }
      const existing = await client.orderInspection.findUnique({ where: { orderId }, include: { photos: { orderBy: { createdAt: 'asc' } } } });
      if (existing) {
        if (existing.clientReportId === dto.clientReportId && existing.reportFingerprint === fingerprint) {
          return this.formatInspection(existing);
        }
        throw new ConflictException({ code: 'INSPECTION_REPORT_CONFLICT', message: 'An inspection report already exists.' });
      }
      if (!order.inspectionPolicyVersion || order.inspectionFeeSnapshot == null ||
          order.status !== 'confirmed' || order.paymentState !== 'paid') {
        throw new ConflictException({ code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION, message: 'Inspection requires an enabled, confirmed and paid order.' });
      }
    };
    const replay = await checkSubmission(await this.getOrderOrThrow(orderId), this.prisma);
    if (replay) return replay;
    const urls = await Promise.all(dto.photos.map(photo =>
      this.cloudinary?.verifyInspectionPhoto({ ...photo, ownerId: workerUserId }),
    ));
    if (urls.some(url => !url)) {
      throw new BadRequestException({ code: 'INSPECTION_PHOTO_UNVERIFIED', message: 'Inspection photos must be verified uploads owned by the worker.' });
    }

    return this.prisma.$transaction(async tx => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);
      const replay = await checkSubmission(order, tx);
      if (replay) return replay;
      const extraCost = normalizedExtra ? await tx.orderExtraCost.create({
        data: {
          orderId, itemName: normalizedExtra.itemName, amount: new Prisma.Decimal(normalizedExtra.amount),
          reason: normalizedExtra.reason, createdByUserId: workerUserId,
          status: 'pending_approval', paymentState: 'unpaid',
        },
      }) : null;
      const submittedAt = new Date();
      const decisionDeadlineAt = new Date(submittedAt.getTime() + 30 * 60_000);
      const report = await tx.orderInspection.create({
        data: {
          orderId, clientReportId: dto.clientReportId, reportFingerprint: fingerprint,
          actualCondition: condition, submittedByUserId: workerUserId, arrivalConfirmed: true,
          recommendation: dto.recommendation, extraCostId: extraCost?.id ?? null,
          submittedAt, decisionDeadlineAt,
        },
      });
      const photos = await Promise.all(dto.photos.map((photo, index) => tx.orderEvidence.create({
        data: {
          orderId, inspectionId: report.id, inspectionPublicId: photo.publicId,
          mediaType: 'image', evidenceType: 'inspection',
          mediaUrl: urls[index]!, submittedByUserId: workerUserId,
        },
      })));
      await this.outboxRepo.createEvent({
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: orderId,
        eventType: EVENT_PATTERNS.ORDER_INSPECTION_REPORTED, eventVersion: 1,
        payload: {
          orderId, orderCode: order.orderCode, customerUserId: order.customerUserId,
          workerUserId, reportId: report.id, recommendation: dto.recommendation,
          occurredAt: submittedAt.toISOString(), decisionDeadlineAt: decisionDeadlineAt.toISOString(),
        },
      }, tx);
      return this.formatInspection({ ...report, photos });
    });
  }

  /** Customer accepts the recommendation or declines repair after a verified inspection. */
  async decideInspection(orderId: string, customerUserId: string, dto: DecideInspectionDto): Promise<InspectionViewDto & { orderStatus: string }> {
    if (!dto || typeof dto.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(dto.requestId) ||
        !['accept_original', 'accept_extra_cost', 'reject_repair'].includes(dto.decision) ||
        (dto.inspectionPerformed !== undefined && dto.inspectionPerformed !== true)) {
      throw new BadRequestException({ code: 'INSPECTION_DECISION_INVALID', message: 'Invalid inspection decision.' });
    }
    return this.prisma.$transaction(async tx => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);
      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({ code: ORDER_ERROR_CODES.NOT_ORDER_OWNER, message: 'Only the customer can decide inspection.' });
      }
      const report = await tx.orderInspection.findUnique({ where: { orderId }, include: { photos: true } });
      if (!report || report.id !== dto.reportId || !order.inspectionPolicyVersion) {
        throw new ConflictException({ code: 'INSPECTION_REPORT_CONFLICT', message: 'Inspection report does not match the order.' });
      }
      if (order.inspectionResolutionId) {
        if (dto.decision === 'reject_repair' && order.inspectionCancellationReason === 'reject_repair' &&
            order.inspectionResolutionActorId === customerUserId) return this.inspectionRejectionView(report, order);
        throw new ConflictException({ code: 'INSPECTION_DECISION_CONFLICT', message: 'Inspection cancellation has already been recorded.' });
      }
      if (dto.decision === 'reject_repair') {
        const now = new Date();
        const rejectableRecommendation =
          (report.recommendation === 'retain_price' && report.extraCostId === null) ||
          (report.recommendation === 'additional_cost' && Boolean(report.extraCostId));
        if (dto.inspectionPerformed !== true || order.status !== 'confirmed' || order.paymentState !== 'paid' ||
            !rejectableRecommendation ||
            (report.decision !== 'accept_extra_cost' && (report.decisionId || (!report.decisionResumedAt && now >= report.decisionDeadlineAt))) ||
            (report.decisionId && report.decisionRequestId === dto.requestId)) {
          throw new ConflictException({ code: 'INSPECTION_DECISION_CONFLICT', message: 'Reject repair requires an undecided inspection or an accepted, unpaid additional charge.' });
        }
        await this.cancelInspectionTx(tx, order, { disposition: 'valid_inspection_fee', cause: 'reject_repair',
          actorId: customerUserId, note: 'Customer rejected repair after inspection', requestId: dto.requestId, report, now });
        const cancelled = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
        await this.outboxRepo.createEvent({ aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: orderId,
          eventType: EVENT_PATTERNS.ORDER_INSPECTION_DECIDED, eventVersion: 1,
          payload: { orderId, reportId: report.id, decisionId: cancelled.inspectionResolutionId!, customerUserId, workerUserId: order.workerUserId, decision: dto.decision, occurredAt: now.toISOString() },
        }, tx);
        return this.inspectionRejectionView(report, cancelled);
      }
      if (report.decisionId) {
        if (report.decision === dto.decision && report.decidedByUserId === customerUserId) {
          return { ...this.formatInspection(report), orderStatus: order.status };
        }
        throw new ConflictException({ code: 'INSPECTION_DECISION_CONFLICT', message: 'A different decision has already been recorded.' });
      }
      const now = new Date();
      if (order.status !== 'confirmed' || order.paymentState !== 'paid' || (!report.decisionResumedAt && now >= report.decisionDeadlineAt)) {
        throw new ConflictException({ code: 'INSPECTION_DECISION_UNAVAILABLE', message: 'Inspection decision is no longer available.' });
      }
      const isExtra = dto.decision === 'accept_extra_cost';
      if (isExtra ? report.recommendation !== 'additional_cost' || !report.extraCostId
        : report.recommendation !== 'retain_price' || report.extraCostId !== null) {
        throw new ConflictException({ code: 'INSPECTION_DECISION_CONFLICT', message: 'Decision does not match the worker recommendation.' });
      }
      const decisionId = randomUUID();
      if (isExtra) {
        const extra = await tx.orderExtraCost.findFirst({ where: { id: report.extraCostId!, orderId } });
        if (!extra || extra.status !== 'pending_approval' || extra.paymentState !== 'unpaid' || extra.activePaymentAttemptId) {
          throw new ConflictException({ code: 'INSPECTION_EXTRA_COST_CONFLICT', message: 'Linked extra cost cannot be approved.' });
        }
        const approved = await tx.orderExtraCost.update({
          where: { id: extra.id },
          data: { status: 'approved', approvedAt: now, version: { increment: 1 } },
        });
        await this.outboxRepo.createEvent({
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_APPROVED, eventVersion: 1,
          payload: {
            orderId, orderCode: order.orderCode, customerUserId, customerId: customerUserId,
            workerUserId: order.workerUserId, workerId: order.workerUserId, extraCostId: approved.id,
            itemName: approved.itemName, amount: approved.amount.toString(), currency: 'VND',
            reason: approved.reason, extraCostVersion: approved.version, approvedAt: now.toISOString(),
            reportId: report.id, decisionId,
          },
        }, tx);
      }
      const updated = await tx.orderInspection.update({
        where: { id: report.id },
        data: { decisionId, decisionRequestId: dto.requestId, decision: dto.decision, decidedByUserId: customerUserId, decidedAt: now },
        include: { photos: true },
      });
      await this.outboxRepo.createEvent({
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: orderId,
        eventType: EVENT_PATTERNS.ORDER_INSPECTION_DECIDED, eventVersion: 1,
        payload: {
          orderId, reportId: report.id, decisionId, customerUserId, workerUserId: order.workerUserId,
          decision: dto.decision, occurredAt: now.toISOString(),
        },
      }, tx);
      return { ...this.formatInspection(updated), orderStatus: order.status };
    });
  }

  /**
   * Add proof of work evidence (ORD-10).
   * Allowed ONLY for the assigned Worker while the order is in_progress.
   */
  async addEvidence(
    orderId: string,
    workerUserId: string,
    dto: CreateOrderEvidenceDto,
  ): Promise<OrderEvidenceResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message:
            'Only the assigned worker can upload evidence for this order',
        });
      }

      if (order.status !== 'in_progress') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Evidence can only be uploaded while the order is in 'in_progress' status. Current status is '${order.status}'.`,
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const report = await tx.orderInspection.findUnique({ where: { orderId }, include: { photos: true } });
        let mediaPath = '';
        try { mediaPath = decodeURIComponent(new URL(dto.mediaUrl).pathname); } catch { /* invalid URL handled by existing DTO */ }
        if (report?.photos.some(photo => photo.mediaUrl === dto.mediaUrl ||
          (photo.inspectionPublicId && (mediaPath.endsWith('/' + photo.inspectionPublicId) ||
            mediaPath.replace(/\.[^/.]+$/, '').endsWith('/' + photo.inspectionPublicId))))) {
          throw new BadRequestException({ code: 'INSPECTION_EVIDENCE_IMMUTABLE', message: 'Inspection evidence cannot be reused as work evidence.' });
        }
      }

      // 1. Idempotency Guard: Check if evidence with this clientEvidenceId already exists
      if (dto.clientEvidenceId) {
        const existingByClient = await tx.orderEvidence.findFirst({
          where: {
            orderId,
            clientEvidenceId: dto.clientEvidenceId,
          },
        });

        if (existingByClient) {
          this.logger.log(
            `Evidence ${existingByClient.id} already exists for order ${orderId} with clientEvidenceId ${dto.clientEvidenceId}. Returning existing record.`,
          );
          return {
            id: existingByClient.id,
            orderId: existingByClient.orderId,
            clientEvidenceId: existingByClient.clientEvidenceId,
            mediaType: existingByClient.mediaType,
            mediaUrl: existingByClient.mediaUrl,
            description: existingByClient.description,
            createdAt: existingByClient.createdAt,
          };
        }
      }

      // 2. Dedup Guard: Check if identical work mediaUrl was already attached to this order
      const existingByUrl = await tx.orderEvidence.findFirst({
        where: {
          orderId,
          mediaUrl: dto.mediaUrl,
          evidenceType: 'work',
        },
      });

      if (existingByUrl) {
        this.logger.log(
          `Evidence ${existingByUrl.id} already exists for order ${orderId} with mediaUrl ${dto.mediaUrl}. Returning existing record.`,
        );
        return {
          id: existingByUrl.id,
          orderId: existingByUrl.orderId,
          clientEvidenceId: existingByUrl.clientEvidenceId,
          mediaType: existingByUrl.mediaType,
          mediaUrl: existingByUrl.mediaUrl,
          description: existingByUrl.description,
          createdAt: existingByUrl.createdAt,
        };
      }

      const evidence = await tx.orderEvidence.create({
        data: {
          orderId,
          clientEvidenceId: dto.clientEvidenceId,
          mediaType: dto.mediaType,
          mediaUrl: dto.mediaUrl,
          evidenceType: 'work',
          description: dto.description,
          submittedByUserId: workerUserId,
        },
      });

      this.logger.log(
        `Evidence ${evidence.id} (${evidence.mediaType}) attached to order ${orderId} by worker ${workerUserId}`,
      );

      return {
        id: evidence.id,
        orderId: evidence.orderId,
        clientEvidenceId: evidence.clientEvidenceId,
        mediaType: evidence.mediaType,
        mediaUrl: evidence.mediaUrl,
        description: evidence.description,
        createdAt: evidence.createdAt,
      };
    }).catch(async (error: any) => {
      // A unique violation aborts the PostgreSQL transaction. Read only after rollback.
      if (error?.code === 'P2002' && dto.clientEvidenceId) {
        const duplicate = await this.prisma.orderEvidence.findFirst({
          where: { orderId, clientEvidenceId: dto.clientEvidenceId },
        });
        if (duplicate) {
          this.logger.log(
            `Concurrent duplicate detected for order ${orderId} and clientEvidenceId ${dto.clientEvidenceId}. Returning existing record.`,
          );
          return {
            id: duplicate.id,
            orderId: duplicate.orderId,
            clientEvidenceId: duplicate.clientEvidenceId,
            mediaType: duplicate.mediaType,
            mediaUrl: duplicate.mediaUrl,
            description: duplicate.description,
            createdAt: duplicate.createdAt,
          };
        }
      }
      throw error;
    });
  }

  /**
   * View all proof of work evidences for an order (ORD-10).
   */
  async getEvidences(
    orderId: string,
    userId: string,
    roles: string[] = [],
  ): Promise<OrderEvidenceResponseDto[]> {
    await this.findById(orderId, userId, roles);

    const evidences = await this.prisma.orderEvidence.findMany({
      where: { orderId, evidenceType: { not: 'inspection' } },
      orderBy: { createdAt: 'desc' },
    });

    return evidences.map((e) => ({
      id: e.id,
      orderId: e.orderId,
      clientEvidenceId: e.clientEvidenceId,
      mediaType: e.mediaType,
      mediaUrl: e.mediaUrl,
      description: e.description,
      createdAt: e.createdAt,
    }));
  }

  /**
   * Delete an evidence before finishing the order (ORD-10).
   */
  async deleteEvidence(
    orderId: string,
    evidenceId: string,
    workerUserId: string,
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message:
            'Only the assigned worker can delete evidence for this order',
        });
      }

      if (order.status !== 'in_progress') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Evidence can only be deleted while the order is in 'in_progress' status. Current status is '${order.status}'.`,
        });
      }

      const evidence = await tx.orderEvidence.findFirst({
        where: { id: evidenceId, orderId, evidenceType: 'work' },
      });

      if (!evidence) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EVIDENCE_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EVIDENCE_NOT_FOUND,
        });
      }

      await tx.orderEvidence.delete({
        where: { id: evidenceId },
      });

      this.logger.log(
        `Evidence ${evidenceId} deleted from order ${orderId} by worker ${workerUserId}`,
      );
    });
  }

  /**
   * Worker proposes an upfront extra cost item while the order is in_progress and paid (HG-99).
   */
  async createExtraCost(
    orderId: string,
    workerUserId: string,
    dto: CreateOrderExtraCostDto,
  ): Promise<OrderExtraCostResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.workerUserId !== workerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the assigned worker can create extra costs for this order',
        });
      }

      if (order.status !== 'in_progress') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra costs can only be created while the order is in 'in_progress' status. Current status is '${order.status}'.`,
        });
      }

      if (order.paymentState !== 'paid') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Base order payment must be completed (paid) before creating extra costs.',
        });
      }

      const created = await tx.orderExtraCost.create({
        data: {
          orderId,
          itemName: dto.itemName.trim(),
          amount: new Prisma.Decimal(dto.amount),
          reason: dto.reason.trim(),
          createdByUserId: workerUserId,
          status: 'pending_approval',
          paymentState: 'unpaid',
        },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_CREATED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            extraCostId: created.id,
            customerUserId: order.customerUserId,
            customerId: order.customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            itemName: created.itemName,
            amount: created.amount.toString(),
            currency: 'VND',
            reason: created.reason,
            createdAt: created.createdAt.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Extra cost ${created.id} (${created.amount.toString()} VND) created on order ${orderId} by worker ${workerUserId}`,
      );

      return this.formatExtraCostResponse(created);
    });
  }

  /**
   * List all extra costs on an order for Customer, Worker, or Admin (HG-99).
   */
  async listExtraCosts(
    orderId: string,
    userId: string,
    roles: string[] = [],
  ): Promise<OrderExtraCostResponseDto[]> {
    const order = await this.getOrderOrThrow(orderId);
    const isAdmin = roles.some((r) => r.toLowerCase() === 'admin');
    const isParticipant =
      order.customerUserId === userId || order.workerUserId === userId;

    if (!isAdmin && !isParticipant) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
        message: ORDER_ERROR_MESSAGES.NOT_ORDER_OWNER,
      });
    }

    const rows = await this.prisma.orderExtraCost.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => this.formatExtraCostResponse(row));
  }

  /**
   * Customer approves a pending extra cost item on an in_progress order (HG-99).
   */
  async approveExtraCost(
    orderId: string,
    extraCostId: string,
    customerUserId: string,
  ): Promise<OrderExtraCostResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the ordering customer can approve extra costs',
        });
      }

      if (order.status !== 'in_progress') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra costs can only be approved while the order is 'in_progress'. Current status is '${order.status}'.`,
        });
      }

      const extraCost = await tx.orderExtraCost.findFirst({
        where: { id: extraCostId, orderId },
      });

      if (!extraCost) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const inspection = await tx.orderInspection.findUnique({ where: { orderId } });
        if (inspection?.extraCostId === extraCostId) {
          throw new ConflictException({ code: 'INSPECTION_DECISION_REQUIRED', message: 'Use the inspection decision flow for this extra cost.' });
        }
      }

      if (extraCost.status !== 'pending_approval') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra cost in status '${extraCost.status}' cannot be approved. Status must be 'pending_approval'.`,
        });
      }

      const now = new Date();
      const updatedRes = await tx.orderExtraCost.updateMany({
        where: {
          id: extraCostId,
          orderId,
          status: 'pending_approval',
        },
        data: {
          status: 'approved',
          approvedAt: now,
          version: { increment: 1 },
        },
      });

      if (updatedRes.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Extra cost status changed concurrently and cannot be approved',
        });
      }

      const updated = await tx.orderExtraCost.findUniqueOrThrow({
        where: { id: extraCostId },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_APPROVED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            extraCostId: updated.id,
            customerUserId: order.customerUserId,
            customerId: order.customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            itemName: updated.itemName,
            amount: updated.amount.toString(),
            currency: 'VND',
            reason: updated.reason,
            extraCostVersion: updated.version,
            approvedAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Extra cost ${extraCostId} on order ${orderId} approved by customer ${customerUserId}`,
      );

      return this.formatExtraCostResponse(updated);
    });
  }

  /**
   * Customer rejects a pending extra cost item (HG-99).
   */
  async rejectExtraCost(
    orderId: string,
    extraCostId: string,
    customerUserId: string,
    dto: RejectOrderExtraCostDto = {},
  ): Promise<OrderExtraCostResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.customerUserId !== customerUserId) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: 'Only the ordering customer can reject extra costs',
        });
      }

      const extraCost = await tx.orderExtraCost.findFirst({
        where: { id: extraCostId, orderId },
      });

      if (!extraCost) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const inspection = await tx.orderInspection.findUnique({ where: { orderId } });
        if (inspection?.extraCostId === extraCostId) {
          throw new ConflictException({ code: 'INSPECTION_DECISION_REQUIRED', message: 'Use the inspection decision flow for this extra cost.' });
        }
      }

      if (extraCost.status !== 'pending_approval') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra cost in status '${extraCost.status}' cannot be rejected. Status must be 'pending_approval'.`,
        });
      }

      const now = new Date();
      const rejectionNote = dto.rejectionNote?.trim() || null;
      const updatedRes = await tx.orderExtraCost.updateMany({
        where: {
          id: extraCostId,
          orderId,
          status: 'pending_approval',
        },
        data: {
          status: 'rejected',
          rejectedAt: now,
          rejectionNote,
          version: { increment: 1 },
        },
      });

      if (updatedRes.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Extra cost status changed concurrently and cannot be rejected',
        });
      }

      const updated = await tx.orderExtraCost.findUniqueOrThrow({
        where: { id: extraCostId },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_REJECTED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            extraCostId: updated.id,
            customerUserId: order.customerUserId,
            customerId: order.customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            itemName: updated.itemName,
            amount: updated.amount.toString(),
            currency: 'VND',
            rejectionNote: updated.rejectionNote,
            rejectedAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Extra cost ${extraCostId} on order ${orderId} rejected by customer ${customerUserId}`,
      );

      return this.formatExtraCostResponse(updated);
    });
  }

  /**
   * Customer or Worker cancels an unpaid extra cost item (pending_approval or approved+unpaid/failed)
   * to prevent order execution deadlock if customer lacks wallet funds (HG-99).
   */
  async cancelExtraCost(
    orderId: string,
    extraCostId: string,
    userId: string,
  ): Promise<OrderExtraCostResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      const isParticipant =
        order.customerUserId === userId || order.workerUserId === userId;
      if (!isParticipant) {
        throw new ForbiddenException({
          code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
          message: ORDER_ERROR_MESSAGES.NOT_ORDER_OWNER,
        });
      }

      const extraCost = await tx.orderExtraCost.findFirst({
        where: { id: extraCostId, orderId },
      });

      if (!extraCost) {
        throw new NotFoundException({
          code: ORDER_ERROR_CODES.EXTRA_COST_NOT_FOUND,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_NOT_FOUND,
        });
      }

      if (order.inspectionPolicyVersion != null) {
        const report = await tx.orderInspection.findUnique({ where: { orderId } });
        if (report?.extraCostId === extraCostId) {
          throw new ConflictException({ code: 'INSPECTION_DECISION_REQUIRED', message: 'Use the inspection decision flow for this extra cost.' });
        }
      }

      const activePaymentAttemptId =
        (extraCost as { activePaymentAttemptId?: string | null })
          .activePaymentAttemptId ?? null;

      if (
        extraCost.status === 'approved' &&
        (extraCost.paymentState === 'pending' || activePaymentAttemptId !== null)
      ) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.EXTRA_COST_PAYMENT_IN_PROGRESS,
          message: ORDER_ERROR_MESSAGES.EXTRA_COST_PAYMENT_IN_PROGRESS,
        });
      }

      const canCancel =
        extraCost.status === 'pending_approval' ||
        (extraCost.status === 'approved' &&
          (extraCost.paymentState === 'unpaid' ||
            extraCost.paymentState === 'failed') &&
          activePaymentAttemptId === null);

      if (!canCancel) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Extra cost in status '${extraCost.status}' (paymentState='${extraCost.paymentState}') cannot be cancelled.`,
        });
      }

      const now = new Date();
      const updatedRes = await tx.orderExtraCost.updateMany({
        where: {
          id: extraCostId,
          orderId,
          OR: [
            { status: 'pending_approval' },
            {
              status: 'approved',
              paymentState: { in: ['unpaid', 'failed'] },
              activePaymentAttemptId: null,
            },
          ],
        },
        data: {
          status: 'cancelled',
          cancelledAt: now,
          version: { increment: 1 },
        },
      });

      if (updatedRes.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: 'Extra cost changed concurrently and can no longer be cancelled',
        });
      }

      const updated = await tx.orderExtraCost.findUniqueOrThrow({
        where: { id: extraCostId },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_CANCELLED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            extraCostId: updated.id,
            customerUserId: order.customerUserId,
            customerId: order.customerUserId,
            workerUserId: order.workerUserId,
            workerId: order.workerUserId,
            cancelledByUserId: userId,
            itemName: updated.itemName,
            amount: updated.amount.toString(),
            currency: 'VND',
            extraCostVersion: updated.version,
            cancelledAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Extra cost ${extraCostId} on order ${orderId} cancelled by user ${userId}`,
      );

      return this.formatExtraCostResponse(updated);
    });
  }

  /**
   * Customer or worker can dispute an active order. Only the customer can dispute
   * a completed order within seven days of completion.
   */
  async dispute(
    orderId: string,
    userId: string,
    dto: DisputeOrderDto,
  ): Promise<OrderResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      const now = new Date();
      if (order.inspectionPolicyVersion && (order.status === 'confirmed' || order.status === 'cancelled')) {
        if (order.customerUserId !== userId && (order.status === 'cancelled' || order.workerUserId !== userId)) {
          throw new ForbiddenException({ code: ORDER_ERROR_CODES.NOT_ORDER_OWNER, message: 'Only an eligible participant can dispute inspection.' });
        }
        if (order.status === 'cancelled' && (!order.inspectionResolutionId || order.inspectionDisposition !== 'valid_inspection_fee' ||
            !order.inspectionAppealDeadlineAt || now >= order.inspectionAppealDeadlineAt || order.inspectionAppealResolvedAt ||
            order.settlementClaimState === 'claimed' || order.settlementClaimState === 'settled')) {
          throw new ConflictException({ code: 'INSPECTION_APPEAL_UNAVAILABLE', message: 'The inspection appeal is not available.' });
        }
        if (order.status === 'confirmed') {
          if (order.paymentState !== 'paid') {
            throw new ConflictException({ code: 'INSPECTION_PAYMENT_IN_PROGRESS', message: 'Resolve base payment before opening this dispute.' });
          }
        }
      } else if (order.status === 'completed') {
        if (order.customerUserId !== userId) {
          throw new ForbiddenException({
            code: ORDER_ERROR_CODES.DISPUTE_ONLY_CUSTOMER_AFTER_COMPLETION,
            message:
              ORDER_ERROR_MESSAGES.DISPUTE_ONLY_CUSTOMER_AFTER_COMPLETION,
          });
        }

        if (order.paymentState === 'refunded') {
          throw new ConflictException({
            code: ORDER_ERROR_CODES.ORDER_ALREADY_FULLY_REFUNDED,
            message: ORDER_ERROR_MESSAGES.ORDER_ALREADY_FULLY_REFUNDED,
          });
        }

        if (
          (order as { settlementClaimState?: string }).settlementClaimState ===
          'claimed'
        ) {
          throw new ConflictException({
            code: ORDER_ERROR_CODES.SETTLEMENT_IN_PROGRESS,
            message: ORDER_ERROR_MESSAGES.SETTLEMENT_IN_PROGRESS,
          });
        }

        const completedAtMs = order.completedAt?.getTime();
        if (
          completedAtMs === undefined ||
          !Number.isFinite(completedAtMs) ||
          now.getTime() - completedAtMs > ORDER_CONSTANTS.COMPLAINT_WINDOW_MS
        ) {
          throw new BadRequestException({
            code: ORDER_ERROR_CODES.COMPLAINT_WINDOW_EXPIRED,
            message: ORDER_ERROR_MESSAGES.COMPLAINT_WINDOW_EXPIRED,
          });
        }
      } else if (
        order.status === 'in_progress' ||
        order.status === 'awaiting_customer_confirmation'
      ) {
        if (order.customerUserId !== userId && order.workerUserId !== userId) {
          throw new ForbiddenException({
            code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
            message: 'Only participants in this order can open a dispute',
          });
        }
      } else {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Disputes cannot be opened when the order is '${order.status}'.`,
        });
      }

      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: order.status,
        },
        data: {
          status: 'disputed',
          disputePreviousStatus: order.status,
          disputedAt: now,
          disputeReason: dto.reason,
          disputeCategory: dto.category ?? null,
          ...(order.inspectionPolicyVersion && { disputeResolvedAt: null, disputeResolutionNote: null }),
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Order status changed concurrently and dispute cannot be opened',
        });
      }

      const evidenceUrls = [...new Set(dto.evidenceUrls ?? [])];
      if (evidenceUrls.length > 0) {
        await tx.orderEvidence.createMany({
          data: evidenceUrls.map((mediaUrl) => ({
            orderId,
            mediaUrl,
            mediaType: /(?:\/video\/|\.(?:mp4|mov|webm|m4v)(?:$|[?#]))/i.test(
              mediaUrl,
            )
              ? 'video'
              : 'image',
            evidenceType: 'dispute',
            submittedByUserId: userId,
          })),
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: order.status,
          toStatus: 'disputed',
          changedByUserId: userId,
          reason: dto.reason,
        },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_DISPUTED,
          eventVersion: 1,
          payload: {
            orderId,
            orderCode: order.orderCode,
            customerUserId: order.customerUserId,
            workerUserId: order.workerUserId,
            disputedByUserId: userId,
            reason: dto.reason,
            disputeReason: dto.reason,
            category: dto.category ?? null,
            evidences: evidenceUrls,
            disputePreviousStatus: order.status,
            completedAt: order.completedAt?.toISOString() ?? null,
            disputedAt: now.toISOString(),
          },
        },
        tx,
      );

      await this.emitOrderStatusChangedEvent(
        tx,
        order,
        order.status,
        'disputed',
        {
          reason: dto.reason,
          disputeReason: dto.reason,
          disputedAt: now.toISOString(),
        },
      );

      this.logger.log(`Order ${orderId} moved to disputed by user ${userId}`);
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  /**
   * Admin resolves an active dispute (ORD-08).
   * Actions:
   * - resume_previous_state: Return to state before dispute.
   * - cancel: Cancel the order.
   * - complete: Complete the order and emit exactly 1 'order.completed' event to Payment Service.
   */
  async resolveCompletedDispute(
    orderId: string,
    adminUserId: string,
    dto: ResolveDisputeDto,
    roles: string[] = [],
  ): Promise<
    OrderResponseDto & {
      resolutionId: string;
      state: string;
      refundAmountVnd: string | null;
    }
  > {
    const { action, key, note } = this.validateCompletedDisputeInput(dto, roles);
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          orderId,
          adminUserId,
          action,
          note,
          requestedAmount: dto.refundAmountVnd ?? null,
        }),
      )
      .digest('hex');

    const previous = await this.findIdempotentDisputeResolution(orderId, key, hash);
    if (previous) return previous;

    const snapshot = await this.getOrderOrThrow(orderId);
    if (
      snapshot.status !== 'disputed' ||
      snapshot.disputePreviousStatus !== 'completed' ||
      !snapshot.disputedAt
    ) {
      throw new ConflictException({
        code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        message: 'Only a post-completion dispute can use this action',
      });
    }
    if (action === 'refund' && snapshot.customerUserId === adminUserId) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.REFUND_SELF_APPROVAL_FORBIDDEN,
        message: ORDER_ERROR_MESSAGES.REFUND_SELF_APPROVAL_FORBIDDEN,
      });
    }

    let verifiedSupersededResolutionId: string | null = null;
    const preTxActiveResolution =
      await this.prisma.orderDisputeResolution.findFirst({
        where: {
          orderId,
          disputedAt: snapshot.disputedAt,
          state: { not: 'superseded' },
        },
      });
    if (preTxActiveResolution) {
      if (preTxActiveResolution.state !== 'needs_review') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.DISPUTE_ALREADY_DECIDED,
          message: ORDER_ERROR_MESSAGES.DISPUTE_ALREADY_DECIDED,
        });
      }
      if (preTxActiveResolution.action === 'refund') {
        if (!this.paymentRefundClient) {
          throw new ServiceUnavailableException(
            'Payment refundability client is unavailable',
          );
        }
        const cancelCheck =
          await this.paymentRefundClient.cancelDisputeRefundForOverride(
            preTxActiveResolution.id,
            {
              orderId,
              adminUserId,
              reason: note,
            },
          );
        if (!cancelCheck.safeToOverride) {
          const code =
            cancelCheck.outcome === 'already_completed'
              ? ORDER_ERROR_CODES.DISPUTE_REFUND_ALREADY_COMPLETED
              : ORDER_ERROR_CODES.DISPUTE_REFUND_CANCELLATION_UNSAFE;
          throw new ConflictException({
            code,
            message: ORDER_ERROR_MESSAGES[code],
          });
        }
        verifiedSupersededResolutionId = preTxActiveResolution.id;
      }
    }

    const { paymentId, refundAmount } =
      action === 'refund'
        ? await this.preflightRefundEligibility(orderId, dto.refundAmountVnd)
        : { paymentId: null, refundAmount: null };

    try {
      return await this.prisma.$transaction((tx) =>
        this.commitCompletedDisputeTx(tx, {
          orderId,
          adminUserId,
          action,
          key,
          note,
          hash,
          paymentId,
          refundAmount,
          verifiedSupersededResolutionId,
        }),
      );
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const duplicate = await this.findIdempotentDisputeResolution(
          orderId,
          key,
          hash,
        );
        if (duplicate) return duplicate;
        throw new ConflictException({
          code: ORDER_ERROR_CODES.DISPUTE_ALREADY_DECIDED,
          message: ORDER_ERROR_MESSAGES.DISPUTE_ALREADY_DECIDED,
        });
      }
      throw error;
    }
  }

  private validateCompletedDisputeInput(
    dto: ResolveDisputeDto,
    roles: string[],
  ): { action: Hg82ResolutionAction; key: string; note: string } {
    if (!roles.some((role) => role.toLowerCase() === 'admin')) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.FORBIDDEN_ROLE,
        message: ORDER_ERROR_MESSAGES.FORBIDDEN_ROLE,
      });
    }
    if (!['dismiss', 'rework', 'refund'].includes(dto.action)) {
      throw new BadRequestException({
        code: ORDER_ERROR_CODES.LEGACY_ACTION_NOT_ALLOWED_AFTER_COMPLETION,
        message: ORDER_ERROR_MESSAGES.LEGACY_ACTION_NOT_ALLOWED_AFTER_COMPLETION,
      });
    }
    const key = dto.idempotencyKey?.trim();
    const note = dto.resolutionNote?.trim();
    if (
      !key ||
      key.length > ORDER_CONSTANTS.MAX_IDEMPOTENCY_KEY_LENGTH ||
      !note ||
      note.length < ORDER_CONSTANTS.MIN_RESOLUTION_NOTE_LENGTH ||
      note.length > ORDER_CONSTANTS.MAX_RESOLUTION_NOTE_LENGTH ||
      (dto.action !== 'refund' && dto.refundAmountVnd !== undefined)
    ) {
      throw new BadRequestException({
        code: ORDER_ERROR_CODES.RESOLUTION_REASON_REQUIRED,
        message:
          'A valid note and idempotency key are required; amount is refund-only',
      });
    }
    if (
      dto.refundAmountVnd !== undefined &&
      !/^[1-9]\d{0,18}$/.test(dto.refundAmountVnd)
    ) {
      throw new BadRequestException({
        code: ORDER_ERROR_CODES.REFUND_AMOUNT_EXCEEDS_REFUNDABLE,
        message: 'Refund amount must be an exact positive whole VND string',
      });
    }
    return { action: dto.action as Hg82ResolutionAction, key, note };
  }

  private async findIdempotentDisputeResolution(
    orderId: string,
    key: string,
    hash: string,
    tx?: Prisma.TransactionClient,
  ): Promise<
    | (OrderResponseDto & {
        resolutionId: string;
        state: string;
        refundAmountVnd: string | null;
      })
    | null
  > {
    const client = tx ?? this.prisma;
    const existing = await client.orderDisputeResolution.findUnique({
      where: { idempotencyKey: key },
    });
    if (!existing) return null;
    if (existing.orderId !== orderId || existing.requestHash !== hash) {
      throw new ConflictException({
        code: ORDER_ERROR_CODES.DISPUTE_ALREADY_DECIDED,
        message: ORDER_ERROR_MESSAGES.DISPUTE_ALREADY_DECIDED,
      });
    }
    const current = await client.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    return {
      ...this.formatOrderResponse(current),
      resolutionId: existing.id,
      state: existing.state,
      refundAmountVnd: existing.refundAmountVnd?.toString() ?? null,
    };
  }

  private async preflightRefundEligibility(
    orderId: string,
    requestedAmount?: string,
  ): Promise<{ paymentId: string; refundAmount: bigint }> {
    if (!this.paymentRefundClient) {
      throw new ServiceUnavailableException(
        'Payment refundability client is unavailable',
      );
    }
    const eligibility = await this.paymentRefundClient.byOrder(orderId);
    if (
      !eligibility.paymentId ||
      !['succeeded', 'partially_refunded'].includes(eligibility.status) ||
      eligibility.refundableAmountVnd <= 0n
    ) {
      throw new ConflictException({
        code: ORDER_ERROR_CODES.PAYMENT_NOT_REFUNDABLE,
        message: ORDER_ERROR_MESSAGES.PAYMENT_NOT_REFUNDABLE,
      });
    }
    const refundAmount =
      requestedAmount === undefined
        ? eligibility.refundableAmountVnd
        : BigInt(requestedAmount);
    if (refundAmount > eligibility.refundableAmountVnd) {
      throw new BadRequestException({
        code: ORDER_ERROR_CODES.REFUND_AMOUNT_EXCEEDS_REFUNDABLE,
        message: ORDER_ERROR_MESSAGES.REFUND_AMOUNT_EXCEEDS_REFUNDABLE,
      });
    }
    return { paymentId: eligibility.paymentId, refundAmount };
  }

  private async commitCompletedDisputeTx(
    tx: Prisma.TransactionClient,
    params: {
      orderId: string;
      adminUserId: string;
      action: Hg82ResolutionAction;
      key: string;
      note: string;
      hash: string;
      paymentId: string | null;
      refundAmount: bigint | null;
      verifiedSupersededResolutionId: string | null;
    },
  ): Promise<
    OrderResponseDto & {
      resolutionId: string;
      state: string;
      refundAmountVnd: string | null;
    }
  > {
    const {
      orderId,
      adminUserId,
      action,
      key,
      note,
      hash,
      paymentId,
      refundAmount,
      verifiedSupersededResolutionId,
    } = params;
    const order = await this.lockAndGetOrderOrThrow(orderId, tx);

    const existing = await this.findIdempotentDisputeResolution(
      orderId,
      key,
      hash,
      tx,
    );
    if (existing) return existing;

    const activeResolution = order.disputedAt
      ? await tx.orderDisputeResolution.findFirst({
          where: {
            orderId,
            disputedAt: order.disputedAt,
            state: { not: 'superseded' },
          },
        })
      : null;
    if (activeResolution) {
      if (activeResolution.state !== 'needs_review') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.DISPUTE_ALREADY_DECIDED,
          message: ORDER_ERROR_MESSAGES.DISPUTE_ALREADY_DECIDED,
        });
      }
      if (
        activeResolution.action === 'refund' &&
        activeResolution.id !== verifiedSupersededResolutionId
      ) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.DISPUTE_REFUND_CANCELLATION_UNSAFE,
          message: ORDER_ERROR_MESSAGES.DISPUTE_REFUND_CANCELLATION_UNSAFE,
        });
      }
      await tx.orderDisputeResolution.update({
        where: { id: activeResolution.id },
        data: { state: 'superseded' },
      });
    }

    if (
      order.status !== 'disputed' ||
      order.disputePreviousStatus !== 'completed' ||
      !order.disputedAt
    ) {
      throw new ConflictException({
        code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        message: 'Only a post-completion dispute can use this action',
      });
    }

    const now = new Date();
    const state = action === 'refund' ? 'refund_pending' : 'completed';
    const resolution = await tx.orderDisputeResolution.create({
      data: {
        orderId,
        disputedAt: order.disputedAt,
        idempotencyKey: key,
        requestHash: hash,
        adminUserId,
        action,
        resolutionNote: note,
        state,
        refundAmountVnd: refundAmount,
        paymentId,
        previousCompletedAt: order.completedAt,
        previousWorkerFinishedAt: order.workerFinishedAt,
        decidedAt: now,
        resolvedAt: action === 'refund' ? null : now,
      },
    });

    const nextStatus =
      action === 'dismiss'
        ? 'completed'
        : action === 'rework'
          ? 'in_progress'
          : 'disputed';
    const updated = await tx.order.updateMany({
      where: { id: orderId, status: 'disputed', version: order.version },
      data: {
        status: nextStatus,
        version: { increment: 1 },
        disputeResolutionNote: note,
        ...(action === 'refund' ? {} : { disputeResolvedAt: now }),
        ...(action === 'rework'
          ? {
              firstCompletedAt: order.firstCompletedAt ?? order.completedAt,
              completedAt: null,
              workerFinishedAt: null,
            }
          : {}),
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException({
        code: ORDER_ERROR_CODES.DISPUTE_ALREADY_DECIDED,
        message: ORDER_ERROR_MESSAGES.DISPUTE_ALREADY_DECIDED,
      });
    }

    const payload = {
      resolutionId: resolution.id,
      orderId,
      orderCode: order.orderCode,
      disputedAt: order.disputedAt.toISOString(),
      adminUserId,
      action,
      resolutionNote: note,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      paymentId,
      refundAmountVnd: refundAmount?.toString() ?? null,
      decidedAt: now.toISOString(),
    };
    await this.outboxRepo.createEvent(
      {
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
        aggregateId: orderId,
        eventType: ORDER_CONSTANTS.EVENT_ORDER_DISPUTE_DECISION_RECORDED,
        payload,
      },
      tx,
    );

    if (action !== 'refund') {
      await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'disputed',
          toStatus: nextStatus,
          changedByUserId: adminUserId,
          reason: note,
        },
      });
      await this.emitOrderStatusChangedEvent(tx, order, 'disputed', nextStatus, {
        resolutionId: resolution.id,
        resolution: action,
        reason: note,
      });
      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
          aggregateId: orderId,
          eventType: ORDER_CONSTANTS.EVENT_ORDER_DISPUTE_RESOLVED,
          payload: {
            ...payload,
            resolvedStatus: nextStatus,
            resolvedAt: now.toISOString(),
          },
        },
        tx,
      );
    }

    const current = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    return {
      ...this.formatOrderResponse(current),
      resolutionId: resolution.id,
      state,
      refundAmountVnd: refundAmount?.toString() ?? null,
    };
  }

  async resolveDispute(
    orderId: string,
    adminUserId: string,
    dto: ResolveDisputeDto,
    roles: string[] = [],
  ): Promise<OrderResponseDto> {
    if (!roles.some((r) => r.toLowerCase() === 'admin')) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.FORBIDDEN_ROLE,
        message: 'Only administrators can resolve order disputes',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const order = await this.lockAndGetOrderOrThrow(orderId, tx);

      if (order.status !== 'disputed') {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message: `Only orders in 'disputed' status can be resolved. Current status is '${order.status}'.`,
        });
      }

      if (order.disputePreviousStatus === 'completed') {
        throw new BadRequestException({ code: ORDER_ERROR_CODES.LEGACY_ACTION_NOT_ALLOWED_AFTER_COMPLETION, message: ORDER_ERROR_MESSAGES.LEGACY_ACTION_NOT_ALLOWED_AFTER_COMPLETION });
      }

      if (order.inspectionPolicyVersion && ['confirmed', 'cancelled'].includes(order.disputePreviousStatus ?? '')) {
        return this.resolveInspectionDisputeTx(tx, order, adminUserId, dto);
      }
      const now = new Date();
      let nextStatus: OrderStatus = order.disputePreviousStatus ?? 'in_progress';
      const orderUpdateData: Prisma.OrderUpdateInput = {
        disputeResolvedAt: now,
        disputeResolutionNote: dto.resolutionNote,
      };

      if (dto.action === 'resume_previous_state') {
        nextStatus = order.disputePreviousStatus ?? 'in_progress';
        orderUpdateData.status = nextStatus;

        await this.emitOrderStatusChangedEvent(
          tx,
          order,
          'disputed',
          nextStatus,
          {
            reason: dto.resolutionNote,
            resolutionNote: dto.resolutionNote,
            resolution: dto.action,
            resolvedAt: now.toISOString(),
          },
        );
      } else if (dto.action === 'cancel') {
        if (order.firstCompletedAt) {
          throw new BadRequestException({
            code: ORDER_ERROR_CODES.LEGACY_ACTION_NOT_ALLOWED_AFTER_COMPLETION,
            message:
              'Cannot cancel a warranty order that was already completed and settled. Complete or resolve via refund flow instead.',
          });
        }
        nextStatus = 'cancelled';
        orderUpdateData.status = nextStatus;
        orderUpdateData.cancelledAt = now;
        orderUpdateData.cancelReason = dto.resolutionNote;

        await this.outboxRepo.createEvent(
          {
            aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
            aggregateId: orderId,
            eventType: ORDER_CONSTANTS.EVENT_ORDER_CANCELLED,
            eventVersion: 1,
            payload: {
              orderId,
              orderCode: order.orderCode,
              customerUserId: order.customerUserId,
              customerId: order.customerUserId,
              workerUserId: order.workerUserId,
              workerId: order.workerUserId,
              paymentState: order.paymentState,
              cancelledByUserId: adminUserId,
              cancelReason: dto.resolutionNote,
              cancelledAt: now.toISOString(),
            },
          },
          tx,
        );

        await this.emitOrderStatusChangedEvent(
          tx,
          order,
          'disputed',
          'cancelled',
          {
            reason: dto.resolutionNote,
            resolutionNote: dto.resolutionNote,
            resolution: dto.action,
            resolvedAt: now.toISOString(),
          },
        );
      } else if (dto.action === 'complete') {
        const isWarrantyCompletion = Boolean(order.firstCompletedAt);
        nextStatus = 'completed';
        orderUpdateData.status = nextStatus;
        orderUpdateData.completedAt = now;
        if (!order.firstCompletedAt) orderUpdateData.firstCompletedAt = now;

        const disputeCompletionAmounts =
          this.computeOrderFinancialStrings(order);

        // Warranty completion emits order.warranty.completed to avoid reopening Payment settlement
        await this.outboxRepo.createEvent(
          {
            aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
            aggregateId: orderId,
            eventType: isWarrantyCompletion
              ? ORDER_CONSTANTS.EVENT_ORDER_WARRANTY_COMPLETED
              : ORDER_CONSTANTS.EVENT_ORDER_COMPLETED,
            eventVersion: 1,
            payload: {
              orderId,
              orderCode: order.orderCode,
              customerUserId: order.customerUserId,
              customerId: order.customerUserId,
              workerUserId: order.workerUserId,
              workerId: order.workerUserId,
              serviceId: order.serviceId,
              agreedPrice: disputeCompletionAmounts.agreedPrice,
              extraCostsTotal: disputeCompletionAmounts.extraCostsTotal,
              finalTotalAmount: disputeCompletionAmounts.finalTotalAmount,
              currency: 'VND',
              completedAt: now.toISOString(),
              ...(isWarrantyCompletion
                ? { firstCompletedAt: order.firstCompletedAt!.toISOString() }
                : {}),
            },
          },
          tx,
        );

        await this.emitOrderStatusChangedEvent(
          tx,
          order,
          'disputed',
          'completed',
          {
            reason: dto.resolutionNote,
            resolutionNote: dto.resolutionNote,
            resolution: dto.action,
            resolvedAt: now.toISOString(),
          },
        );
      }

      const updateResult = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'disputed',
        },
        data: {
          ...orderUpdateData,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException({
          code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          message:
            'Dispute was already resolved or order status changed concurrently',
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });

      const history = await tx.orderStatusHistory.create({
        data: {
          orderId,
          fromStatus: 'disputed',
          toStatus: nextStatus,
          changedByUserId: adminUserId,
          reason: dto.resolutionNote,
        },
      });

      this.logger.log(
        `Order ${orderId} dispute resolved by Admin ${adminUserId} with action: ${dto.action}`,
      );
      return this.formatOrderResponse({
        ...updatedOrder,
        statusHistory: [history],
      });
    });
  }

  private async resolveInspectionDisputeTx(tx: Prisma.TransactionClient, order: Order, adminId: string, dto: ResolveDisputeDto): Promise<OrderResponseDto> {
    const now = new Date();
    const report = await tx.orderInspection.findUnique({ where: { orderId: order.id } });
    const isAppeal = order.disputePreviousStatus === 'cancelled';
    if (dto.action === 'cancel') {
      if ((dto.inspectionDisposition !== 'valid_inspection_fee' && dto.inspectionDisposition !== 'no_inspection_fee') || (dto.inspectionDisposition === 'valid_inspection_fee' && !report)) {
        throw new BadRequestException({ code: 'INSPECTION_DISPOSITION_REQUIRED', message: 'Specify the verified inspection outcome.' });
      }
      if (!isAppeal) return this.cancelInspectionTx(tx, order, { disposition: dto.inspectionDisposition,
        cause: 'admin_dispute', actorId: adminId, note: dto.resolutionNote, report, now });
      if (!order.inspectionResolutionId || !order.inspectionAppealDeadlineAt || order.inspectionAppealResolvedAt) {
        throw new ConflictException({ code: 'INSPECTION_APPEAL_UNAVAILABLE', message: 'Inspection appeal has already been resolved.' });
      }
    } else if (dto.action !== 'resume_previous_state' || isAppeal) {
      throw new ConflictException({ code: 'INSPECTION_RESOLUTION_REQUIRED', message: 'Cannot complete or reopen a cancelled inspection order.' });
    }
    const status = isAppeal ? 'cancelled' : 'confirmed';
    const updated = await tx.order.updateMany({ where: { id: order.id, status: 'disputed' }, data: {
      status, disputeResolvedAt: now, disputeResolutionNote: dto.resolutionNote, version: { increment: 1 },
      ...(isAppeal && { inspectionDisposition: dto.inspectionDisposition, inspectionAppealResolvedAt: now }),
    } });
    if (!updated.count) throw new ConflictException('Dispute changed concurrently');
    if (!isAppeal && report && !report.decisionId) {
      await tx.orderInspection.update({ where: { id: report.id }, data: { decisionResumedAt: now } });
    }
    const history = await tx.orderStatusHistory.create({ data: {
      orderId: order.id, fromStatus: 'disputed', toStatus: status, changedByUserId: adminId, reason: dto.resolutionNote,
    } });
    if (isAppeal) {
      await this.outboxRepo.createEvent({
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER, aggregateId: order.id,
        eventType: EVENT_PATTERNS.ORDER_INSPECTION_RESOLUTION_UPDATED, eventVersion: 1,
        payload: { orderId: order.id, decisionId: order.inspectionResolutionId!, customerUserId: order.customerUserId,
          workerUserId: order.workerUserId, inspectionDisposition: dto.inspectionDisposition!,
          inspectionFeeSnapshot: order.inspectionFeeSnapshot!.toString(), occurredAt: now.toISOString() },
      }, tx);
    }
    await this.emitOrderStatusChangedEvent(tx, order, 'disputed', status, { reason: dto.resolutionNote, resolution: dto.action, resolvedAt: now.toISOString(), ...(isAppeal && { resolutionId: order.inspectionResolutionId }) });
    const resolved = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
    return this.formatOrderResponse({ ...resolved, statusHistory: [history] });
  }

  /**
   * Find single order by ID with authorization check.
   */
  async findById(
    orderId: string,
    userId: string,
    roles: string[] = [],
  ): Promise<OrderResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        statusHistory: {
          orderBy: { createdAt: 'asc' },
        },
        inspection: { include: { photos: { orderBy: { createdAt: 'asc' } }, extraCost: true } },
        evidences: {
          where: { evidenceType: { not: 'inspection' } },
          orderBy: { createdAt: 'desc' },
        },
        extraCosts: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!order) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
      });
    }

    const isAdmin = roles.includes('Admin');
    const isParticipant =
      order.customerUserId === userId || order.workerUserId === userId;

    if (!isAdmin && !isParticipant) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.NOT_ORDER_OWNER,
        message: ORDER_ERROR_MESSAGES.NOT_ORDER_OWNER,
      });
    }

    return this.formatOrderResponse(order);
  }

  /**
   * List paginated orders for the current user.
   */
  async findAll(userId: string, query: QueryOrderDto, roles: string[] = []) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    const isAdmin = roles.includes('Admin');
    const where: Prisma.OrderWhereInput = {};

    if (!isAdmin) {
      if (query.role === 'customer') {
        where.customerUserId = userId;
      } else if (query.role === 'worker') {
        where.workerUserId = userId;
      } else {
        where.OR = [{ customerUserId: userId }, { workerUserId: userId }];
      }
    } else if (query.role === 'customer') {
      where.customerUserId = userId;
    } else if (query.role === 'worker') {
      where.workerUserId = userId;
    }

    const findStatusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.status),
    );
    if (findStatusFilter) {
      where.status = findStatusFilter as Prisma.OrderWhereInput['status'];
    }

    const findPaymentStateFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.paymentState),
    );
    if (findPaymentStateFilter) {
      where.paymentState =
        findPaymentStateFilter as Prisma.OrderWhereInput['paymentState'];
    }

    if (typeof query.search === 'string' && query.search.trim().length > 0) {
      const keyword = query.search.trim();
      const searchConditions: Prisma.OrderWhereInput[] = [
        { orderCode: { contains: keyword, mode: 'insensitive' } },
        { addressText: { contains: keyword, mode: 'insensitive' } },
        { agreedScope: { contains: keyword, mode: 'insensitive' } },
      ];
      if (where.OR) {
        where.AND = [
          { OR: where.OR },
          { OR: searchConditions },
        ];
        delete where.OR;
      } else {
        where.AND = [{ OR: searchConditions }];
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          statusHistory: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      items: items.map((item) => this.formatOrderResponse(item)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * Retrieves high-level order summary statistics for customer or worker.
   */
  async getOrderSummary(
    userId: string,
    role?: 'customer' | 'worker',
    roles: string[] = [],
  ) {
    const isAdmin = roles.includes('Admin');
    const whereRole: Prisma.OrderWhereInput = {};

    if (!isAdmin) {
      if (role === 'customer') {
        whereRole.customerUserId = userId;
      } else if (role === 'worker') {
        whereRole.workerUserId = userId;
      } else {
        whereRole.OR = [{ customerUserId: userId }, { workerUserId: userId }];
      }
    } else if (role === 'customer') {
      whereRole.customerUserId = userId;
    } else if (role === 'worker') {
      whereRole.workerUserId = userId;
    }

    const [completedAgg, cancelledCount, serviceCountRows, serviceRevenueRows] =
      await Promise.all([
        this.prisma.order.aggregate({
          where: { AND: [whereRole, { status: 'completed' }] },
          _count: { id: true },
          _sum: { agreedPrice: true, extraCostsTotal: true },
        }),
        this.prisma.order.count({
          where: { AND: [whereRole, { status: 'cancelled' }] },
        }),
        this.prisma.order.groupBy({
          by: ['serviceId'],
          where: whereRole,
          _count: { id: true },
        }),
        this.prisma.order.groupBy({
          by: ['serviceId'],
          where: {
            AND: [
              whereRole,
              { OR: [{ status: 'completed' }, { paymentState: 'paid' }] },
            ],
          },
          _sum: { agreedPrice: true, extraCostsTotal: true },
        }),
      ]);

    const revenueByServiceId = new Map<string, number>();
    let totalServiceRevenue = 0;
    for (const row of serviceRevenueRows) {
      const rev =
        Number(row._sum.agreedPrice || 0) +
        Number(row._sum.extraCostsTotal || 0);
      revenueByServiceId.set(row.serviceId, rev);
      totalServiceRevenue += rev;
    }

    const serviceStatsMap = new Map<
      string,
      { serviceId: string; orderCount: number; revenue: number }
    >();
    for (const row of serviceCountRows) {
      serviceStatsMap.set(row.serviceId, {
        serviceId: row.serviceId,
        orderCount: row._count.id ?? 0,
        revenue: revenueByServiceId.get(row.serviceId) ?? 0,
      });
    }
    for (const [serviceId, revenue] of revenueByServiceId.entries()) {
      if (!serviceStatsMap.has(serviceId)) {
        serviceStatsMap.set(serviceId, {
          serviceId,
          orderCount: 0,
          revenue,
        });
      }
    }

    return {
      completedCount: completedAgg._count.id ?? 0,
      cancelledCount: cancelledCount ?? 0,
      totalCompletedAmount:
        Number(completedAgg._sum.agreedPrice || 0) +
        Number(completedAgg._sum.extraCostsTotal || 0),
      totalServiceRevenue,
      byService: Array.from(serviceStatsMap.values()),
    };
  }

  /**
   * Admin global order query with advanced filters.
   */
  async adminFindAll(query: AdminQueryOrderDto, roles: string[] = ['Admin']) {
    const isAdmin = roles.some((r) => r.toLowerCase() === 'admin');
    if (!isAdmin) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.FORBIDDEN_ROLE,
        message: 'Only administrators can query all orders',
      });
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    const where: Prisma.OrderWhereInput = {};

    if (query.customerUserId) {
      where.customerUserId = query.customerUserId;
    }

    if (query.workerUserId) {
      where.workerUserId = query.workerUserId;
    }

    const adminStatusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.status),
    );
    if (adminStatusFilter) {
      where.status = adminStatusFilter as Prisma.OrderWhereInput['status'];
    }

    const adminPaymentStateFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.paymentState),
    );
    if (adminPaymentStateFilter) {
      where.paymentState =
        adminPaymentStateFilter as Prisma.OrderWhereInput['paymentState'];
    }

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          inspection: { include: { photos: true, extraCost: true } },
          statusHistory: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      items: items.map((item) => this.formatOrderResponse(item)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /** Paginated queue of active disputes for administrators. */
  async adminFindDisputes(
    query: AdminQueryDisputesDto,
    roles: string[] = [],
  ): Promise<AdminDisputeListResponseDto> {
    if (!roles.some((role) => role.toLowerCase() === 'admin')) {
      throw new ForbiddenException({
        code: ORDER_ERROR_CODES.FORBIDDEN_ROLE,
        message: 'Only administrators can access dispute queue',
      });
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const sortBy = query.sortBy ?? DisputeSortBy.DISPUTED_AT;
    const sortOrder = query.sortOrder ?? SortOrder.DESC;
    const from = query.disputedFrom ? new Date(query.disputedFrom) : undefined;
    const to = query.disputedTo ? new Date(query.disputedTo) : undefined;
    if (
      (from && !Number.isFinite(from.getTime())) ||
      (to && !Number.isFinite(to.getTime())) ||
      (from && to && from > to)
    ) {
      throw new BadRequestException('Invalid dispute date range');
    }

    const where: Prisma.OrderWhereInput = { status: 'disputed' };
    const previousStatusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.previousStatus),
    );
    if (previousStatusFilter) {
      where.disputePreviousStatus =
        previousStatusFilter as Prisma.OrderWhereInput['disputePreviousStatus'];
    }
    if (from || to) {
      where.disputedAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }
    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { orderCode: { contains: search, mode: 'insensitive' } },
        { disputeReason: { contains: search, mode: 'insensitive' } },
      ];
    }

    const sortFields: Record<DisputeSortBy, Prisma.OrderOrderByWithRelationInput> = {
      [DisputeSortBy.DISPUTED_AT]: { disputedAt: sortOrder },
      [DisputeSortBy.COMPLETED_AT]: { completedAt: sortOrder },
      [DisputeSortBy.CREATED_AT]: { createdAt: sortOrder },
      [DisputeSortBy.AGREED_PRICE]: { agreedPrice: sortOrder },
    };
    const [total, orders] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: {
          inspection: { include: { photos: true, extraCost: true } },
          evidences: {
            where: { evidenceType: 'dispute' },
            orderBy: { createdAt: 'desc' },
          },
        },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [sortFields[sortBy], { id: 'asc' }],
      }),
    ]);

    const currentDisputes = orders.filter((order) => order.disputedAt).map((order) => ({
      orderId: order.id, disputedAt: order.disputedAt!,
    }));
    const resolutions = currentDisputes.length && this.prisma.orderDisputeResolution?.findMany
      ? await this.prisma.orderDisputeResolution.findMany({
        where: { state: { not: 'superseded' }, OR: currentDisputes },
        orderBy: { decidedAt: 'asc' },
      })
      : [];
    const resolutionByDispute = new Map(
      resolutions
        .filter((row) => row.state !== 'superseded')
        .map((row) => [`${row.orderId}:${row.disputedAt.toISOString()}`, row]),
    );

    return {
      items: orders.map((order) => ({
        orderId: order.id,
        orderCode: order.orderCode,
        status: order.status,
        disputePreviousStatus: order.disputePreviousStatus,
        ...(order.inspectionPolicyVersion && {
          inspectionFeeSnapshot: order.inspectionFeeSnapshot?.toString() ?? null,
          inspectionPolicyVersion: order.inspectionPolicyVersion,
          inspection: order.inspection ? this.formatInspection(order.inspection) : null,
          inspectionDisposition: order.inspectionDisposition,
          inspectionResolutionId: order.inspectionResolutionId,
          inspectionAppealDeadlineAt: order.inspectionAppealDeadlineAt,
        }),
        customerUserId: order.customerUserId,
        workerUserId: order.workerUserId,
        customer: { id: order.customerUserId },
        worker: { id: order.workerUserId },
        serviceId: order.serviceId,
        agreedPrice: order.agreedPrice.toString(),
        currency: 'VND',
        disputeReason: order.disputeReason,
        disputeCategory: order.disputeCategory ?? null,
        disputedAt: order.disputedAt,
        completedAt: order.completedAt,
        resolution: (() => {
          const row = order.disputedAt ? resolutionByDispute.get(`${order.id}:${order.disputedAt.toISOString()}`) : undefined;
          return row ? {
            resolutionId: row.id, action: row.action, state: row.state,
            refundAmountVnd: row.refundAmountVnd?.toString() ?? null, decidedAt: row.decidedAt,
            failureCode: row.failureCode
          } : null;
        })(),
        evidences: order.evidences.map((evidence) => ({
          id: evidence.id,
          mediaUrl: evidence.mediaUrl,
          mediaType: evidence.mediaType,
          submittedByUserId: evidence.submittedByUserId,
          createdAt: evidence.createdAt,
        })),
        createdAt: order.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async adminFindDisputeResolution(resolutionId: string, roles: string[] = []) {
    if (!roles.some((role) => role.toLowerCase() === 'admin')) {
      throw new ForbiddenException({ code: ORDER_ERROR_CODES.FORBIDDEN_ROLE, message: ORDER_ERROR_MESSAGES.FORBIDDEN_ROLE });
    }
    const row = await this.prisma.orderDisputeResolution.findUnique({ where: { id: resolutionId } });
    if (!row) throw new NotFoundException('Dispute resolution not found');
    return {
      resolutionId: row.id, orderId: row.orderId, disputedAt: row.disputedAt,
      action: row.action, state: row.state, refundAmountVnd: row.refundAmountVnd?.toString() ?? null,
      paymentId: row.paymentId, refundId: row.refundId, failureCode: row.failureCode,
      decidedAt: row.decidedAt, resolvedAt: row.resolvedAt
    };
  }

  /**
   * Get status timeline history for an order.
   */
  async getStatusHistory(
    orderId: string,
    userId: string,
    roles: string[] = [],
  ): Promise<OrderStatusHistoryItemDto[]> {
    await this.findById(orderId, userId, roles);

    const history = await this.prisma.orderStatusHistory.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    });

    return history.map((item) => ({
      id: item.id,
      fromStatus: item.fromStatus,
      toStatus: item.toStatus,
      changedByUserId: item.changedByUserId,
      reason: item.reason,
      createdAt: item.createdAt,
    }));
  }

  /**
   * Internal helper to load an order or throw 404.
   */
  private async getOrderOrThrow(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
      });
    }

    return order;
  }

  /**
   * Internal helper to lock an order row (SELECT FOR UPDATE) and retrieve it within a transaction.
   */
  private async lockAndGetOrderOrThrow(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<Prisma.OrderGetPayload<Record<string, never>>> {
    if (typeof tx.$queryRaw === 'function') {
      try {
        await tx.$queryRaw`
          SELECT id FROM order_service.orders
          WHERE id = ${orderId}::uuid
          FOR UPDATE
        `;
      } catch {
        // Non-blocking in mock environments
      }
    }

    const order = await tx.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException({
        code: ORDER_ERROR_CODES.ORDER_NOT_FOUND,
        message: ORDER_ERROR_MESSAGES.ORDER_NOT_FOUND,
      });
    }

    return order;
  }

  private computeOrderFinancialStrings(order: any): {
    agreedPrice: string;
    extraCostsTotal: string;
    finalTotalAmount: string;
  } {
    const agreedStr =
      typeof order.agreedPrice?.toString === 'function'
        ? order.agreedPrice.toString()
        : String(order.agreedPrice ?? '0');
    const extraRaw = order.extraCostsTotal;
    const extraDec =
      extraRaw instanceof Prisma.Decimal
        ? extraRaw
        : extraRaw === null || extraRaw === undefined
          ? new Prisma.Decimal(0)
          : new Prisma.Decimal(
              typeof extraRaw.toString === 'function'
                ? extraRaw.toString()
                : String(extraRaw),
            );
    const agreedDec =
      order.agreedPrice instanceof Prisma.Decimal
        ? order.agreedPrice
        : new Prisma.Decimal(agreedStr);
    return {
      agreedPrice: agreedStr,
      extraCostsTotal: extraDec.toString(),
      finalTotalAmount: agreedDec.plus(extraDec).toString(),
    };
  }

  private formatExtraCostResponse(row: any): OrderExtraCostResponseDto {
    return {
      id: row.id,
      orderId: row.orderId,
      itemName: row.itemName,
      amount:
        typeof row.amount?.toString === 'function'
          ? row.amount.toString()
          : String(row.amount),
      reason: row.reason,
      createdByUserId: row.createdByUserId,
      status: row.status,
      paymentState: row.paymentState,
      approvedAt: row.approvedAt ?? null,
      rejectedAt: row.rejectedAt ?? null,
      rejectionNote: row.rejectionNote ?? null,
      paidAt: row.paidAt ?? null,
      cancelledAt: row.cancelledAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Internal mapper to format Prisma order into OrderResponseDto.
   */
  private formatOrderResponse(order: any): OrderResponseDto {
    const { agreedPrice, extraCostsTotal, finalTotalAmount } =
      this.computeOrderFinancialStrings(order);
    const hasUnpaidApprovedExtraCosts = Array.isArray(order.extraCosts)
      ? order.extraCosts.some(
          (ec: any) => ec.status === 'approved' && ec.paymentState !== 'paid',
        )
      : Boolean(order.hasUnpaidApprovedExtraCosts);

    return {
      id: order.id,
      orderCode: order.orderCode,
      serviceRequestId: order.serviceRequestId,
      bookingProposalId: order.bookingProposalId,
      customerUserId: order.customerUserId,
      workerUserId: order.workerUserId,
      serviceId: order.serviceId,
      selectionSource: order.selectionSource,
      selectedBidId: order.selectedBidId,
      selectedMatchResultId: order.selectedMatchResultId,
      agreedPrice,
      inspectionFeeSnapshot: order.inspectionFeeSnapshot?.toString() ?? null,
      inspectionPolicyVersion: order.inspectionPolicyVersion ?? null,
      inspectionAcknowledgedAt: order.inspectionAcknowledgedAt ?? null,
      ...(order.inspection !== undefined && { inspection: order.inspection ? {
        ...this.formatInspection(order.inspection),
        ...(order.inspectionCancellationReason === 'reject_repair' && { decision: 'reject_repair', decisionId: order.inspectionResolutionId, decidedAt: order.cancelledAt }),
        financialStatus: order.inspectionFinancialStatus ?? (order.inspectionResolutionId ? 'pending' : null),
        breakdown: order.inspectionFinancialBreakdown ?? null,
      } : null }),
      ...(order.inspectionPolicyVersion != null && {
        inspectionResolutionId: order.inspectionResolutionId ?? null, inspectionDisposition: order.inspectionDisposition ?? null,
        inspectionAppealDeadlineAt: order.inspectionAppealDeadlineAt ?? null, inspectionAppealResolvedAt: order.inspectionAppealResolvedAt ?? null,
        inspectionFinancialStatus: order.inspectionFinancialStatus ?? (order.inspectionResolutionId ? 'pending' : null),
        inspectionFinancialBreakdown: order.inspectionFinancialBreakdown ?? null,
      }),
      ...(order.inspectionPolicyVersion != null && { canStartRepair: inspectionCanStart(order, order.inspection) }),

      extraCostsTotal,
      finalTotalAmount,
      hasUnpaidApprovedExtraCosts,
      agreedScope: order.agreedScope,
      scheduledAt: order.scheduledAt,
      addressText: order.addressText,
      latitude: Number(order.latitude),
      longitude: Number(order.longitude),
      status: order.status,
      paymentState: order.paymentState,
      paymentFlow:
        order.paymentFlow === 'legacy_postpaid'
          ? 'legacy_postpaid'
          : 'upfront_escrow',
      confirmedAt: order.confirmedAt,
      startedAt: order.startedAt,
      workerFinishedAt: order.workerFinishedAt,
      completedAt: order.completedAt,
      firstCompletedAt: order.firstCompletedAt,
      cancelledAt: order.cancelledAt,
      cancelReason: order.cancelReason,
      disputedAt: order.disputedAt,
      disputeReason: order.disputeReason,
      disputeCategory: order.disputeCategory ?? null,
      disputePreviousStatus: order.disputePreviousStatus,
      disputeResolvedAt: order.disputeResolvedAt,
      disputeResolutionNote: order.disputeResolutionNote,
      evidences: order.evidences?.map((e: any) => ({
        id: e.id,
        orderId: e.orderId,
        clientEvidenceId: e.clientEvidenceId,
        mediaType: e.mediaType,
        mediaUrl: e.mediaUrl,
        description: e.description,
        createdAt: e.createdAt,
      })),
      extraCosts: order.extraCosts?.map((ec: any) =>
        this.formatExtraCostResponse(ec),
      ),
      statusHistory: order.statusHistory?.map((h: any) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        changedByUserId: h.changedByUserId,
        reason: h.reason,
        createdAt: h.createdAt,
      })),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  /**
   * Helper to emit order.status.changed outbox event for progress transitions.
   */
  private async emitOrderStatusChangedEvent(
    tx: Prisma.TransactionClient,
    order: { id: string; customerUserId: string; workerUserId: string },
    previousStatus: string,
    nextStatus: string,
    extraPayload: Record<string, unknown> = {},
  ): Promise<void> {
    await this.outboxRepo.createEvent(
      {
        aggregateType: ORDER_CONSTANTS.AGGREGATE_ORDER,
        aggregateId: order.id,
        eventType: ORDER_CONSTANTS.EVENT_ORDER_STATUS_CHANGED,
        eventVersion: 1,
        payload: {
          orderId: order.id,
          customerId: order.customerUserId,
          customerUserId: order.customerUserId,
          workerId: order.workerUserId,
          workerUserId: order.workerUserId,
          previousStatus,
          nextStatus,
          notificationKind: 'status_update',
          ...extraPayload,
        } satisfies OrderStatusChangedPayload,
      },
      tx,
    );
  }
}
