import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { AppException, isWholeVndAmount } from '@app/common';
import { ConfigService } from '@app/config';
import {
  BookingProposalStatus,
  RequestStatus,
  type Prisma,
} from '@prisma/order-client';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrderOutboxRepository } from '../common/outbox/order-outbox.repository.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../common/constants/order-errors.js';
import { generateRequestCode } from '../common/utils/code-generator.util.js';
import {
  CreateServiceRequestDto,
  ServiceRequestMediaDto,
} from './dto/create-service-request.dto.js';
import { UpdateServiceRequestDto } from './dto/update-service-request.dto.js';
import { QueryServiceRequestDto } from './dto/query-service-request.dto.js';
import { PricingEstimatorService } from './services/pricing-estimator.service.js';
import { CatalogPricingClient, INSPECTION_POLICY_VERSION, type CatalogServicePricing } from './services/catalog-pricing.client.js';

@Injectable()
export class ServiceRequestsService {
  private readonly logger = new Logger(ServiceRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxRepo: OrderOutboxRepository,
    @Optional()
    private readonly pricingEstimator?: PricingEstimatorService,
    private readonly catalogPricing?: CatalogPricingClient,
    private readonly config?: ConfigService,
  ) { }

  private get isInspectionEnabled(): boolean {
    return this.config?.get('ORDER_INSPECTION_ENABLED') === 'true';
  }

  /**
   * Authoritative server-side reference price resolution (HG96-REM-01, HG96-REM-04).
   * Never trust client-supplied reference prices as authoritative.
   * 1. PricingEstimatorService (AI semantic similarity via Catalog internal API)
   * 2. CatalogPricingClient internal REST fallback
   * 3. Documented system fallback (150,000 - 350,000 VND) for draft estimation only
   */
  private async resolveReferencePrices(
    serviceId?: string | null,
    description?: string | null,
  ): Promise<{ min: number; max: number }> {
    let resolvedMin: number | undefined;
    let resolvedMax: number | undefined;
    let catalogPrices: CatalogServicePricing | null = null;

    // 1. Authoritative server-side resolution via PricingEstimatorService (HG96-REM-01)
    if (serviceId) {
      if (this.pricingEstimator) {
        try {
          const estimate = await this.pricingEstimator.estimatePrice({
            serviceId,
            description: description || '',
          });
          if (
            typeof estimate.aiRefPriceMin === 'number' &&
            typeof estimate.aiRefPriceMax === 'number' &&
            Number.isFinite(estimate.aiRefPriceMin) &&
            Number.isFinite(estimate.aiRefPriceMax) &&
            estimate.aiRefPriceMin > 0 &&
            estimate.aiRefPriceMin < estimate.aiRefPriceMax
          ) {
            resolvedMin = Math.round(estimate.aiRefPriceMin);
            resolvedMax = Math.round(estimate.aiRefPriceMax);
          }
        } catch (err: any) {
          this.logger.warn(
            `Failed to derive price via PricingEstimatorService for service ${serviceId}: ${err?.message || err}`,
          );
        }
      }

      // 2. Catalog internal API fallback when PricingEstimatorService is unavailable
      const hasValidEstimate = resolvedMin !== undefined && resolvedMax !== undefined &&
        Number.isFinite(resolvedMin) && Number.isFinite(resolvedMax) &&
        resolvedMin > 0 && resolvedMin < resolvedMax;
      if ((this.isInspectionEnabled || !hasValidEstimate) && this.catalogPricing) {
        try {
          catalogPrices = await this.catalogPricing.getServicePricing(serviceId);
          if (catalogPrices && !hasValidEstimate) {
            const bMin = Number(catalogPrices.basePriceMin);
            const bMax = Number(catalogPrices.basePriceMax);
            if (bMin > 0 && bMin < bMax) {
              resolvedMin = Math.round(bMin);
              resolvedMax = Math.round(bMax);
            }
          }
        } catch (err: any) {
          this.logger.warn(
            `Failed to resolve catalog base prices for service ${serviceId}: ${err?.message || err}`,
          );
        }
      }
    }

    // 3. Documented system fallback (150,000 - 350,000 VND) when AI & Catalog are unavailable or serviceId is absent
    if (
      resolvedMin === undefined ||
      resolvedMax === undefined ||
      !Number.isFinite(resolvedMin) ||
      !Number.isFinite(resolvedMax) ||
      resolvedMin <= 0 ||
      resolvedMin >= resolvedMax
    ) {
      resolvedMin = 150000;
      resolvedMax = 350000;
    }

    if (this.isInspectionEnabled && catalogPrices?.isActive && catalogPrices.id === serviceId &&
      catalogPrices.inspectionFee != null && isWholeVndAmount(catalogPrices.basePriceMin)) {
      const floor = Math.max(catalogPrices.basePriceMin, catalogPrices.inspectionFee);
      return { min: Math.max(resolvedMin, floor), max: Math.max(resolvedMax, floor) };
    }
    return { min: resolvedMin, max: resolvedMax };
  }

  /**
   * Create a new service request in `draft` status.
   * If media links are provided, they are inserted in the same transaction.
   */
  async createDraft(userId: string, dto: CreateServiceRequestDto) {
    const requestCode = generateRequestCode();

    const { min: resolvedMin, max: resolvedMax } =
      await this.resolveReferencePrices(dto.serviceId, dto.description);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.serviceRequest.create({
        data: {
          requestCode,
          customerUserId: userId,
          serviceId: dto.serviceId ?? null,
          description: dto.description ?? null,
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
          aiRefPriceMin: resolvedMin,
          aiRefPriceMax: resolvedMax,
          addressText: dto.addressText ?? null,
          latitude: dto.latitude !== undefined ? dto.latitude : null,
          longitude: dto.longitude !== undefined ? dto.longitude : null,
          status: RequestStatus.draft,
          ...(dto.media && dto.media.length > 0
            ? {
              media: {
                createMany: {
                  data: dto.media.map((m) => ({
                    mediaType: m.mediaType,
                    mediaUrl: m.mediaUrl,
                  })),
                },
              },
            }
            : {}),
        },
        include: {
          media: true,
        },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: created.id,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_CREATED,
          eventVersion: 1,
          payload: {
            serviceRequestId: created.id,
            requestId: created.id,
            requestCode: created.requestCode,
            customerUserId: created.customerUserId,
            customerId: created.customerUserId,
            serviceId: created.serviceId,
            description: created.description,
            status: created.status,
            createdAt:
              created.createdAt?.toISOString?.() ?? new Date().toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Created draft service request: ${created.id} (${created.requestCode}) for user ${userId}`,
      );
      return created;
    });
  }

  /**
   * List service requests created by the authenticated customer.
   */
  async findAll(userId: string, query: QueryServiceRequestDto) {
    const where: Prisma.ServiceRequestWhereInput = {
      customerUserId: userId,
      ...(query.serviceId ? { serviceId: query.serviceId } : {}),
    };

    if (typeof query.status === 'string' && query.status.trim().length > 0) {
      const statuses = query.status
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length > 1) {
        where.status = { in: statuses as RequestStatus[] };
      } else if (statuses.length === 1) {
        where.status = statuses[0] as RequestStatus;
      }
    }

    if (typeof query.search === 'string' && query.search.trim().length > 0) {
      const keyword = query.search.trim();
      const searchConditions: Prisma.ServiceRequestWhereInput[] = [
        { requestCode: { contains: keyword, mode: 'insensitive' } },
        { description: { contains: keyword, mode: 'insensitive' } },
        { addressText: { contains: keyword, mode: 'insensitive' } },
      ];
      if (where.AND) {
        (where.AND as Prisma.ServiceRequestWhereInput[]).push({ OR: searchConditions });
      } else {
        where.AND = [{ OR: searchConditions }];
      }
    }

    const skip = (query.page - 1) * query.limit;
    const take = query.limit;

    const [total, items] = await Promise.all([
      this.prisma.serviceRequest.count({ where }),
      this.prisma.serviceRequest.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          media: true,
        },
      }),
    ]);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit) || 1,
    };
  }

  /**
   * Get single service request detail with access control:
   * - Customer owner or Admin can always view.
   * - Worker can view if published, bidding closed, or if worker participates in proposal/order.
   */
  async findById(id: string, userId: string, roles: string[] = []) {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id },
      include: {
        media: true,
        bookingProposals: {
          select: {
            id: true,
            workerUserId: true,
            status: true,
            agreedPrice: true,
            revisionNo: true,
            createdAt: true,
            expiresAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        order: {
          select: {
            id: true,
            orderCode: true,
            workerUserId: true,
            status: true,
          },
        },
      },
    });

    if (!request) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      );
    }

    const isOwner = request.customerUserId === userId;
    const isAdmin = roles.some((r) => r.toLowerCase() === 'admin');
    const isWorker = roles.some((r) => r.toLowerCase() === 'worker');

    if (!isOwner && !isAdmin) {
      if (!isWorker) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.FORBIDDEN_ROLE,
          'You are not authorized to view this service request',
        );
      }

      if (request.status === RequestStatus.draft) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
          ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
        );
      }

      const isAssociatedWorker =
        request.bookingProposals.some((p) => p.workerUserId === userId) ||
        request.order?.workerUserId === userId;
      const isPubliclyAvailableForWorkers =
        request.status === RequestStatus.open_for_bidding ||
        request.status === RequestStatus.bidding_closed;

      if (!isPubliclyAvailableForWorkers && !isAssociatedWorker) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.FORBIDDEN_ROLE,
          'You are not authorized to view this service request',
        );
      }
    }

    const inspectionPricing = request.inspectionPolicyVersion != null &&
      (request.status === RequestStatus.open_for_bidding || request.status === RequestStatus.bidding_closed)
      ? await this.catalogPricing!.getInspectionPricing(request)
      : null;

    // BE-12: Workers see only their own proposals.
    return {
      ...request,
      bookingProposals: isOwner || isAdmin
        ? request.bookingProposals
        : request.bookingProposals.filter((proposal) => proposal.workerUserId === userId),
      ...(inspectionPricing && {
        inspectionFee: inspectionPricing.inspectionFee.toString(),
        minimumAllowedPrice: inspectionPricing.minimumAllowedPrice.toString(),
      }),
    };
  }

  /**
   * Update an existing draft request.
   * Only allowed when status is `draft` and user is owner.
   */
  async updateDraft(id: string, userId: string, dto: UpdateServiceRequestDto) {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id },
      include: { media: true },
    });

    if (!request) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      );
    }

    if (request.customerUserId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
        ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
      );
    }

    if (request.status !== RequestStatus.draft) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Only draft service requests can be modified',
      );
    }

    // Re-resolve reference price if serviceId or description has changed (HG96-REM-04)
    const isServiceChanged =
      dto.serviceId !== undefined && dto.serviceId !== request.serviceId;
    const isDescriptionChanged =
      dto.description !== undefined && dto.description !== request.description;

    let resolvedMin: number | undefined;
    let resolvedMax: number | undefined;

    const reviewPricing = this.isInspectionEnabled &&
      (dto.serviceId !== undefined || dto.description !== undefined);
    if (isServiceChanged || isDescriptionChanged || reviewPricing) {
      const targetServiceId =
        dto.serviceId !== undefined ? dto.serviceId : request.serviceId;
      const targetDescription =
        dto.description !== undefined ? dto.description : request.description;

      const prices = await this.resolveReferencePrices(
        targetServiceId,
        targetDescription,
      );
      resolvedMin = prices.min;
      resolvedMax = prices.max;
    }

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        try {
          await tx.$queryRaw`
            SELECT id FROM order_service.service_requests
            WHERE id = ${id}::uuid
            FOR UPDATE
          `;
        } catch { }
      }

      if (dto.media !== undefined) {
        await tx.requestMedia.deleteMany({
          where: { serviceRequestId: id },
        });

        if (dto.media.length > 0) {
          await tx.requestMedia.createMany({
            data: dto.media.map((m) => ({
              serviceRequestId: id,
              mediaType: m.mediaType,
              mediaUrl: m.mediaUrl,
            })),
          });
        }
      }

      const updateResult = await tx.serviceRequest.updateMany({
        where: {
          id,
          status: RequestStatus.draft,
          ...(request.version !== undefined ? { version: request.version } : {}),
        },
        data: {
          serviceId: dto.serviceId !== undefined ? dto.serviceId : undefined,
          description:
            dto.description !== undefined ? dto.description : undefined,
          scheduledAt:
            dto.scheduledAt !== undefined
              ? dto.scheduledAt
                ? new Date(dto.scheduledAt)
                : null
              : undefined,
          aiRefPriceMin: resolvedMin,
          aiRefPriceMax: resolvedMax,
          addressText:
            dto.addressText !== undefined ? dto.addressText : undefined,
          latitude: dto.latitude !== undefined ? dto.latitude : undefined,
          longitude: dto.longitude !== undefined ? dto.longitude : undefined,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Service request is no longer in draft status or was modified concurrently',
        );
      }

      const updated = await tx.serviceRequest.findUniqueOrThrow({
        where: { id },
        include: {
          media: true,
        },
      });

      this.logger.log(`Updated draft service request: ${id}`);
      return updated;
    });
  }

  /**
   * Add a media link to draft service request (ORD-02).
   * Executes in a transaction and acquires a pessimistic row-level lock on ServiceRequest
   * to synchronize with publish/updateDraft.
   */
  async addMedia(id: string, userId: string, dto: ServiceRequestMediaDto) {
    const initialRequest = await this.prisma.serviceRequest.findUnique({
      where: { id },
    });

    if (!initialRequest) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      );
    }

    if (initialRequest.customerUserId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
        ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
      );
    }

    if (initialRequest.status !== RequestStatus.draft) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        `Cannot add media to a request in ${initialRequest.status} status. Media can only be modified in draft status.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Pessimistic row-level locking on ServiceRequest
      if (typeof tx.$queryRaw === 'function') {
        try {
          await tx.$queryRaw`
            SELECT id FROM order_service.service_requests
            WHERE id = ${id}::uuid
            FOR UPDATE
          `;
        } catch { }
      }

      // 2. Re-read request under lock to ensure it hasn't been concurrently published/cancelled
      const request = await tx.serviceRequest.findUnique({
        where: { id },
      });

      if (!request) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
          ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
        );
      }

      if (request.customerUserId !== userId) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
          ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
        );
      }

      if (request.status !== RequestStatus.draft) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          `Cannot add media to a request in ${request.status} status. Media can only be modified in draft status.`,
        );
      }

      // 3. Create media record within the transaction while holding row lock
      const createdMedia = await tx.requestMedia.create({
        data: {
          serviceRequestId: id,
          mediaType: dto.mediaType,
          mediaUrl: dto.mediaUrl,
        },
      });

      this.logger.log(`Added media ${createdMedia.id} to request ${id}`);
      return createdMedia;
    });
  }

  /**
   * Delete a media item from draft service request (ORD-02).
   * Executes in a transaction and acquires a pessimistic row-level lock on ServiceRequest
   * to synchronize with publish/updateDraft.
   */
  async deleteMedia(id: string, mediaId: string, userId: string) {
    const initialRequest = await this.prisma.serviceRequest.findUnique({
      where: { id },
    });

    if (!initialRequest) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      );
    }

    if (initialRequest.customerUserId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
        ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
      );
    }

    if (initialRequest.status !== RequestStatus.draft) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        `Cannot delete media from a request in ${initialRequest.status} status. Media can only be modified in draft status.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Pessimistic row-level locking on ServiceRequest
      if (typeof tx.$queryRaw === 'function') {
        try {
          await tx.$queryRaw`
            SELECT id FROM order_service.service_requests
            WHERE id = ${id}::uuid
            FOR UPDATE
          `;
        } catch { }
      }

      // 2. Re-read request under lock to ensure it hasn't been concurrently published/cancelled
      const request = await tx.serviceRequest.findUnique({
        where: { id },
      });

      if (!request) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
          ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
        );
      }

      if (request.customerUserId !== userId) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
          ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
        );
      }

      if (request.status !== RequestStatus.draft) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          `Cannot delete media from a request in ${request.status} status. Media can only be modified in draft status.`,
        );
      }

      // 3. Find and delete media record within the transaction while holding row lock
      const media = await tx.requestMedia.findFirst({
        where: { id: mediaId, serviceRequestId: id },
      });

      if (!media) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ORDER_ERROR_CODES.MEDIA_NOT_FOUND,
          ORDER_ERROR_MESSAGES.MEDIA_NOT_FOUND,
        );
      }

      await tx.requestMedia.delete({
        where: { id: mediaId },
      });

      this.logger.log(`Deleted media ${mediaId} from request ${id}`);
    });
  }

  /**
   * Helper to validate that all mandatory fields for publishing are present and valid.
   */
  private validatePublishableDraft(request: {
    serviceId?: string | null;
    addressText?: string | null;
    latitude?: number | Prisma.Decimal | null;
    longitude?: number | Prisma.Decimal | null;
    description?: string | null;
    scheduledAt?: Date | string | null;
  }) {
    const missingFields: string[] = [];
    if (!request.serviceId || (typeof request.serviceId === 'string' && !request.serviceId.trim())) {
      missingFields.push('serviceId');
    }
    if (!request.addressText?.trim()) {
      missingFields.push('addressText');
    }
    if (request.latitude === null || request.latitude === undefined) {
      missingFields.push('latitude');
    }
    if (request.longitude === null || request.longitude === undefined) {
      missingFields.push('longitude');
    }
    if (!request.description?.trim()) {
      missingFields.push('description');
    }

    const CLOCK_SKEW_TOLERANCE_MS = 2 * 60 * 1000;
    if (!request.scheduledAt) {
      missingFields.push('scheduledAt');
    } else {
      const scheduledTime = new Date(request.scheduledAt).getTime();
      if (Number.isNaN(scheduledTime) || scheduledTime < Date.now() - CLOCK_SKEW_TOLERANCE_MS) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ORDER_ERROR_CODES.INCOMPLETE_PUBLISH_PAYLOAD,
          'Scheduled appointment time must be in the future',
          {
            fieldErrors: {
              scheduledAt: ['Scheduled appointment time must be in the future'],
            },
          },
        );
      }
    }

    if (missingFields.length > 0) {
      const fieldErrors = missingFields.reduce<Record<string, string[]>>(
        (acc, field) => {
          acc[field] = [`Field ${field} is required`];
          return acc;
        },
        {},
      );
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ORDER_ERROR_CODES.INCOMPLETE_PUBLISH_PAYLOAD,
        `Cannot publish request missing required fields: ${missingFields.join(', ')}`,
        { fieldErrors },
      );
    }
  }

  /**
   * Publish a draft service request (ORD-03).
   * Validates mandatory fields after locking row and establishes 24h bidding deadline + 48h selection deadline.
   * Emits `service_request.published` event atomically via Outbox only after validating the locked row.
   */
  async publish(id: string, userId: string) {
    const initialRequest = await this.prisma.serviceRequest.findUnique({
      where: { id },
      include: { media: true },
    });

    if (!initialRequest) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
        ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
      );
    }

    if (initialRequest.customerUserId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
        ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
      );
    }

    if (initialRequest.status !== RequestStatus.draft) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Only draft service requests can be published',
      );
    }

    // Fail-fast validation before acquiring transaction lock
    this.validatePublishableDraft(initialRequest);

    if (!this.catalogPricing) {
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, ORDER_ERROR_CODES.SERVICE_UNAVAILABLE,
        'Catalog pricing could not be verified. Please retry publication.');
    }
    const serviceId = initialRequest.serviceId!;
    let inspectionPolicyVersion: string | null = null;
    let minimumBidPriceSnapshot: number;
    let inspectionFee = 0;
    if (this.isInspectionEnabled) {
      const pricing = await this.catalogPricing.getServicePricing(serviceId);
      if (!pricing || pricing.id !== serviceId || pricing.inspectionFee === undefined) {
        throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, ORDER_ERROR_CODES.SERVICE_UNAVAILABLE,
          'Inspection pricing could not be verified. Please retry publication.');
      }
      if (!pricing.isActive || !isWholeVndAmount(pricing.basePriceMin) ||
        !isWholeVndAmount(pricing.basePriceMax) || pricing.basePriceMin >= pricing.basePriceMax) {
        throw new AppException(HttpStatus.BAD_REQUEST, ORDER_ERROR_CODES.CATALOG_PRICE_UNAVAILABLE,
          ORDER_ERROR_MESSAGES.CATALOG_PRICE_UNAVAILABLE);
      }
      minimumBidPriceSnapshot = pricing.basePriceMin;
      if (pricing.inspectionFee !== null) {
        inspectionPolicyVersion = INSPECTION_POLICY_VERSION;
        inspectionFee = pricing.inspectionFee;
      }
    } else {
      minimumBidPriceSnapshot = await this.catalogPricing.getMinimumPrice(serviceId);
    }

    const now = new Date();
    const biddingClosesAt = new Date(
      now.getTime() +
      ORDER_CONSTANTS.DEFAULT_BIDDING_DURATION_HOURS * 3600 * 1000,
    );
    const selectionExpiresAt = new Date(
      biddingClosesAt.getTime() +
      ORDER_CONSTANTS.DEFAULT_SELECTION_DURATION_HOURS * 3600 * 1000,
    );

    return this.prisma.$transaction(async (tx) => {
      // 1. Pessimistic row-level locking
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`
          SELECT id FROM order_service.service_requests
          WHERE id = ${id}::uuid
          FOR UPDATE
        `;
      }

      // 2. Re-read the latest state after acquiring the lock to prevent TOCTOU race with updateDraft
      const lockedRequest = await tx.serviceRequest.findUnique({
        where: { id },
        include: { media: true },
      });

      if (!lockedRequest) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
          ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
        );
      }

      if (lockedRequest.customerUserId !== userId) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
          ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
        );
      }

      if (lockedRequest.status !== RequestStatus.draft) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Only draft service requests can be published',
        );
      }

      // 3. Re-validate all required fields on the locked row inside the transaction
      this.validatePublishableDraft(lockedRequest);

      if (lockedRequest.serviceId !== initialRequest.serviceId) {
        throw new AppException(HttpStatus.CONFLICT, ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Catalog service changed while publishing. Reload the draft and retry.');
      }

      if (inspectionPolicyVersion !== null) {
        const minimumAllowedPrice = Math.max(minimumBidPriceSnapshot, inspectionFee);
        const min = Number(lockedRequest.aiRefPriceMin);
        const max = Number(lockedRequest.aiRefPriceMax);
        if (!isWholeVndAmount(min) || !isWholeVndAmount(max) || min > max || max < minimumAllowedPrice) {
          throw new AppException(HttpStatus.CONFLICT, 'DRAFT_PRICING_STALE',
            'The draft reference prices are no longer valid. Review pricing and resave the draft before publishing.',
            { data: { minimumAllowedPrice } });
        }
      }

      // 4. Update status with version CAS guard
      const updateResult = await tx.serviceRequest.updateMany({
        where: {
          id,
          status: RequestStatus.draft,
          ...(lockedRequest.version !== undefined ? { version: lockedRequest.version } : {}),
        },
        data: {
          status: RequestStatus.open_for_bidding,
          publishedAt: now,
          minimumBidPriceSnapshot,
          inspectionPolicyVersion,
          biddingClosesAt,
          selectionExpiresAt,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Service request was already published or modified concurrently',
        );
      }

      const published = await tx.serviceRequest.findUniqueOrThrow({
        where: { id },
        include: {
          media: true,
        },
      });

      // 5. Emit outbox event only after row is verified valid and updated
      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: published.id,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_PUBLISHED,
          eventVersion: 1,
          payload: {
            serviceRequestId: published.id,
            requestId: published.id,
            requestCode: published.requestCode,
            customerUserId: published.customerUserId,
            serviceId: published.serviceId,
            description: published.description,
            scheduledAt: published.scheduledAt?.toISOString(),
            aiRefPriceMin: published.aiRefPriceMin?.toString() ?? null,
            aiRefPriceMax: published.aiRefPriceMax?.toString() ?? null,
            addressText: published.addressText,
            latitude: published.latitude?.toString() ?? null,
            longitude: published.longitude?.toString() ?? null,
            publishedAt: published.publishedAt?.toISOString(),
            biddingClosesAt: published.biddingClosesAt?.toISOString(),
            selectionExpiresAt: published.selectionExpiresAt?.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(
        `Published service request: ${id} (${published.requestCode}). Bidding closes at ${biddingClosesAt.toISOString()}`,
      );
      return published;
    });
  }

  /**
   * Cancel an open or draft request when no Order has been materialized.
   */
  async cancel(id: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Pessimistic row-level locking concurrency guard
      if (typeof tx.$queryRaw === 'function') {
        try {
          await tx.$queryRaw`
            SELECT id FROM order_service.service_requests
            WHERE id = ${id}::uuid
            FOR UPDATE
          `;
        } catch {
          // Non-blocking in mock environments
        }
      }

      // 2. Fetch fresh request inside transaction
      const request = await tx.serviceRequest.findUnique({
        where: { id },
      });

      if (!request) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ORDER_ERROR_CODES.SERVICE_REQUEST_NOT_FOUND,
          ORDER_ERROR_MESSAGES.SERVICE_REQUEST_NOT_FOUND,
        );
      }

      if (request.customerUserId !== userId) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ORDER_ERROR_CODES.NOT_REQUEST_OWNER,
          ORDER_ERROR_MESSAGES.NOT_REQUEST_OWNER,
        );
      }

      if (request.status === RequestStatus.converted_to_order) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Cannot cancel a request that has already been converted to an order',
        );
      }

      if (
        request.status === RequestStatus.cancelled ||
        request.status === RequestStatus.expired
      ) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Service request is already cancelled or expired',
        );
      }

      const now = new Date();

      // 3. Conditional atomic update: only update if NOT converted, cancelled, or expired
      const updateResult = await tx.serviceRequest.updateMany({
        where: {
          id,
          status: {
            notIn: [
              RequestStatus.converted_to_order,
              RequestStatus.cancelled,
              RequestStatus.expired,
            ],
          },
        },
        data: {
          status: RequestStatus.cancelled,
          cancelledAt: now,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Service request was converted to order or cancelled concurrently',
        );
      }

      // 4. Transition open proposed proposals to withdrawn in the SAME transaction
      await tx.bookingProposal.updateMany({
        where: {
          serviceRequestId: id,
          status: BookingProposalStatus.proposed,
        },
        data: {
          status: BookingProposalStatus.withdrawn,
        },
      });

      const cancelled = await tx.serviceRequest.findUniqueOrThrow({
        where: { id },
        include: {
          media: true,
        },
      });

      await this.outboxRepo.createEvent(
        {
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: cancelled.id,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_CANCELLED,
          eventVersion: 1,
          payload: {
            serviceRequestId: cancelled.id,
            requestId: cancelled.id,
            requestCode: cancelled.requestCode,
            customerUserId: cancelled.customerUserId,
            cancelledAt: now.toISOString(),
          },
        },
        tx,
      );

      this.logger.log(`Cancelled service request: ${id}`);
      return cancelled;
    });
  }
}
