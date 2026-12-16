import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { UserTrustPrismaService } from '@app/database';
import { RegisterRole, Role, StandardPermissions } from '@app/auth';
import {
  EVENT_PATTERNS,
  normalizeMultiSelectValues,
  toPrismaMultiFilter,
  type DomainEvent,
} from '@app/common';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { CreateBankAccountDto } from './dto/create-bank-account.dto.js';
import { CloudinaryService } from '@app/cloudinary';
import { SubmitKycDto } from './dto/submit-kyc.dto.js';
import { ListWorkerReviewsDto } from './dto/list-worker-reviews.dto.js';
import { SubmitWorkerRegistrationDto } from './dto/submit-worker-registration.dto.js';
import { ListWorkerRegistrationsDto } from './dto/list-worker-registrations.dto.js';
import { ReviewWorkerRegistrationDto } from './dto/review-worker-registration.dto.js';
import { Prisma } from '@prisma/user-trust-client';
import { CreateReviewDto, UpdateReviewDto } from './dto/create-review.dto.js';
import { OrderClient } from './clients/order.client.js';
import { CatalogClient } from './clients/catalog.client.js';
import { ConfigService } from '@app/config';
import { AuthClient } from './clients/auth.client.js';
import {
  containsContactInformation,
  isAdminRole,
  maskPhone,
  sanitizePublicText,
} from './common/utils/mask.util.js';

import { RabbitMQService } from '@app/rabbitmq';

export const WORKER_CANCELLED_REGISTRATION_SENTINEL =
  '[Thợ chủ động hủy yêu cầu]';

export class WorkerProfileNotReadyException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerProfileNotReadyException';
  }
}

export function isTransientEventError(error: any): boolean {
  if (!error) return false;
  if (error instanceof WorkerProfileNotReadyException) return true;
  if (error.name === 'WorkerProfileNotReadyException') return true;
  const msg = String(error.message || error).toLowerCase();
  if (
    msg.includes('connection') ||
    msg.includes('timeout') ||
    msg.includes('deadlock') ||
    msg.includes('could not serialize') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('try again') ||
    msg.includes('econnrefused') ||
    msg.includes('not ready')
  ) {
    return true;
  }
  if (
    error.code === 'P2028' ||
    error.code === 'P2034' ||
    error.code === 'P1001'
  ) {
    return true;
  }
  return false;
}

function maskIdNumber(idStr?: string | null): string {
  if (!idStr) return '';
  const clean = idStr.trim();
  if (clean.length <= 6) return clean;
  const start = clean.slice(0, 3);
  const end = clean.slice(-3);
  const stars = '*'.repeat(Math.max(3, clean.length - 6));
  return `${start}${stars}${end}`;
}

function isRegistrationPayloadMatch(
  existing: any,
  dto: SubmitWorkerRegistrationDto,
): boolean {
  if (!existing || !dto) return false;
  try {
    // 1. Categories
    const existingCatIds = Array.isArray(existing.categoryIds)
      ? [...existing.categoryIds].map(String).sort()
      : [];
    const dtoCatIds = Array.isArray(dto.categoryIds)
      ? [...dto.categoryIds].map(String).sort()
      : [];
    if (JSON.stringify(existingCatIds) !== JSON.stringify(dtoCatIds)) {
      return false;
    }

    // 2. Services: đối chiếu serviceId, title, description, experienceYears
    const existingServices = Array.isArray(existing.services)
      ? [...existing.services].sort((a: any, b: any) =>
          String(a?.serviceId || '').localeCompare(String(b?.serviceId || '')),
        )
      : [];
    const dtoServices = Array.isArray(dto.services)
      ? [...dto.services].sort((a: any, b: any) =>
          String(a?.serviceId || '').localeCompare(String(b?.serviceId || '')),
        )
      : [];

    if (existingServices.length !== dtoServices.length) {
      return false;
    }

    for (let i = 0; i < existingServices.length; i++) {
      const e = existingServices[i];
      const d = dtoServices[i];

      if (
        String(e?.serviceId || '').trim() !== String(d?.serviceId || '').trim()
      ) {
        return false;
      }

      // Title
      const dTitle = (d?.title || '').trim();
      const eTitle = (e?.title || '').trim();
      const eServiceName = (e?.serviceName || '').trim();
      if (dTitle) {
        if (dTitle !== eTitle) return false;
      } else {
        if (eTitle && eTitle !== eServiceName) return false;
      }

      // Description
      const dDesc = (d?.description || '').trim();
      const eDesc = (e?.description || '').trim();
      if (dDesc !== eDesc) {
        return false;
      }

      // ExperienceYears
      const dExp = Number(d?.experienceYears) || 0;
      const eExp = Number(e?.experienceYears) || 0;
      if (dExp !== eExp) {
        return false;
      }
    }

    // 3. Service Area: address, latitude, longitude, radiusKm
    const existingAddr = (existing.serviceArea?.address || '')
      .trim()
      .toLowerCase();
    const dtoAddr = (dto.serviceArea?.address || '').trim().toLowerCase();
    if (existingAddr !== dtoAddr) {
      return false;
    }

    const eLat = Number(existing.serviceArea?.latitude);
    const dLat = Number(dto.serviceArea?.latitude);
    if (!Number.isNaN(eLat) && !Number.isNaN(dLat)) {
      if (Math.abs(eLat - dLat) > 0.0001) return false;
    } else if (Number.isNaN(eLat) !== Number.isNaN(dLat)) {
      return false;
    }

    const eLng = Number(existing.serviceArea?.longitude);
    const dLng = Number(dto.serviceArea?.longitude);
    if (!Number.isNaN(eLng) && !Number.isNaN(dLng)) {
      if (Math.abs(eLng - dLng) > 0.0001) return false;
    } else if (Number.isNaN(eLng) !== Number.isNaN(dLng)) {
      return false;
    }

    const eRadius = Number(existing.serviceArea?.radiusKm);
    const dRadius = Number(dto.serviceArea?.radiusKm);
    if (!Number.isNaN(eRadius) && !Number.isNaN(dRadius)) {
      if (Math.abs(eRadius - dRadius) > 0.01) return false;
    } else if (Number.isNaN(eRadius) !== Number.isNaN(dRadius)) {
      return false;
    }

    // 4. Evidence Files: url và fileType
    const existingEvidence = Array.isArray(existing.evidenceFiles)
      ? [...existing.evidenceFiles].sort((a: any, b: any) =>
          String(a?.url || '').localeCompare(String(b?.url || '')),
        )
      : [];
    const dtoEvidence = Array.isArray(dto.evidenceFiles)
      ? [...dto.evidenceFiles].sort((a: any, b: any) =>
          String(a?.url || '').localeCompare(String(b?.url || '')),
        )
      : [];

    if (existingEvidence.length !== dtoEvidence.length) {
      return false;
    }

    for (let i = 0; i < existingEvidence.length; i++) {
      const e = existingEvidence[i];
      const d = dtoEvidence[i];
      if (String(e?.url || '').trim() !== String(d?.url || '').trim()) {
        return false;
      }
      const eType = String(e?.fileType || '')
        .trim()
        .toLowerCase();
      const dType = String(d?.fileType || '')
        .trim()
        .toLowerCase();
      if (eType && dType && eType !== dType) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

export interface UserRegisteredData {
  userId: string;
  accountId: string;
  fullName: string;
  roles?: string[];
  role?: RegisterRole;
}

export interface WorkerCandidateDto {
  workerUserId: string;
  workerProfileId: string;
  offeringTitle: string;
  offeringDescription: string;
  experienceYears: number;
  centerLatitude: number;
  centerLongitude: number;
  radiusKm: number;
  distanceKm: number;
  averageRating: number;
  ratingCount: number;
  completedOrderCount: number;
  userStatus?: string;
  workerProfileStatus?: string;
  hasApprovedKyc?: boolean;
}

@Injectable()
export class UserTrustServiceService {
  private readonly logger = new Logger(UserTrustServiceService.name);

  constructor(
    private readonly db: UserTrustPrismaService,
    @Optional()
    private readonly rabbitmq?: RabbitMQService,
    @Optional()
    private readonly cloudinaryService?: CloudinaryService,
    @Optional()
    private readonly catalogClient?: CatalogClient,
    @Optional()
    private readonly orderClient?: OrderClient,
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly authClient?: AuthClient,
  ) {}

  async getDisplayNames(ids: string[]) {
    return this.db.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, fullName: true, avatarUrl: true },
    });
  }

  /**
   * `active` chỉ nghĩa là user đang active; KHÔNG chứng minh tài khoản ngân hàng đã được ngân hàng xác minh.
   * Việc xác minh thật với ngân hàng/provider sẽ bổ sung sau.
   */
  async verifyBankAccountOwnership(
    userId: string,
    bankAccountId: string,
  ): Promise<{ owned: boolean; active: boolean }> {
    const account = await this.db.userBankAccount.findFirst({
      where: {
        id: bankAccountId,
        userId,
        user: { status: 'active' },
      },
      select: { id: true },
    });

    return { owned: account !== null, active: account !== null };
  }

  async handleUserRegistered(
    event: DomainEvent<UserRegisteredData>,
  ): Promise<{ processed: boolean; idempotent: boolean }> {
    const { eventId, producer, data } = event;
    const eventType = 'user.registered';

    const validRoles = Object.values(RegisterRole) as string[];
    const isVersion3 =
      event.eventVersion === 3 &&
      Array.isArray(data.roles) &&
      data.roles.includes(RegisterRole.CUSTOMER) &&
      data.roles.includes(RegisterRole.WORKER);
    const isVersion2 =
      event.eventVersion === 2 &&
      typeof data.role === 'string' &&
      validRoles.includes(data.role);

    if (!isVersion3 && !isVersion2) {
      this.logger.warn(
        `Ignoring unsupported or invalid user.registered event ${eventId}`,
      );
      return { processed: false, idempotent: false };
    }

    // Check event inbox for idempotency
    const existingEvent = await this.db.eventInbox.findUnique({
      where: { id: eventId },
    });

    if (existingEvent) {
      this.logger.log(
        `Event ${eventId} (${eventType}) has already been processed. Skipping idempotently.`,
      );
      return { processed: true, idempotent: true };
    }

    // Process event in atomic transaction
    await this.db.$transaction(async (tx) => {
      // Re-verify inbox inside transaction for concurrency safety
      const inTxEvent = await tx.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (inTxEvent) {
        return;
      }

      // 1. Record event in inbox
      await tx.eventInbox.create({
        data: {
          id: eventId,
          producer,
          eventType,
          payload: JSON.parse(JSON.stringify(event)),
          receivedAt: new Date(),
          processedAt: new Date(),
        },
      });

      // 2. Create user if not exists (never overwrite modified profile)
      const existingUser = await tx.user.findUnique({
        where: { id: data.userId },
      });

      const now = new Date();
      const user = existingUser
        ? existingUser
        : await tx.user.create({
            data: {
              id: data.userId,
              fullName: data.fullName,
              status: 'active',
              createdAt: now,
              updatedAt: now,
            },
          });

      if (isVersion3) {
        // Unified account: upsert both CustomerProfile and WorkerProfile in same transaction
        await tx.customerProfile.upsert({
          where: { userId: user.id },
          update: {},
          create: {
            id: crypto.randomUUID(),
            userId: user.id,
            createdAt: now,
            updatedAt: now,
          },
        });

        await tx.workerProfile.upsert({
          where: { userId: user.id },
          update: {},
          create: {
            id: crypto.randomUUID(),
            userId: user.id,
            status: 'draft',
            verifiedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        if (data.role === RegisterRole.CUSTOMER) {
          await tx.customerProfile.upsert({
            where: { userId: user.id },
            update: {},
            create: {
              id: crypto.randomUUID(),
              userId: user.id,
              createdAt: now,
              updatedAt: now,
            },
          });
        } else if (data.role === RegisterRole.WORKER) {
          await tx.workerProfile.upsert({
            where: { userId: user.id },
            update: {},
            create: {
              id: crypto.randomUUID(),
              userId: user.id,
              status: 'draft',
              verifiedAt: null,
              createdAt: now,
              updatedAt: now,
            },
          });
        }
      }
    });

    this.logger.log(
      `User and profiles provisioned for userId ${data.userId} from event ${eventId}.`,
    );

    return { processed: true, idempotent: false };
  }

  async recordDeadLetter(
    eventType: string,
    eventPayload: any,
    errorMsg: string,
    attempts: number,
  ): Promise<boolean> {
    try {
      await this.db.outboxEvent.create({
        data: {
          eventType: `${eventType}.dead_letter`,
          eventVersion: 1,
          payload: {
            event: eventPayload,
            error: errorMsg,
            attempts,
            failedAt: new Date().toISOString(),
          },
          status: 'failed',
          lastError: errorMsg,
          retryCount: attempts,
        },
      });
      return true;
    } catch (err) {
      this.logger.error(
        `Failed to record dead letter for ${eventType}: ${(err as Error).message}`,
      );
      return false;
    }
  }

  async handleOrderCompleted(
    event: DomainEvent<any> | Record<string, any>,
  ): Promise<{ processed: boolean; idempotent: boolean }> {
    const rawData = (event as any).data ?? (event as any).payload ?? event;
    const workerUserId =
      rawData.workerUserId ?? rawData.workerId ?? (event as any).workerUserId;
    const orderId = rawData.orderId ?? (event as any).orderId;
    const eventId =
      (event as any).eventId ??
      (event as any).id ??
      (orderId ? `order-completed-${orderId}` : null);
    const eventType = 'order.completed';
    const producer =
      (event as any).producer ?? (event as any).source ?? 'order-service';

    if (!workerUserId || !orderId) {
      this.logger.warn(
        `Ignoring order.completed event: missing workerUserId or orderId (orderId=${orderId}, workerUserId=${workerUserId})`,
      );
      return { processed: false, idempotent: false };
    }

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing && existing.processedAt) {
        this.logger.log(
          `Event ${eventId} (${eventType}) has already been processed. Skipping idempotently.`,
        );
        return { processed: true, idempotent: true };
      }
    }

    await this.db.$transaction(async (tx) => {
      // 1. Row-level lock on worker profile using SELECT ... FOR UPDATE or findFirst
      let worker: {
        id: string;
        userId: string;
        completedOrderCount: number;
        orderCountTotal: number;
      } | null = null;

      if (typeof (tx as any).$queryRaw === 'function') {
        const rows = await (tx as any).$queryRaw`
          SELECT id, user_id AS "userId", completed_order_count AS "completedOrderCount", order_count_total AS "orderCountTotal"
          FROM user_trust_service.worker_profiles
          WHERE id::text = ${workerUserId} OR user_id::text = ${workerUserId}
          LIMIT 1
          FOR UPDATE
        `;
        if (rows && rows.length > 0) {
          worker = rows[0];
        }
      }

      if (!worker && tx.workerProfile?.findFirst) {
        const found = await tx.workerProfile.findFirst({
          where: {
            OR: [{ id: workerUserId }, { userId: workerUserId }],
          },
        });
        if (found) {
          worker = {
            id: found.id,
            userId: found.userId,
            completedOrderCount: found.completedOrderCount ?? 0,
            orderCountTotal: found.orderCountTotal ?? 0,
          };
        }
      }

      if (!worker) {
        this.logger.warn(
          `WorkerProfile not found for worker identifier ${workerUserId} on order.completed event (orderId=${orderId}). Rolling back for retry.`,
        );
        throw new WorkerProfileNotReadyException(
          `WorkerProfile not found for worker identifier ${workerUserId} on order.completed event (orderId=${orderId})`,
        );
      }

      // 2. Projection contribution tracking per orderId
      let contribution = (tx as any).workerOrderContribution?.findUnique
        ? await (tx as any).workerOrderContribution.findUnique({
            where: { orderId },
          })
        : null;

      const hadCompleted = contribution?.hasContributedCompleted ?? false;
      const hadTotal = contribution?.hasContributedTotal ?? false;
      const deltaCompleted = hadCompleted ? 0 : 1;
      const deltaTotal = hadTotal ? 0 : 1;

      if ((tx as any).workerOrderContribution?.upsert) {
        await (tx as any).workerOrderContribution.upsert({
          where: { orderId },
          create: {
            orderId,
            workerUserId: worker.userId,
            hasContributedTotal: true,
            hasContributedCompleted: true,
          },
          update: {
            hasContributedTotal: true,
            hasContributedCompleted: true,
            updatedAt: new Date(),
          },
        });
      }

      // 3. Atomic counter increment with total >= completed invariant
      if (deltaCompleted > 0 || deltaTotal > 0) {
        if (typeof (tx as any).$executeRaw === 'function') {
          await (tx as any).$executeRaw`
            UPDATE user_trust_service.worker_profiles
            SET completed_order_count = completed_order_count + ${deltaCompleted},
                order_count_total = GREATEST(order_count_total + ${deltaTotal}, completed_order_count + ${deltaCompleted}),
                updated_at = NOW()
            WHERE id = ${worker.id}::uuid
          `;
        }

        if (tx.workerProfile?.update) {
          const nextCompleted =
            (worker.completedOrderCount || 0) + deltaCompleted;
          const nextTotal = Math.max(
            (worker.orderCountTotal || 0) + deltaTotal,
            nextCompleted,
          );
          await tx.workerProfile.update({
            where: { id: worker.id },
            data: {
              completedOrderCount: nextCompleted,
              orderCountTotal: nextTotal,
              updatedAt: new Date(),
            },
          });
        }

        this.logger.log(
          `Synchronized completed orders for worker ${worker.userId}: deltaCompleted=${deltaCompleted}, deltaTotal=${deltaTotal}`,
        );
      }

      // 4. Record in EventInbox as processed only after business operations succeed
      if (eventId) {
        await tx.eventInbox.upsert({
          where: { id: eventId },
          create: {
            id: eventId,
            producer,
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
          update: {
            processedAt: new Date(),
          },
        });
      }
    });

    return { processed: true, idempotent: false };
  }

  async handleOrderCreated(
    event: DomainEvent<any> | Record<string, any>,
  ): Promise<{ processed: boolean; idempotent: boolean }> {
    const rawData = (event as any).data ?? (event as any).payload ?? event;
    const workerUserId =
      rawData.workerUserId ?? rawData.workerId ?? (event as any).workerUserId;
    const orderId = rawData.orderId ?? (event as any).orderId;
    const eventId =
      (event as any).eventId ??
      (event as any).id ??
      (orderId ? `order-created-${orderId}` : null);
    const eventType = 'order.created';
    const producer =
      (event as any).producer ?? (event as any).source ?? 'order-service';

    if (!workerUserId || !orderId) {
      return { processed: false, idempotent: false };
    }

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing && existing.processedAt) {
        return { processed: true, idempotent: true };
      }
    }

    await this.db.$transaction(async (tx) => {
      // 1. Row-level lock on worker profile using SELECT ... FOR UPDATE or findFirst
      let worker: {
        id: string;
        userId: string;
        completedOrderCount: number;
        orderCountTotal: number;
      } | null = null;

      if (typeof (tx as any).$queryRaw === 'function') {
        const rows = await (tx as any).$queryRaw`
          SELECT id, user_id AS "userId", completed_order_count AS "completedOrderCount", order_count_total AS "orderCountTotal"
          FROM user_trust_service.worker_profiles
          WHERE id::text = ${workerUserId} OR user_id::text = ${workerUserId}
          LIMIT 1
          FOR UPDATE
        `;
        if (rows && rows.length > 0) {
          worker = rows[0];
        }
      }

      if (!worker && tx.workerProfile?.findFirst) {
        const found = await tx.workerProfile.findFirst({
          where: {
            OR: [{ id: workerUserId }, { userId: workerUserId }],
          },
        });
        if (found) {
          worker = {
            id: found.id,
            userId: found.userId,
            completedOrderCount: found.completedOrderCount ?? 0,
            orderCountTotal: found.orderCountTotal ?? 0,
          };
        }
      }

      if (!worker) {
        this.logger.warn(
          `WorkerProfile not found for worker identifier ${workerUserId} on order.created event (orderId=${orderId}). Rolling back for retry.`,
        );
        throw new WorkerProfileNotReadyException(
          `WorkerProfile not found for worker identifier ${workerUserId} on order.created event (orderId=${orderId})`,
        );
      }

      // 2. Projection contribution tracking per orderId
      let contribution = (tx as any).workerOrderContribution?.findUnique
        ? await (tx as any).workerOrderContribution.findUnique({
            where: { orderId },
          })
        : null;

      const hadTotal = contribution?.hasContributedTotal ?? false;
      const deltaTotal = hadTotal ? 0 : 1;

      if ((tx as any).workerOrderContribution?.upsert) {
        await (tx as any).workerOrderContribution.upsert({
          where: { orderId },
          create: {
            orderId,
            workerUserId: worker.userId,
            hasContributedTotal: true,
            hasContributedCompleted: false,
          },
          update: {
            hasContributedTotal: true,
            updatedAt: new Date(),
          },
        });
      }

      // 3. Atomic counter increment
      if (deltaTotal > 0) {
        if (typeof (tx as any).$executeRaw === 'function') {
          await (tx as any).$executeRaw`
            UPDATE user_trust_service.worker_profiles
            SET order_count_total = order_count_total + ${deltaTotal},
                updated_at = NOW()
            WHERE id = ${worker.id}::uuid
          `;
        }

        if (tx.workerProfile?.update) {
          await tx.workerProfile.update({
            where: { id: worker.id },
            data: {
              orderCountTotal: (worker.orderCountTotal || 0) + deltaTotal,
              updatedAt: new Date(),
            },
          });
        }

        this.logger.log(
          `Synchronized total orders for worker ${worker.userId}: deltaTotal=${deltaTotal}`,
        );
      }

      // 4. Record in EventInbox as processed only after business operations succeed
      if (eventId) {
        await tx.eventInbox.upsert({
          where: { id: eventId },
          create: {
            id: eventId,
            producer,
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
          update: {
            processedAt: new Date(),
          },
        });
      }
    });

    return { processed: true, idempotent: false };
  }

  async getUserAuthStatus(
    userId: string,
    roles: string[],
  ): Promise<{ exists: boolean; status: string; isProvisioned: boolean }> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: { customerProfile: true, workerProfile: true },
    });

    if (!user) {
      return { exists: false, status: 'none', isProvisioned: false };
    }

    const hasProfileRole =
      roles.includes(RegisterRole.CUSTOMER) ||
      roles.includes(RegisterRole.WORKER);

    return {
      exists: true,
      status: user.status,
      isProvisioned:
        (hasProfileRole || roles.includes(Role.ADMIN)) &&
        (!roles.includes(RegisterRole.CUSTOMER) ||
          Boolean(user.customerProfile)) &&
        (!roles.includes(RegisterRole.WORKER) || Boolean(user.workerProfile)),
    };
  }

  async getAllActiveUserIds(
    targetGroup?: 'ALL' | 'CUSTOMERS' | 'WORKERS',
  ): Promise<{ userIds: string[] }> {
    const where: any = { status: 'active' };

    if (targetGroup === 'CUSTOMERS') {
      where.customerProfile = { isNot: null };
    } else if (targetGroup === 'WORKERS') {
      where.workerProfile = { isNot: null };
    }

    const users = await this.db.user.findMany({
      where,
      select: { id: true },
    });

    return { userIds: users.map((u) => u.id) };
  }

  async getProfile(
    requestingUserId: string,
    targetUserId: string,
    userPermissions: string[] = [],
  ): Promise<unknown> {
    // Only allow reading own profile unless admin with user:read
    if (
      requestingUserId !== targetUserId &&
      !userPermissions.includes(StandardPermissions.USER_READ)
    ) {
      throw new ForbiddenException(
        'Endpoint profile chỉ cho đọc/sửa dữ liệu của chính userId',
      );
    }

    const user = await this.db.user.findUnique({
      where: { id: targetUserId },
      include: {
        customerProfile: true,
        workerProfile: {
          include: {
            serviceOfferings: true,
            serviceAreas: true,
            kycCases: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
        bankAccounts: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy thông tin người dùng');
    }

    return {
      statusCode: 200,
      message: 'Lấy thông tin hồ sơ thành công',
      data: {
        id: user.id,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        status: user.status,
        customerProfile: user.customerProfile,
        workerProfile: user.workerProfile,
        bankAccounts: user.bankAccounts,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    };
  }

  async getWorkerOrderSummary(
    workerUserId: string,
    callerRoles?: string[],
  ): Promise<unknown> {
    const worker = await this.db.workerProfile.findUnique({
      where: { userId: workerUserId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
            status: true,
          },
        },
        serviceOfferings: {
          where: { isActive: true },
          select: {
            title: true,
          },
          take: 1,
        },
      },
    });

    if (worker && worker.user?.status === 'active') {
      const rawHeadline = worker.serviceOfferings[0]?.title ?? null;
      const headline = isAdminRole(callerRoles)
        ? rawHeadline
        : sanitizePublicText(rawHeadline);
      return {
        statusCode: 200,
        message: 'Lấy thông tin hồ sơ thợ thành công',
        data: {
          workerUserId: worker.userId,
          fullName: worker.user.fullName,
          avatarUrl: worker.user.avatarUrl ?? null,
          averageRating:
            worker.ratingCount > 0 ? Number(worker.averageRating) : null,
          ratingCount: worker.ratingCount ?? 0,
          completedOrderCount: worker.completedOrderCount ?? 0,
          orderCountTotal:
            worker.orderCountTotal ?? worker.completedOrderCount ?? 0,
          headline,
        },
      };
    }

    const user = await this.db.user.findUnique({
      where: { id: workerUserId },
      select: {
        id: true,
        fullName: true,
        avatarUrl: true,
        status: true,
      },
    });

    if (!user || user.status !== 'active') {
      throw new NotFoundException('Không tìm thấy thông tin thợ');
    }

    return {
      statusCode: 200,
      message: 'Lấy thông tin hồ sơ thợ thành công',
      data: {
        workerUserId: user.id,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl ?? null,
        averageRating: null,
        ratingCount: 0,
        completedOrderCount: 0,
        orderCountTotal: 0,
        headline: null,
      },
    };
  }

  async updateProfile(
    requestingUserId: string,
    targetUserId: string,
    dto: UpdateProfileDto,
    userPermissions: string[] = [],
  ): Promise<unknown> {
    // Only allow updating own profile unless admin with user:manage
    if (
      requestingUserId !== targetUserId &&
      !userPermissions.includes(StandardPermissions.USER_MANAGE)
    ) {
      throw new ForbiddenException(
        'Endpoint profile chỉ cho đọc/sửa dữ liệu của chính userId',
      );
    }

    const existing = await this.db.user.findUnique({
      where: { id: targetUserId },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy thông tin người dùng');
    }

    const now = new Date();
    const updateUserData: any = {
      updatedAt: now,
    };
    if (dto.fullName !== undefined) {
      updateUserData.fullName = dto.fullName.trim();
    }
    if (dto.avatarUrl !== undefined) {
      updateUserData.avatarUrl = dto.avatarUrl?.trim() || null;
    }

    let updatedCustomerProfile: any = null;
    if (dto.bio !== undefined) {
      if (containsContactInformation(dto.bio)) {
        throw new BadRequestException(
          'Tiểu sử không được chứa thông tin liên hệ cá nhân (số điện thoại, email, liên kết hoặc mạng xã hội).',
        );
      }
      updatedCustomerProfile = await this.db.customerProfile.upsert({
        where: { userId: targetUserId },
        update: {
          bio: dto.bio?.trim() || null,
          updatedAt: now,
        },
        create: {
          id: crypto.randomUUID(),
          userId: targetUserId,
          bio: dto.bio?.trim() || null,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    const updated = await this.db.user.update({
      where: { id: targetUserId },
      data: updateUserData,
      include: {
        customerProfile: true,
        workerProfile: {
          include: {
            serviceOfferings: true,
            serviceAreas: true,
            kycCases: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
        bankAccounts: true,
      },
    });

    return {
      statusCode: 200,
      message: 'Cập nhật hồ sơ thành công',
      data: {
        id: updated.id,
        fullName: updated.fullName,
        avatarUrl: updated.avatarUrl,
        status: updated.status,
        customerProfile: updatedCustomerProfile || updated.customerProfile,
        workerProfile: updated.workerProfile,
        bankAccounts: updated.bankAccounts,
        updatedAt: updated.updatedAt,
      },
    };
  }

  async uploadAvatar(
    userId: string,
    file: Express.Multer.File,
  ): Promise<unknown> {
    if (!this.cloudinaryService) {
      throw new BadRequestException(
        'Dịch vụ upload ảnh Cloudinary chưa được cấu hình',
      );
    }

    const existing = await this.db.user.findUnique({
      where: { id: userId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thông tin người dùng');
    }

    const uploadResult = await this.cloudinaryService.uploadImage(file);
    const now = new Date();

    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        avatarUrl: uploadResult.url,
        updatedAt: now,
      },
      include: {
        customerProfile: true,
        workerProfile: true,
      },
    });

    return {
      statusCode: 200,
      message: 'Cập nhật ảnh đại diện thành công',
      data: {
        id: updated.id,
        fullName: updated.fullName,
        avatarUrl: updated.avatarUrl,
        asset: uploadResult,
        updatedAt: updated.updatedAt,
      },
    };
  }

  async getBankAccounts(userId: string): Promise<unknown> {
    const accounts = await this.db.userBankAccount.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return {
      statusCode: 200,
      message: 'Lấy danh sách tài khoản ngân hàng thành công',
      data: accounts,
    };
  }

  async addBankAccount(
    userId: string,
    dto: CreateBankAccountDto,
  ): Promise<unknown> {
    const existingCount = await this.db.userBankAccount.count({
      where: { userId },
    });

    const isDefault = dto.isDefault ?? existingCount === 0;
    const now = new Date();

    const created = await this.db.$transaction(async (tx) => {
      if (isDefault && existingCount > 0) {
        await tx.userBankAccount.updateMany({
          where: { userId },
          data: { isDefault: false, updatedAt: now },
        });
      }

      return tx.userBankAccount.create({
        data: {
          id: crypto.randomUUID(),
          userId,
          bankCode: dto.bankCode.trim().toUpperCase(),
          bankName: dto.bankName.trim(),
          accountNumber: dto.accountNumber.trim(),
          accountHolderName: dto.accountHolderName.trim().toUpperCase(),
          isDefault,
          createdAt: now,
          updatedAt: now,
        },
      });
    });

    return {
      statusCode: 201,
      message: 'Thêm tài khoản ngân hàng thành công',
      data: created,
    };
  }

  async listUsers(query: ListUsersDto): Promise<unknown> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {};

    const statusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.status),
    );
    if (statusFilter) {
      where.status = statusFilter;
    }

    if (query.role === 'customer') {
      where.customerProfile = { isNot: null };
    } else if (query.role === 'worker') {
      where.workerProfile = { isNot: null };
    }

    if (query.search && query.search.trim().length > 0) {
      const searchTrim = query.search.trim();
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          searchTrim,
        );

      if (isUuid) {
        where.OR = [
          { id: searchTrim },
          { fullName: { contains: searchTrim, mode: 'insensitive' } },
        ];
      } else {
        where.fullName = { contains: searchTrim, mode: 'insensitive' };
      }
    }

    const [total, users] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customerProfile: true,
          workerProfile: {
            select: {
              id: true,
              status: true,
              averageRating: true,
              ratingCount: true,
              completedOrderCount: true,
              orderCountTotal: true,
              verifiedAt: true,
              approvedAt: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          bankAccounts: {
            select: {
              id: true,
              bankCode: true,
              bankName: true,
              accountNumber: true,
              accountHolderName: true,
              isDefault: true,
            },
          },
        },
      }),
    ]);

    const items = users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl,
      status: u.status,
      roles: [
        ...(u.customerProfile ? ['customer'] : []),
        ...(u.workerProfile ? ['worker'] : []),
      ],
      customerProfile: u.customerProfile
        ? {
            id: u.customerProfile.id,
            bio: u.customerProfile.bio,
            createdAt: u.customerProfile.createdAt,
            updatedAt: u.customerProfile.updatedAt,
          }
        : null,
      workerProfile: u.workerProfile,
      bankAccounts: u.bankAccounts,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));

    const totalPages = Math.ceil(total / limit);

    return {
      statusCode: HttpStatus.OK,
      message: 'Lấy danh sách người dùng thành công',
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async deleteBankAccount(userId: string, accountId: string): Promise<unknown> {
    const account = await this.db.userBankAccount.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new NotFoundException('Không tìm thấy tài khoản ngân hàng');
    }

    await this.db.userBankAccount.delete({
      where: { id: accountId },
    });

    return {
      statusCode: 200,
      message: 'Xóa tài khoản ngân hàng thành công',
    };
  }

  async submitKyc(userId: string, dto?: SubmitKycDto): Promise<unknown> {
    const now = new Date();
    return this.db.$transaction(async (tx: any) => {
      let worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        let user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) {
          user = await tx.user.create({
            data: {
              id: userId,
              fullName: 'HandyGo Worker',
              status: 'active',
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        worker = await tx.workerProfile.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            status: 'pending_kyc',
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        worker = await tx.workerProfile.update({
          where: { id: worker.id },
          data: {
            status: 'pending_kyc',
            updatedAt: now,
          },
        });
      }

      const maskedId = dto?.idNumber ? maskIdNumber(dto.idNumber) : null;
      const kycCase = await tx.kycCase.create({
        data: {
          id: crypto.randomUUID(),
          workerProfileId: worker.id,
          idDocumentType: dto?.idDocumentType || 'CCCD',
          idNumberMasked: maskedId,
          documentFrontRef: dto?.documentFrontRef || '',
          documentBackRef: dto?.documentBackRef || null,
          selfieRef: dto?.selfieRef || '',
          status: 'submitted',
          submittedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });

      return {
        statusCode: 201,
        message: 'Hồ sơ xác minh danh tính đã được tiếp nhận (đang chờ xử lý)',
        data: {
          workerProfile: worker,
          kycCase,
        },
      };
    });
  }

  async getMyKycStatus(userId: string): Promise<unknown> {
    const worker = await this.db.workerProfile.findUnique({
      where: { userId },
      include: {
        kycCases: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!worker) {
      return {
        statusCode: 200,
        data: {
          workerStatus: 'draft',
          latestKycCase: null,
        },
      };
    }

    return {
      statusCode: 200,
      data: {
        workerStatus: worker.status,
        latestKycCase: worker.kycCases[0] || null,
      },
    };
  }

  async handleKycPending(
    event: DomainEvent<any>,
  ): Promise<{ processed: boolean }> {
    const { eventId, producer } = event;
    const payload = (event as any).data || event;
    const eventType = 'kyc.pending';

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing) {
        return { processed: true };
      }
    }

    const userId = payload?.userId;
    if (!userId) {
      return { processed: false };
    }

    await this.db.$transaction(async (tx: any) => {
      if (eventId) {
        await tx.eventInbox.create({
          data: {
            id: eventId,
            producer: producer || 'ai-service',
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
        });
      }

      const now = new Date();
      let worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        let user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) {
          user = await tx.user.create({
            data: {
              id: userId,
              fullName: 'HandyGo Worker',
              status: 'active',
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        worker = await tx.workerProfile.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            status: 'pending_kyc',
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        await tx.workerProfile.update({
          where: { id: worker.id },
          data: { status: 'pending_kyc', updatedAt: now },
        });
      }

      const activeCase = await tx.kycCase.findFirst({
        where: {
          workerProfileId: worker.id,
          status: { in: ['draft', 'submitted'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (activeCase) {
        await tx.kycCase.update({
          where: { id: activeCase.id },
          data: {
            status: 'draft',
            updatedAt: now,
          },
        });
      } else {
        await tx.kycCase.create({
          data: {
            id: crypto.randomUUID(),
            workerProfileId: worker.id,
            idDocumentType: 'CCCD',
            documentFrontRef: '',
            selfieRef: '',
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          },
        });
      }
    });

    this.logger.log(`KYC pending recorded for user ${userId}`);
    return { processed: true };
  }

  async handleKycSubmitted(
    event: DomainEvent<any>,
  ): Promise<{ processed: boolean }> {
    const payload = (event as any).data || event;
    if (payload.ocr || payload.faceVerification) {
      return this.handleKycReviewing(event);
    }

    const { eventId, producer } = event;
    const eventType = 'kyc.submitted';

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing) {
        return { processed: true };
      }
    }

    const userId = payload?.userId;
    if (!userId) {
      return { processed: false };
    }

    await this.db.$transaction(async (tx: any) => {
      if (eventId) {
        await tx.eventInbox.create({
          data: {
            id: eventId,
            producer: producer || 'ai-service',
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
        });
      }

      const now = new Date();
      let worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        let user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) {
          user = await tx.user.create({
            data: {
              id: userId,
              fullName: 'HandyGo Worker',
              status: 'active',
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        worker = await tx.workerProfile.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            status: 'pending_kyc',
            createdAt: now,
            updatedAt: now,
          },
        });
      }

      const activeCase = await tx.kycCase.findFirst({
        where: {
          workerProfileId: worker.id,
          status: { in: ['draft', 'submitted'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (activeCase) {
        await tx.kycCase.update({
          where: { id: activeCase.id },
          data: {
            status: 'submitted',
            submittedAt: activeCase.submittedAt || now,
            updatedAt: now,
          },
        });
      } else {
        await tx.kycCase.create({
          data: {
            id: crypto.randomUUID(),
            workerProfileId: worker.id,
            idDocumentType: 'CCCD',
            documentFrontRef: '',
            selfieRef: '',
            status: 'submitted',
            submittedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        });
      }
    });

    this.logger.log(`KYC submitted recorded for user ${userId}`);
    return { processed: true };
  }

  async handleKycReviewing(
    event: DomainEvent<any>,
  ): Promise<{ processed: boolean }> {
    const { eventId, producer } = event;
    const payload = (event as any).data || event;
    const eventType = 'kyc.reviewing';

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing) {
        return { processed: true };
      }
    }

    const userId = payload?.userId;
    if (!userId) {
      return { processed: false };
    }

    await this.db.$transaction(async (tx: any) => {
      if (eventId) {
        await tx.eventInbox.create({
          data: {
            id: eventId,
            producer: producer || 'ai-service',
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
        });
      }

      const now = new Date();
      let worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        let user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) {
          user = await tx.user.create({
            data: {
              id: userId,
              fullName: 'HandyGo Worker',
              status: 'active',
              createdAt: now,
              updatedAt: now,
            },
          });
        }
        worker = await tx.workerProfile.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            status: 'under_review',
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        await tx.workerProfile.update({
          where: { id: worker.id },
          data: { status: 'under_review', updatedAt: now },
        });
      }

      const ocr = payload.ocr || {};
      const faceVerification = payload.faceVerification || {};
      const rawIdNumber = ocr.id || ocr.card_id || ocr.id_number || 'CCCD';
      const maskedId = maskIdNumber(rawIdNumber) || 'CCCD';
      const frontRef = faceVerification.cropfromCCCD || ocr.image_url || '';
      const selfieRef = faceVerification.selfie_image || '';
      const similarity = faceVerification.similarity
        ? Number(faceVerification.similarity)
        : null;

      const activeCase = await tx.kycCase.findFirst({
        where: {
          workerProfileId: worker.id,
          status: { in: ['draft', 'submitted', 'reviewing'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      const defaultNote =
        payload.reviewNote ||
        'Đã hoàn thành đối sánh AI, đang chờ quản trị viên xem xét';

      if (activeCase) {
        await tx.kycCase.update({
          where: { id: activeCase.id },
          data: {
            status: 'reviewing',
            idDocumentType: 'CCCD',
            idNumberMasked: maskedId,
            documentFrontRef: frontRef || activeCase.documentFrontRef,
            selfieRef: selfieRef || activeCase.selfieRef,
            aiSimilarityScore: similarity ?? activeCase.aiSimilarityScore,
            reviewNote: defaultNote,
            submittedAt: activeCase.submittedAt || now,
            updatedAt: now,
          },
        });
      } else {
        await tx.kycCase.create({
          data: {
            id: crypto.randomUUID(),
            workerProfileId: worker.id,
            idDocumentType: 'CCCD',
            idNumberMasked: maskedId,
            documentFrontRef: frontRef,
            selfieRef: selfieRef,
            status: 'reviewing',
            aiSimilarityScore: similarity,
            reviewNote: defaultNote,
            submittedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        });
      }
    });

    this.logger.log(`KYC reviewing processed for user ${userId}`);
    return { processed: true };
  }

  async handleKycCompleted(
    event: DomainEvent<any>,
  ): Promise<{ processed: boolean }> {
    const { eventId, producer } = event;
    const payload = (event as any).data || event;
    const eventType = 'kyc.completed';

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing) {
        return { processed: true };
      }
    }

    const userId = payload?.userId;
    if (!userId) {
      return { processed: false };
    }

    await this.db.$transaction(async (tx: any) => {
      if (eventId) {
        await tx.eventInbox.create({
          data: {
            id: eventId,
            producer: producer || 'ai-service',
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
        });
      }

      const now = new Date();
      const worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        this.logger.warn(
          `Worker profile not found for user ${userId} in ${eventType}`,
        );
        return;
      }

      let caseToUpdate: any = null;

      if (payload?.kycCaseId) {
        // [P2] Event đã chỉ rõ kycCaseId -> chỉ kiểm tra đúng case đó, tuyệt đối không fallback sang active case
        const targetCase = await tx.kycCase.findUnique({
          where: { id: payload.kycCaseId },
        });

        if (!targetCase) {
          this.logger.warn(
            `[${eventType}] KycCase ${payload.kycCaseId} not found for user ${userId}. Ignoring event.`,
          );
          return;
        }

        if (targetCase.workerProfileId !== worker.id) {
          this.logger.warn(
            `[${eventType}] KycCase ${payload.kycCaseId} belongs to worker ${targetCase.workerProfileId}, not ${worker.id}. Ignoring.`,
          );
          return;
        }

        // [P1] Chặn sự kiện kyc.completed đến muộn ghi đè quyết định KYC:
        // Cả hai trạng thái cuối (approved, rejected) đều không được cập nhật lại, và không đổi WorkerProfile!
        if (
          targetCase.status === 'approved' ||
          targetCase.status === 'rejected'
        ) {
          this.logger.log(
            `[${eventType}] KycCase ${targetCase.id} is already in final state '${targetCase.status}'. Skipping.`,
          );
          return;
        }

        caseToUpdate = targetCase;
      } else {
        // Chỉ fallback tìm active case khi event KHÔNG có kycCaseId (legacy event)
        const activeCase = await tx.kycCase.findFirst({
          where: {
            workerProfileId: worker.id,
            status: { in: ['draft', 'submitted', 'reviewing'] },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (!activeCase) {
          this.logger.log(
            `[${eventType}] No active KYC case in draft/submitted/reviewing for worker ${worker.id}. Skipping.`,
          );
          return;
        }

        caseToUpdate = activeCase;
      }

      // [P1] Conditional update nguyên tử: chỉ cập nhật nếu case vẫn đang ở trạng thái reviewing/submitted/draft và đúng version
      const updateResult = await tx.kycCase.updateMany({
        where: {
          id: caseToUpdate.id,
          status: { in: ['draft', 'submitted', 'reviewing'] },
          version: caseToUpdate.version,
        },
        data: {
          status: 'approved',
          reviewedAt: now,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateResult.count !== 1) {
        this.logger.warn(
          `[${eventType}] KycCase ${caseToUpdate.id} was concurrently modified or reviewed by Admin (version mismatch/finalized). Skipping WorkerProfile transition.`,
        );
        return;
      }

      await tx.workerProfile.update({
        where: { id: worker.id },
        data: {
          status: 'verified',
          verifiedAt: now,
          approvedAt: now,
          updatedAt: now,
        },
      });
    });

    this.logger.log(`KYC completed (approved) processed for user ${userId}`);
    return { processed: true };
  }

  async handleKycFailed(
    event: DomainEvent<any>,
  ): Promise<{ processed: boolean }> {
    const { eventId, producer } = event;
    const payload = (event as any).data || event;
    const eventType = 'kyc.failed';

    if (eventId) {
      const existing = await this.db.eventInbox.findUnique({
        where: { id: eventId },
      });
      if (existing) {
        return { processed: true };
      }
    }

    const userId = payload?.userId;
    if (!userId) {
      return { processed: false };
    }

    await this.db.$transaction(async (tx: any) => {
      if (eventId) {
        await tx.eventInbox.create({
          data: {
            id: eventId,
            producer: producer || 'ai-service',
            eventType,
            payload: JSON.parse(JSON.stringify(event)),
            receivedAt: new Date(),
            processedAt: new Date(),
          },
        });
      }

      const now = new Date();
      const worker = await tx.workerProfile.findUnique({
        where: { userId },
      });

      if (!worker) {
        this.logger.warn(
          `Worker profile not found for user ${userId} in ${eventType}`,
        );
        return;
      }

      const reason =
        payload?.reason ||
        payload?.note ||
        payload?.message ||
        'Xác minh AI không thành công';
      const similarity = payload?.similarity
        ? Number(payload.similarity)
        : null;
      let caseToUpdate: any = null;

      // 1. Nếu payload có kycCaseId cụ thể, kiểm tra đúng hồ sơ đó
      if (payload?.kycCaseId) {
        const targetCase = await tx.kycCase.findUnique({
          where: { id: payload.kycCaseId },
        });

        if (!targetCase) {
          // [P2] Event đã chỉ rõ kycCaseId nhưng không tìm thấy -> log cảnh báo và bỏ qua, tuyệt đối không fallback sang case khác!
          this.logger.warn(
            `[${eventType}] KycCase ${payload.kycCaseId} not found for user ${userId}. Ignoring event.`,
          );
          return;
        }

        // Đảm bảo case thuộc đúng worker
        if (targetCase.workerProfileId !== worker.id) {
          this.logger.warn(
            `[${eventType}] KycCase ${payload.kycCaseId} belongs to worker ${targetCase.workerProfileId}, not ${worker.id}. Ignoring.`,
          );
          return;
        }

        // [P1] Nếu case đã ở trạng thái kết thúc (rejected hoặc approved), không cập nhật lại
        // và [P1] KHÔNG được chuyển trạng thái WorkerProfile (ví dụ: hồ sơ cũ rejected không được làm thợ đã verified bị rejected)!
        if (
          targetCase.status === 'rejected' ||
          targetCase.status === 'approved'
        ) {
          this.logger.log(
            `[${eventType}] KycCase ${targetCase.id} is already in final state '${targetCase.status}'. Skipping.`,
          );
          return;
        }

        caseToUpdate = targetCase;
      } else {
        // Chỉ fallback tìm active case khi event thực sự KHÔNG có kycCaseId (legacy event)
        const activeCase = await tx.kycCase.findFirst({
          where: {
            workerProfileId: worker.id,
            status: { in: ['draft', 'submitted', 'reviewing'] },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (!activeCase) {
          this.logger.log(
            `[${eventType}] No active KYC case in draft/submitted/reviewing for worker ${worker.id}. Skipping.`,
          );
          return;
        }

        caseToUpdate = activeCase;
      }

      // [P1] Conditional update nguyên tử: chỉ cập nhật nếu case vẫn đang ở trạng thái reviewing/submitted/draft và đúng version
      const updateResult = await tx.kycCase.updateMany({
        where: {
          id: caseToUpdate.id,
          status: { in: ['draft', 'submitted', 'reviewing'] },
          version: caseToUpdate.version,
        },
        data: {
          status: 'rejected',
          reviewNote: reason,
          aiSimilarityScore: similarity ?? caseToUpdate.aiSimilarityScore,
          reviewedAt: now,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateResult.count !== 1) {
        this.logger.warn(
          `[${eventType}] KycCase ${caseToUpdate.id} was concurrently modified or reviewed by Admin (version mismatch/finalized). Skipping WorkerProfile transition.`,
        );
        return;
      }

      await tx.workerProfile.update({
        where: { id: worker.id },
        data: { status: 'rejected', updatedAt: now },
      });
    });

    this.logger.log(
      `KYC failed processed for user ${userId}: ${payload?.reason || 'unspecified'}`,
    );
    return { processed: true };
  }

  async listKycCases(status?: string | string[], page = 1, limit = 20) {
    const take = Math.max(1, Math.min(100, Number(limit) || 20));
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;

    const where: any = {};
    const statusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(status),
    );
    if (statusFilter) {
      where.status = statusFilter;
    }

    const [cases, total] = await Promise.all([
      this.db.kycCase.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          workerProfile: {
            include: {
              user: true,
            },
          },
          reviewer: true,
        },
      }),
      this.db.kycCase.count({ where }),
    ]);

    return {
      statusCode: 200,
      data: cases,
      pagination: {
        page: Number(page) || 1,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async getKycCase(id: string) {
    const kycCase = await this.db.kycCase.findUnique({
      where: { id },
      include: {
        workerProfile: {
          include: {
            user: true,
          },
        },
        reviewer: true,
      },
    });

    if (!kycCase) {
      throw new NotFoundException('Không tìm thấy hồ sơ KYC.');
    }

    return {
      statusCode: 200,
      data: kycCase,
    };
  }

  async reviewKycCase(
    adminUserId: string,
    kycCaseId: string,
    decision: 'approved' | 'rejected',
    note?: string,
  ) {
    const kycCase = await this.db.kycCase.findUnique({
      where: { id: kycCaseId },
      include: { workerProfile: true },
    });

    if (!kycCase) {
      throw new NotFoundException('Không tìm thấy hồ sơ KYC.');
    }

    if (kycCase.status !== 'reviewing') {
      throw new BadRequestException(
        `Chỉ có thể phê duyệt hoặc từ chối hồ sơ KYC khi ở trạng thái 'reviewing'. Trạng thái hiện tại: '${kycCase.status}'.`,
      );
    }

    const now = new Date();
    const isApproved = decision === 'approved';

    const updated = await this.db.$transaction(async (tx: any) => {
      const updateResult = await tx.kycCase.updateMany({
        where: {
          id: kycCaseId,
          status: 'reviewing',
          version: kycCase.version,
        },
        data: {
          status: isApproved ? 'approved' : 'rejected',
          reviewedByUserId: adminUserId,
          reviewedAt: now,
          reviewNote: note || null,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateResult.count !== 1) {
        throw new ConflictException(
          'Hồ sơ KYC đã được xử lý bởi một quản trị viên khác hoặc dữ liệu đã bị thay đổi đồng thời.',
        );
      }

      const updatedCase = (await tx.kycCase.findUnique({
        where: { id: kycCaseId },
        include: { workerProfile: true },
      }))!;

      await tx.workerProfile.update({
        where: { id: kycCase.workerProfileId },
        data: {
          status: isApproved ? 'verified' : 'rejected',
          verifiedAt: isApproved ? now : undefined,
          approvedAt: isApproved ? now : undefined,
          updatedAt: now,
        },
      });

      return updatedCase;
    });

    if (this.rabbitmq) {
      const pattern = isApproved ? 'kyc.completed' : 'kyc.failed';
      await this.rabbitmq.emit(pattern, {
        kycCaseId,
        workerProfileId: kycCase.workerProfileId,
        decision,
        reviewedBy: adminUserId,
        reviewedAt: now.toISOString(),
        note,
      });
    }

    return {
      statusCode: 200,
      message: isApproved ? 'Đã phê duyệt KYC thành công' : 'Đã từ chối KYC',
      data: updated,
    };
  }

  /**
   * Internal candidate discovery for Matching Service.
   * Adheres to microservice data boundaries and MATCHING_DATA_CONTRACTS.md.
   */
  async findWorkerCandidates(params: {
    serviceId: string;
    latitude: number;
    longitude: number;
    customerUserId?: string;
  }): Promise<WorkerCandidateDto[]> {
    const { serviceId, latitude, longitude, customerUserId } = params;

    const workers = await this.db.workerProfile.findMany({
      where: {
        status: 'verified',
        user: {
          status: 'active',
          ...(customerUserId ? { id: { not: customerUserId } } : {}),
        },
        serviceOfferings: {
          some: {
            serviceId,
            isActive: true,
          },
        },
        serviceAreas: {
          some: {
            isActive: true,
          },
        },
        kycCases: {
          some: {
            status: 'approved',
          },
        },
      },
      include: {
        user: true,
        serviceOfferings: {
          where: { serviceId, isActive: true },
        },
        serviceAreas: {
          where: { isActive: true },
        },
      },
    });

    const candidates: WorkerCandidateDto[] = [];

    for (const worker of workers) {
      const offering = worker.serviceOfferings[0];
      if (!offering) continue;

      let minDistance = Infinity;
      let matchedArea: (typeof worker.serviceAreas)[0] | null = null;

      for (const area of worker.serviceAreas) {
        const areaLat = Number(area.latitude);
        const areaLon = Number(area.longitude);
        const radius = Number(area.radiusKm);

        // Haversine formula
        const R = 6371;
        const dLat = (areaLat - latitude) * (Math.PI / 180);
        const dLon = (areaLon - longitude) * (Math.PI / 180);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(latitude * (Math.PI / 180)) *
            Math.cos(areaLat * (Math.PI / 180)) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const dist = R * c;

        if (dist <= radius && dist < minDistance) {
          minDistance = dist;
          matchedArea = area;
        }
      }

      if (matchedArea && minDistance !== Infinity) {
        candidates.push({
          workerUserId: worker.userId,
          workerProfileId: worker.id,
          offeringTitle: offering.title || '',
          offeringDescription: offering.description || '',
          experienceYears: offering.experienceYears || 0,
          centerLatitude: Number(matchedArea.latitude),
          centerLongitude: Number(matchedArea.longitude),
          radiusKm: Number(matchedArea.radiusKm),
          distanceKm: Math.round(minDistance * 100) / 100,
          averageRating: Number(worker.averageRating),
          ratingCount: worker.ratingCount,
          completedOrderCount: worker.completedOrderCount,
        });
      }
    }

    return candidates;
  }

  /**
   * Internal worker match profile lookup for worker job discovery.
   */
  async getWorkerMatchProfile(workerUserId: string): Promise<{
    workerUserId: string;
    workerProfileId: string;
    isVerified: boolean;
    serviceIds: string[];
    serviceAreas: Array<{
      latitude: number;
      longitude: number;
      radiusKm: number;
    }>;
  } | null> {
    const worker = await this.db.workerProfile.findUnique({
      where: { userId: workerUserId },
      include: {
        user: true,
        serviceOfferings: {
          where: { isActive: true },
        },
        serviceAreas: {
          where: { isActive: true },
        },
        kycCases: {
          where: { status: 'approved' },
        },
      },
    });

    if (!worker || worker.user.status !== 'active') {
      return null;
    }

    const hasApprovedKyc = worker.kycCases.length > 0;
    const isVerified = worker.status === 'verified' && hasApprovedKyc;

    return {
      workerUserId: worker.userId,
      workerProfileId: worker.id,
      isVerified,
      serviceIds: worker.serviceOfferings.map((o: any) => o.serviceId),
      serviceAreas: worker.serviceAreas.map((a: any) => ({
        latitude: Number(a.latitude),
        longitude: Number(a.longitude),
        radiusKm: Number(a.radiusKm),
      })),
    };
  }

  async getWorkersBatchSummary(userIds: string[]): Promise<any[]> {
    if (!userIds || userIds.length === 0) return [];
    const workers = await this.db.workerProfile.findMany({
      where: {
        userId: { in: userIds },
      },
      include: {
        user: true,
      },
    });

    return workers.map((w) => {
      const completedOrderCount = w.completedOrderCount || 0;
      const orderCountTotal = w.orderCountTotal || completedOrderCount;
      const completionRate =
        orderCountTotal > 0
          ? Math.round((completedOrderCount / orderCountTotal) * 100)
          : completedOrderCount > 0
            ? 100
            : 0;

      return {
        workerId: w.userId,
        workerUserId: w.userId,
        fullName: w.user.fullName,
        avatarUrl: w.user.avatarUrl,
        averageRating: Number(w.averageRating || 5.0),
        ratingCount: w.ratingCount || 0,
        completedOrderCount,
        orderCountTotal,
        completionRate,
        status: w.status,
      };
    });
  }

  /**
   * Lấy hồ sơ công khai của thợ (Public Profile) dành cho khách hàng
   * xem khi nhận gợi ý từ AI Matching hoặc nhận báo giá từ Bidding.
   */
  async getWorkerPublicProfile(
    workerIdentifier: string,
    currentUserId?: string,
    callerRoles?: string[],
  ): Promise<unknown> {
    let workerWhere: any;
    if (workerIdentifier === 'me') {
      if (!currentUserId) {
        throw new BadRequestException(
          'Bạn cần đăng nhập để xem hồ sơ của mình',
        );
      }
      workerWhere = { userId: currentUserId };
    } else {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          workerIdentifier,
        );

      if (!isUuid) {
        throw new BadRequestException(
          'Mã định danh thợ không đúng định dạng UUID',
        );
      }
      workerWhere = {
        OR: [{ id: workerIdentifier }, { userId: workerIdentifier }],
      };
    }

    const worker = await this.db.workerProfile.findFirst({
      where: workerWhere,
      include: {
        user: {
          include: {
            customerProfile: true,
          },
        },
        serviceOfferings: {
          orderBy: { createdAt: 'desc' },
        },
        serviceAreas: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!worker || worker.user.status === 'deleted') {
      throw new NotFoundException(
        'Không tìm thấy thông tin thợ hoặc tài khoản đã bị xóa',
      );
    }

    // Lấy phân bố số sao (1-5 sao)
    const ratingGroups = await this.db.workerReview.groupBy({
      by: ['rating'],
      where: {
        workerUserId: worker.userId,
        status: 'published',
      },
      _count: {
        rating: true,
      },
    });

    const ratingDistribution: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    for (const g of ratingGroups) {
      if (g.rating >= 1 && g.rating <= 5) {
        ratingDistribution[g.rating] = g._count.rating;
      }
    }

    // Lấy 5 nhận xét gần nhất đã được phê duyệt (status: published) kèm media
    const recentReviews = await this.db.workerReview.findMany({
      where: {
        workerUserId: worker.userId,
        status: 'published',
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      include: {
        media: {
          orderBy: { createdAt: 'asc' },
        },
        customer: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    const averageRatingNum =
      worker.ratingCount > 0
        ? Number(Number(worker.averageRating).toFixed(2))
        : 0;

    const isAdmin = isAdminRole(callerRoles);
    const rawHeadline =
      worker.serviceOfferings.find((s) => s.isActive)?.title ||
      worker.serviceOfferings[0]?.title ||
      'Thợ kỹ thuật chuyên nghiệp';
    const headline = isAdmin
      ? rawHeadline
      : (sanitizePublicText(rawHeadline) ?? rawHeadline);

    const rawPhone =
      (await this.authClient?.getUserPhone(worker.userId)) ?? null;
    const phone = isAdmin ? rawPhone : maskPhone(rawPhone);
    const rawBio = worker.user.customerProfile?.bio ?? null;
    const bio = isAdmin ? rawBio : sanitizePublicText(rawBio);

    return {
      statusCode: 200,
      data: {
        id: worker.id,
        userId: worker.userId,
        fullName: worker.user.fullName,
        avatarUrl: worker.user.avatarUrl,
        bio,
        phone,
        headline,
        status: worker.status,
        isVerified: worker.status === 'verified',
        verifiedAt: worker.verifiedAt,
        approvedAt: worker.approvedAt,
        memberSince: worker.createdAt,
        stats: {
          averageRating: averageRatingNum,
          ratingCount: worker.ratingCount,
          completedOrderCount: worker.completedOrderCount,
          orderCountTotal: worker.orderCountTotal,
          ratingDistribution,
        },
        services: worker.serviceOfferings.map((s) => ({
          id: s.id,
          serviceId: s.serviceId,
          title: isAdmin ? s.title : sanitizePublicText(s.title),
          description: isAdmin
            ? s.description
            : sanitizePublicText(s.description),
          experienceYears: s.experienceYears ?? 0,
          isActive: s.isActive,
        })),
        serviceAreas: worker.serviceAreas.map((a) => ({
          id: a.id,
          latitude: Number(a.latitude),
          longitude: Number(a.longitude),
          radiusKm: Number(a.radiusKm),
          isActive: a.isActive,
        })),
        recentReviews: recentReviews.map((r) => ({
          id: r.id,
          orderId: r.orderId,
          rating: r.rating,
          attitudeRating: r.attitudeRating,
          qualityRating: r.qualityRating,
          speedRating: r.speedRating,
          comment: r.comment,
          createdAt: r.createdAt,
          customer: {
            id: r.customer.id,
            fullName: r.customer.fullName,
            avatarUrl: r.customer.avatarUrl,
          },
          media: (r.media || []).map((m: any) => ({
            id: m.id,
            mediaType: m.mediaType,
            mediaUrl: m.mediaUrl,
            thumbnailUrl: m.thumbnailUrl,
            createdAt: m.createdAt,
          })),
        })),
      },
    };
  }

  /**
   * Lấy danh sách đánh giá nhận xét của thợ có hỗ trợ phân trang và lọc theo số sao
   * Hỗ trợ khi khách xem hồ sơ thợ qua đấu giá hoặc thợ tự xem của chính mình.
   */
  async getWorkerReviews(
    workerIdentifier: string,
    query: ListWorkerReviewsDto,
    currentUserId?: string,
  ): Promise<unknown> {
    let workerWhere: any;
    if (workerIdentifier === 'me') {
      if (!currentUserId) {
        throw new BadRequestException(
          'Bạn cần đăng nhập để xem đánh giá của mình',
        );
      }
      workerWhere = { userId: currentUserId };
    } else {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          workerIdentifier,
        );

      if (!isUuid) {
        throw new BadRequestException(
          'Mã định danh thợ không đúng định dạng UUID',
        );
      }
      workerWhere = {
        OR: [{ id: workerIdentifier }, { userId: workerIdentifier }],
      };
    }

    const worker = await this.db.workerProfile.findFirst({
      where: workerWhere,
      select: {
        id: true,
        userId: true,
        averageRating: true,
        ratingCount: true,
        user: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    if (!worker) {
      throw new NotFoundException('Không tìm thấy thông tin thợ');
    }

    const take = Math.max(1, Math.min(50, Number(query.limit) || 10));
    const skip = (Math.max(1, Number(query.page) || 1) - 1) * take;

    const where: any = {
      workerUserId: worker.userId,
      status: 'published',
    };

    if (query.rating !== undefined && query.rating !== null) {
      where.rating = Number(query.rating);
    }

    if (query.hasMedia === true || (query.hasMedia as any) === 'true') {
      where.media = {
        some: {},
      };
    } else if (
      query.hasMedia === false ||
      (query.hasMedia as any) === 'false'
    ) {
      where.media = {
        none: {},
      };
    }

    let orderBy: any;
    if (query.sortBy === 'highest_rating') {
      orderBy = [{ rating: 'desc' }, { createdAt: 'desc' }];
    } else if (query.sortBy === 'lowest_rating') {
      orderBy = [{ rating: 'asc' }, { createdAt: 'desc' }];
    } else if (query.sortBy === 'oldest') {
      orderBy = [{ createdAt: 'asc' }];
    } else {
      orderBy = [{ createdAt: 'desc' }];
    }

    // Lấy phân bố số sao (1-5 sao)
    const ratingGroups =
      typeof this.db.workerReview?.groupBy === 'function'
        ? (await this.db.workerReview.groupBy({
            by: ['rating'],
            where: {
              workerUserId: worker.userId,
              status: 'published',
            },
            _count: {
              rating: true,
            },
          })) || []
        : [];

    const ratingDistribution: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    if (Array.isArray(ratingGroups)) {
      for (const g of ratingGroups) {
        if (g && g.rating >= 1 && g.rating <= 5) {
          ratingDistribution[g.rating] = g._count?.rating || 0;
        }
      }
    }

    const [reviews, total] = await Promise.all([
      this.db.workerReview.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          media: {
            orderBy: { createdAt: 'asc' },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      }),
      this.db.workerReview.count({ where }),
    ]);

    const averageRatingNum =
      worker.ratingCount && worker.ratingCount > 0
        ? Number(Number(worker.averageRating).toFixed(2))
        : 0;

    return {
      statusCode: 200,
      worker: {
        id: worker.id,
        userId: worker.userId,
        fullName: worker.user?.fullName || '',
        avatarUrl: worker.user?.avatarUrl || null,
      },
      stats: {
        averageRating: averageRatingNum,
        ratingCount: worker.ratingCount || 0,
        ratingDistribution,
      },
      data: reviews.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        rating: r.rating,
        attitudeRating: r.attitudeRating,
        qualityRating: r.qualityRating,
        speedRating: r.speedRating,
        comment: r.comment,
        isEdited: r.isEdited,
        editedAt: r.editedAt,
        createdAt: r.createdAt,
        customer: {
          id: r.customer.id,
          fullName: r.customer.fullName,
          avatarUrl: r.customer.avatarUrl,
        },
        media: (r.media || []).map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      })),
      pagination: {
        page: Number(query.page) || 1,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  private async validateAndEnrichServices(
    categoryIds: string[],
    services: any[],
  ) {
    if (!categoryIds || categoryIds.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất 1 danh mục dịch vụ');
    }

    if (!services || services.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất 1 dịch vụ đăng ký');
    }

    for (const svc of services) {
      if (
        containsContactInformation(svc?.title) ||
        containsContactInformation(svc?.description)
      ) {
        throw new BadRequestException(
          'Tiêu đề và mô tả dịch vụ không được chứa thông tin liên hệ cá nhân (số điện thoại, email, liên kết hoặc mạng xã hội).',
        );
      }
    }

    const serviceIds = [...new Set(services.map((s) => s.serviceId))];

    if (!this.catalogClient) {
      throw new ServiceUnavailableException(
        'Catalog client is not configured or unavailable',
      );
    }

    // Xác thực danh mục và dịch vụ từ Catalog Service qua HTTP Client thay vì truy vấn trực tiếp schema DB
    const catalogServices = await this.catalogClient.getServices(serviceIds);

    if (catalogServices.length !== serviceIds.length) {
      throw new BadRequestException(
        'Một hoặc nhiều dịch vụ đã chọn không tồn tại trong danh mục hệ thống',
      );
    }

    for (const cs of catalogServices) {
      if (!categoryIds.includes(cs.categoryId)) {
        throw new BadRequestException(
          `Dịch vụ "${cs.name}" không thuộc danh mục bạn đã chọn`,
        );
      }
      if (!cs.isActive || !cs.categoryIsActive) {
        throw new BadRequestException(
          `Dịch vụ "${cs.name}" hiện đang tạm ngừng nhận đăng ký`,
        );
      }
    }

    return services.map((svc) => {
      const match = catalogServices.find((cs) => cs.id === svc.serviceId);
      return {
        serviceId: svc.serviceId,
        serviceName: match?.name || '',
        categoryId: match?.categoryId || '',
        categoryName: match?.categoryName || '',
        title: svc.title?.trim() || match?.name || '',
        description: svc.description?.trim() || null,
        experienceYears: svc.experienceYears ?? 0,
      };
    });
  }

  /**
   * Worker nộp hồ sơ đăng ký danh mục, dịch vụ và khu vực làm việc (kèm minh chứng)
   */
  async submitWorkerServiceRegistration(
    userId: string,
    dto: SubmitWorkerRegistrationDto,
    idempotencyKey?: string,
  ) {
    const resolvedKey = idempotencyKey || dto.idempotencyKey;

    let workerProfile = await this.db.workerProfile.findUnique({
      where: { userId },
    });

    if (!workerProfile) {
      workerProfile = await this.db.workerProfile.create({
        data: {
          id: crypto.randomUUID(),
          userId,
          status: 'draft',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    }

    if (resolvedKey) {
      const existing = await this.db.workerServiceRegistration.findUnique({
        where: { idempotencyKey: resolvedKey },
      });
      if (existing) {
        if (existing.workerProfileId !== workerProfile.id) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng bởi một tài khoản khác',
          );
        }
        if (!isRegistrationPayloadMatch(existing, dto)) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng với nội dung yêu cầu khác (Payload conflict)',
          );
        }
        return {
          statusCode: HttpStatus.OK,
          message:
            'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
          data: existing,
        };
      }
    }

    if (!dto.evidenceFiles || dto.evidenceFiles.length === 0) {
      throw new BadRequestException(
        'Vui lòng cung cấp ít nhất 1 hình ảnh hoặc video minh chứng',
      );
    }

    const enrichedServices = await this.validateAndEnrichServices(
      dto.categoryIds,
      dto.services,
    );

    // Kiểm tra xem thợ đã có đơn đang chờ duyệt (pending) không
    const existingPending = await this.db.workerServiceRegistration.findFirst({
      where: {
        workerProfileId: workerProfile.id,
        status: 'pending',
      },
    });

    if (existingPending) {
      throw new ConflictException(
        'Bạn đã có một đơn đăng ký dịch vụ đang chờ duyệt. Vui lòng sử dụng chức năng cập nhật (PUT) hoặc chờ Admin xử lý.',
      );
    }

    try {
      const created = await this.db.workerServiceRegistration.create({
        data: {
          id: crypto.randomUUID(),
          workerProfileId: workerProfile.id,
          categoryIds: dto.categoryIds as any,
          services: enrichedServices as any,
          serviceArea: dto.serviceArea as any,
          evidenceFiles: dto.evidenceFiles as any,
          status: 'pending',
          idempotencyKey: resolvedKey || crypto.randomUUID(),
        },
      });

      return {
        statusCode: HttpStatus.CREATED,
        message:
          'Nộp đơn đăng ký dịch vụ thành công, vui lòng chờ Admin phê duyệt',
        data: created,
      };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        if (resolvedKey) {
          const duplicate = await this.db.workerServiceRegistration.findUnique({
            where: { idempotencyKey: resolvedKey },
          });
          if (duplicate) {
            if (duplicate.workerProfileId !== workerProfile.id) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng bởi một tài khoản khác',
              );
            }
            if (!isRegistrationPayloadMatch(duplicate, dto)) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng với nội dung yêu cầu khác (Payload conflict)',
              );
            }
            return {
              statusCode: HttpStatus.OK,
              message:
                'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
              data: duplicate,
            };
          }
        }
        const pendingRecord = await this.db.workerServiceRegistration.findFirst(
          {
            where: {
              workerProfileId: workerProfile.id,
              status: 'pending',
            },
          },
        );
        if (pendingRecord) {
          if (!isRegistrationPayloadMatch(pendingRecord, dto)) {
            throw new ConflictException(
              'Bạn đã có một đơn đăng ký dịch vụ đang chờ duyệt với nội dung khác.',
            );
          }
          return {
            statusCode: HttpStatus.OK,
            message:
              'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
            data: pendingRecord,
          };
        }
      }
      throw err;
    }
  }

  /**
   * Worker cập nhật đơn đăng ký dịch vụ (hoặc nộp lại đơn mới từ đơn đã bị từ chối)
   */
  async updateWorkerServiceRegistration(
    userId: string,
    registrationId: string,
    dto: SubmitWorkerRegistrationDto,
    idempotencyKey?: string,
  ) {
    const resolvedKey = idempotencyKey || dto.idempotencyKey;

    const workerProfile = await this.db.workerProfile.findUnique({
      where: { userId },
    });

    if (!workerProfile) {
      throw new NotFoundException('Không tìm thấy hồ sơ thợ của bạn');
    }

    // 1. Kiểm tra sự tồn tại và quyền sở hữu registration TRƯỚC TIÊN (P1-03)
    const registration = await this.db.workerServiceRegistration.findUnique({
      where: { id: registrationId },
    });

    if (!registration || registration.workerProfileId !== workerProfile.id) {
      throw new NotFoundException('Không tìm thấy đơn đăng ký dịch vụ của bạn');
    }

    // 2. Kiểm tra Idempotency-Key và ràng buộc với chính registrationId này (P1-03)
    if (resolvedKey) {
      const existing = await this.db.workerServiceRegistration.findUnique({
        where: { idempotencyKey: resolvedKey },
      });
      if (existing) {
        if (existing.workerProfileId !== workerProfile.id) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng bởi một tài khoản khác',
          );
        }
        if (existing.id !== registration.id) {
          throw new ConflictException(
            'Idempotency-Key đã được liên kết với một đơn đăng ký khác',
          );
        }
        if (!isRegistrationPayloadMatch(existing, dto)) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng với nội dung yêu cầu khác (Payload conflict)',
          );
        }
        return {
          statusCode: HttpStatus.OK,
          message:
            'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
          data: existing,
        };
      }
    }

    if (registration.status === 'approved') {
      throw new BadRequestException(
        'Đơn đăng ký này đã được phê duyệt, không thể chỉnh sửa. Nếu muốn đăng ký thêm dịch vụ, vui lòng nộp đơn mới.',
      );
    }

    if (!dto.evidenceFiles || dto.evidenceFiles.length === 0) {
      throw new BadRequestException(
        'Vui lòng cung cấp ít nhất 1 hình ảnh hoặc video minh chứng',
      );
    }

    const enrichedServices = await this.validateAndEnrichServices(
      dto.categoryIds,
      dto.services,
    );

    // TRƯỜNG HỢP 1: Đơn đang chờ duyệt (pending) -> Cập nhật trực tiếp đơn đó
    if (registration.status === 'pending') {
      const now = new Date();
      // P1-02: Conditional update với status: pending và version để đảm bảo tính nguyên tử, chống lost update
      const updateResult = await this.db.workerServiceRegistration.updateMany({
        where: {
          id: registration.id,
          workerProfileId: workerProfile.id,
          status: 'pending',
          version: registration.version,
        },
        data: {
          categoryIds: dto.categoryIds,
          services: enrichedServices,
          serviceArea: dto.serviceArea as any,
          evidenceFiles: dto.evidenceFiles as any,
          idempotencyKey: resolvedKey || registration.idempotencyKey,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException(
          'Đơn đăng ký không còn ở trạng thái chờ duyệt hoặc đã được cập nhật bởi Admin/phiên khác. Vui lòng tải lại trang.',
        );
      }

      const updated = await this.db.workerServiceRegistration.findUnique({
        where: { id: registration.id },
      });

      return {
        statusCode: HttpStatus.OK,
        message:
          'Cập nhật đơn đăng ký dịch vụ thành công, đang chờ Admin duyệt',
        data: updated,
      };
    }

    // TRƯỜNG HỢP 2: Đơn đã bị từ chối (rejected) -> Theo Hướng A: Tạo đơn mới (pending), giữ nguyên đơn cũ làm lịch sử đối soát
    try {
      const created = await this.db.workerServiceRegistration.create({
        data: {
          id: crypto.randomUUID(),
          workerProfileId: workerProfile.id,
          categoryIds: dto.categoryIds as any,
          services: enrichedServices as any,
          serviceArea: dto.serviceArea as any,
          evidenceFiles: dto.evidenceFiles as any,
          status: 'pending',
          idempotencyKey: resolvedKey || crypto.randomUUID(),
        },
      });

      return {
        statusCode: HttpStatus.CREATED,
        message:
          'Nộp lại đơn đăng ký thành công! Đơn mới đang chờ Admin duyệt, lịch sử đơn cũ được lưu giữ.',
        data: created,
      };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        if (resolvedKey) {
          const duplicate = await this.db.workerServiceRegistration.findUnique({
            where: { idempotencyKey: resolvedKey },
          });
          if (duplicate) {
            if (duplicate.workerProfileId !== workerProfile.id) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng bởi một tài khoản khác',
              );
            }
            if (!isRegistrationPayloadMatch(duplicate, dto)) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng với nội dung yêu cầu khác (Payload conflict)',
              );
            }
            return {
              statusCode: HttpStatus.OK,
              message:
                'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
              data: duplicate,
            };
          }
        }
        const pendingRecord = await this.db.workerServiceRegistration.findFirst(
          {
            where: {
              workerProfileId: workerProfile.id,
              status: 'pending',
            },
          },
        );
        if (pendingRecord) {
          if (!isRegistrationPayloadMatch(pendingRecord, dto)) {
            throw new ConflictException(
              'Bạn đã có một đơn đăng ký dịch vụ đang chờ duyệt với nội dung khác.',
            );
          }
          return {
            statusCode: HttpStatus.OK,
            message:
              'Đơn đăng ký dịch vụ đã được tiếp nhận trước đó (Idempotent)',
            data: pendingRecord,
          };
        }
      }
      throw err;
    }
  }

  /**
   * Worker lấy danh sách các đơn đăng ký dịch vụ của mình
   */
  async getMyServiceRegistrations(userId: string) {
    const workerProfile = await this.db.workerProfile.findUnique({
      where: { userId },
    });

    if (!workerProfile) {
      return {
        statusCode: HttpStatus.OK,
        data: [],
      };
    }

    const registrations = await this.db.workerServiceRegistration.findMany({
      where: { workerProfileId: workerProfile.id },
      orderBy: { createdAt: 'desc' },
    });

    // Ẩn các đơn thợ đã chủ động hủy khỏi danh sách hiển thị của thợ
    const visibleRegistrations = registrations.filter(
      (r) => r.rejectionReason !== WORKER_CANCELLED_REGISTRATION_SENTINEL,
    );

    return {
      statusCode: HttpStatus.OK,
      data: visibleRegistrations,
    };
  }

  /**
   * Worker hủy đơn đăng ký dịch vụ đang chờ duyệt
   */
  async cancelWorkerServiceRegistration(
    userId: string,
    registrationId: string,
  ) {
    const workerProfile = await this.db.workerProfile.findUnique({
      where: { userId },
    });

    if (!workerProfile) {
      throw new NotFoundException('Không tìm thấy hồ sơ thợ của bạn');
    }

    const registration = await this.db.workerServiceRegistration.findUnique({
      where: { id: registrationId },
    });

    if (!registration || registration.workerProfileId !== workerProfile.id) {
      throw new NotFoundException('Không tìm thấy đơn đăng ký dịch vụ của bạn');
    }

    if (registration.status !== 'pending') {
      throw new BadRequestException(
        'Chỉ có thể hủy đơn đăng ký đang chờ phê duyệt',
      );
    }

    const updated = await this.db.workerServiceRegistration.updateMany({
      where: {
        id: registrationId,
        workerProfileId: workerProfile.id,
        status: 'pending',
        version: registration.version,
      },
      data: {
        status: 'rejected',
        rejectionReason: WORKER_CANCELLED_REGISTRATION_SENTINEL,
        version: { increment: 1 },
        updatedAt: new Date(),
      },
    });

    if (updated.count === 0) {
      throw new ConflictException(
        'Đơn đăng ký không còn ở trạng thái chờ duyệt hoặc đã được xử lý',
      );
    }

    const current = await this.db.workerServiceRegistration.findUnique({
      where: { id: registrationId },
    });

    return {
      statusCode: HttpStatus.OK,
      message: 'Hủy đơn đăng ký dịch vụ thành công',
      data: current,
    };
  }

  /**
   * Thợ cập nhật hoặc đảo trạng thái hoạt động (bật/tắt) của một dịch vụ đã duyệt
   */
  async updateServiceOffering(
    userId: string,
    offeringId: string,
    isActive?: boolean,
  ): Promise<unknown> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        offeringId,
      );
    if (!isUuid) {
      throw new BadRequestException(
        'Mã định danh dịch vụ không đúng định dạng UUID',
      );
    }

    const workerProfile = await this.db.workerProfile.findUnique({
      where: { userId },
    });
    if (!workerProfile) {
      throw new NotFoundException('Hồ sơ thợ không tồn tại');
    }

    const offering = await this.db.workerServiceOffering.findUnique({
      where: { id: offeringId },
    });
    if (!offering || offering.workerProfileId !== workerProfile.id) {
      throw new NotFoundException(
        'Dịch vụ nghiệp vụ không tồn tại hoặc không thuộc quyền sở hữu của bạn',
      );
    }

    const nextActive =
      typeof isActive === 'boolean' ? isActive : !offering.isActive;

    const updated = await this.db.workerServiceOffering.update({
      where: { id: offeringId },
      data: {
        isActive: nextActive,
        updatedAt: new Date(),
      },
    });

    return {
      statusCode: HttpStatus.OK,
      message: nextActive
        ? 'Đã kích hoạt dịch vụ thành công'
        : 'Đã tạm dừng dịch vụ thành công',
      data: {
        id: updated.id,
        serviceId: updated.serviceId,
        isActive: updated.isActive,
        title: updated.title,
        updatedAt: updated.updatedAt,
      },
    };
  }

  /**
   * Admin lấy danh sách các đơn đăng ký dịch vụ của thợ (phân trang, lọc status, search)
   */
  async listAdminServiceRegistrations(query: ListWorkerRegistrationsDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const where: any = {};
    const statusFilter = toPrismaMultiFilter(
      normalizeMultiSelectValues(query.status),
    );
    if (statusFilter) {
      where.status = statusFilter;
    }

    if (query.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        {
          workerProfile: {
            user: {
              fullName: { contains: s, mode: 'insensitive' },
            },
          },
        },
      ];
    }

    const [items, total] = await Promise.all([
      this.db.workerServiceRegistration.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: query.sortBy === 'oldest' ? 'asc' : 'desc' },
        include: {
          workerProfile: {
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  avatarUrl: true,
                  status: true,
                },
              },
            },
          },
          reviewer: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      }),
      this.db.workerServiceRegistration.count({ where }),
    ]);

    const mapped = items.map((item) => ({
      id: item.id,
      workerProfileId: item.workerProfileId,
      worker: {
        userId: item.workerProfile.user.id,
        fullName: item.workerProfile.user.fullName,
        avatarUrl: item.workerProfile.user.avatarUrl,
        status: item.workerProfile.user.status,
      },
      categoryIds: item.categoryIds,
      services: item.services,
      serviceArea: item.serviceArea,
      evidenceFiles: item.evidenceFiles,
      status: item.status,
      version: item.version,
      rejectionReason: item.rejectionReason,
      reviewedAt: item.reviewedAt,
      reviewer: item.reviewer,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    }));

    return {
      statusCode: HttpStatus.OK,
      data: mapped,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Admin xem chi tiết 1 đơn đăng ký dịch vụ của thợ
   */
  async getAdminServiceRegistrationDetail(registrationId: string) {
    const registration = await this.db.workerServiceRegistration.findUnique({
      where: { id: registrationId },
      include: {
        workerProfile: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
                status: true,
                createdAt: true,
              },
            },
          },
        },
        reviewer: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    if (!registration) {
      throw new NotFoundException(
        `Không tìm thấy đơn đăng ký dịch vụ với ID: ${registrationId}`,
      );
    }

    return {
      statusCode: HttpStatus.OK,
      data: {
        id: registration.id,
        workerProfileId: registration.workerProfileId,
        worker: {
          userId: registration.workerProfile.user.id,
          fullName: registration.workerProfile.user.fullName,
          avatarUrl: registration.workerProfile.user.avatarUrl,
          status: registration.workerProfile.user.status,
          joinedAt: registration.workerProfile.user.createdAt,
        },
        categoryIds: registration.categoryIds,
        services: registration.services,
        serviceArea: registration.serviceArea,
        evidenceFiles: registration.evidenceFiles,
        status: registration.status,
        version: registration.version,
        rejectionReason: registration.rejectionReason,
        reviewedAt: registration.reviewedAt,
        reviewer: registration.reviewer,
        createdAt: registration.createdAt,
        updatedAt: registration.updatedAt,
      },
    };
  }

  /**
   * Admin duyệt hoặc từ chối đơn đăng ký dịch vụ của thợ
   */
  async reviewServiceRegistration(
    adminUserId: string,
    registrationId: string,
    dto: ReviewWorkerRegistrationDto,
  ) {
    const registration = await this.db.workerServiceRegistration.findUnique({
      where: { id: registrationId },
      include: {
        workerProfile: true,
      },
    });

    if (!registration) {
      throw new NotFoundException(
        `Không tìm thấy đơn đăng ký dịch vụ với ID: ${registrationId}`,
      );
    }

    if (registration.status !== 'pending') {
      throw new ConflictException(
        `Đơn đăng ký không ở trạng thái chờ duyệt (trạng thái hiện tại: ${registration.status})`,
      );
    }

    // [P1] Bắt buộc expectedVersion để ngăn duyệt dữ liệu đã bị sửa sau khi Admin mở trang chi tiết
    if (
      dto.expectedVersion === undefined ||
      dto.expectedVersion === null ||
      typeof dto.expectedVersion !== 'number'
    ) {
      throw new BadRequestException(
        'Vui lòng cung cấp expectedVersion hợp lệ của đơn đăng ký',
      );
    }

    if (registration.version !== dto.expectedVersion) {
      throw new ConflictException(
        'Đơn đăng ký đã có cập nhật mới từ thợ sau khi bạn mở trang. Vui lòng tải lại trang để xem nội dung mới nhất.',
      );
    }

    const targetVersion = dto.expectedVersion;

    const now = new Date();

    let reviewerId: string | null = null;
    if (adminUserId) {
      const adminExists = await this.db.user.findUnique({
        where: { id: adminUserId },
        select: { id: true },
      });
      if (adminExists) {
        reviewerId = adminUserId;
      } else {
        this.logger.warn(
          `Admin user ${adminUserId} not found in user-trust users table; leaving reviewedByUserId as null`,
        );
      }
    }

    if (dto.decision === 'approved') {
      await this.db.$transaction(async (tx) => {
        // 1. Cập nhật trạng thái đơn đăng ký nguyên tử (conditional update) với status pending và version (P1-02)
        const updateResult = await tx.workerServiceRegistration.updateMany({
          where: {
            id: registrationId,
            status: 'pending',
            version: targetVersion,
          },
          data: {
            status: 'approved',
            rejectionReason: null,
            reviewedByUserId: reviewerId,
            reviewedAt: now,
            version: { increment: 1 },
            updatedAt: now,
          },
        });

        if (updateResult.count === 0) {
          throw new ConflictException(
            'Đơn đăng ký đã được xử lý hoặc có cập nhật mới từ thợ. Vui lòng tải lại trang.',
          );
        }

        // Đọc lại bản ghi mới nhất trong transaction để kích hoạt chính xác dịch vụ và khu vực
        const currentReg = await tx.workerServiceRegistration.findUnique({
          where: { id: registrationId },
        });

        if (!currentReg) {
          throw new NotFoundException('Không tìm thấy đơn đăng ký');
        }

        // 2. Kích hoạt/upsert các dịch vụ vào worker_service_offerings
        const services = Array.isArray(currentReg.services)
          ? (currentReg.services as any[])
          : [];

        for (const svc of services) {
          if (!svc.serviceId) continue;
          await tx.workerServiceOffering.upsert({
            where: {
              workerProfileId_serviceId: {
                workerProfileId: currentReg.workerProfileId,
                serviceId: svc.serviceId,
              },
            },
            create: {
              id: crypto.randomUUID(),
              workerProfileId: currentReg.workerProfileId,
              serviceId: svc.serviceId,
              title: svc.title || svc.serviceName || null,
              description: svc.description || null,
              experienceYears: Number(svc.experienceYears) || 0,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            },
            update: {
              title: svc.title || svc.serviceName || undefined,
              description:
                svc.description !== undefined ? svc.description : undefined,
              experienceYears:
                svc.experienceYears !== undefined
                  ? Number(svc.experienceYears)
                  : undefined,
              isActive: true,
              updatedAt: now,
            },
          });
        }

        // 3. Kích hoạt khu vực làm việc vào worker_service_areas
        const area = currentReg.serviceArea as any;
        if (
          area &&
          area.latitude !== undefined &&
          area.longitude !== undefined
        ) {
          await tx.workerServiceArea.updateMany({
            where: {
              workerProfileId: currentReg.workerProfileId,
              isActive: true,
            },
            data: { isActive: false },
          });

          await tx.workerServiceArea.create({
            data: {
              id: crypto.randomUUID(),
              workerProfileId: currentReg.workerProfileId,
              address: area.address || null,
              areaLabel:
                typeof area.areaLabel === 'string' && area.areaLabel.trim()
                  ? area.areaLabel.trim()
                  : null,
              latitude: new Prisma.Decimal(area.latitude),
              longitude: new Prisma.Decimal(area.longitude),
              radiusKm: new Prisma.Decimal(area.radiusKm || 15),
              isActive: true,
              createdAt: now,
              updatedAt: now,
            },
          });
        }

        // 4. Lưu outbox event cho notification với chuẩn CloudEvent envelope (khớp event-contracts)
        const eventId = crypto.randomUUID();
        const envelope = {
          eventId,
          eventType: EVENT_PATTERNS.WORKER_SERVICE_REGISTRATION_APPROVED,
          eventVersion: 1,
          source: 'user-trust-service',
          producer: 'user-trust-service',
          occurredAt: now.toISOString(),
          data: {
            registrationId,
            workerProfileId: currentReg.workerProfileId,
            userId: registration.workerProfile?.userId,
            decision: 'approved',
            reviewedBy: reviewerId,
            reviewedAt: now.toISOString(),
          },
        };

        await tx.outboxEvent.create({
          data: {
            id: eventId,
            eventType: EVENT_PATTERNS.WORKER_SERVICE_REGISTRATION_APPROVED,
            eventVersion: 1,
            payload: envelope,
            status: 'pending',
          },
        });
      });

      return {
        statusCode: HttpStatus.OK,
        message:
          'Phê duyệt đơn đăng ký thành công! Dịch vụ và khu vực làm việc của thợ đã được kích hoạt',
        data: {
          id: registrationId,
          status: 'approved',
        },
      };
    }

    // Từ chối (rejected)
    await this.db.$transaction(async (tx) => {
      const updateResult = await tx.workerServiceRegistration.updateMany({
        where: {
          id: registrationId,
          status: 'pending',
          version: targetVersion,
        },
        data: {
          status: 'rejected',
          rejectionReason: dto.reason || 'Hồ sơ chưa đạt yêu cầu của hệ thống',
          reviewedByUserId: reviewerId,
          reviewedAt: now,
          version: { increment: 1 },
          updatedAt: now,
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictException(
          'Đơn đăng ký đã được xử lý hoặc có cập nhật mới từ thợ. Vui lòng tải lại trang.',
        );
      }

      const eventId = crypto.randomUUID();
      const envelope = {
        eventId,
        eventType: EVENT_PATTERNS.WORKER_SERVICE_REGISTRATION_REJECTED,
        eventVersion: 1,
        source: 'user-trust-service',
        producer: 'user-trust-service',
        occurredAt: now.toISOString(),
        data: {
          registrationId,
          workerProfileId: registration.workerProfileId,
          userId: registration.workerProfile?.userId,
          decision: 'rejected',
          reason: dto.reason || 'Hồ sơ chưa đạt yêu cầu của hệ thống',
          reviewedBy: reviewerId,
          reviewedAt: now.toISOString(),
        },
      };

      await tx.outboxEvent.create({
        data: {
          id: eventId,
          eventType: EVENT_PATTERNS.WORKER_SERVICE_REGISTRATION_REJECTED,
          eventVersion: 1,
          payload: envelope,
          status: 'pending',
        },
      });
    });

    return {
      statusCode: HttpStatus.OK,
      message: 'Đã từ chối đơn đăng ký dịch vụ của thợ',
      data: {
        id: registrationId,
        status: 'rejected',
        reason: dto.reason,
      },
    };
  }

  /**
   * API Geocoding: Lấy tọa độ lat, long từ địa chỉ
   */
  async geocodeAddress(address: string) {
    if (!address || !address.trim()) {
      throw new BadRequestException('Vui lòng cung cấp địa chỉ để lấy tọa độ');
    }
    const cleanAddress = address.trim();

    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
        cleanAddress,
      )}&format=json&limit=1`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'HandyGo-App/1.0 (contact@handygo.vn)' },
        signal: AbortSignal.timeout(5000),
      });

      if (res.ok) {
        const data = (await res.json()) as any[];
        if (Array.isArray(data) && data.length > 0) {
          return {
            statusCode: HttpStatus.OK,
            data: {
              address: cleanAddress,
              latitude: parseFloat(data[0].lat),
              longitude: parseFloat(data[0].lon),
              displayName: data[0].display_name,
            },
          };
        }
      }
    } catch (err) {
      this.logger.warn(`Nominatim geocoding error: ${(err as Error).message}`);
    }

    throw new NotFoundException(
      'Không tìm thấy tọa độ cho địa chỉ được cung cấp. Vui lòng kiểm tra lại địa chỉ hoặc nhập chi tiết hơn.',
    );
  }

  /**
   * Upload file minh chứng hình ảnh lên Cloudinary
   */
  async uploadEvidenceFile(userId: string, file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file hình ảnh minh chứng');
    }
    if (!this.cloudinaryService) {
      throw new BadRequestException('Dịch vụ Cloudinary chưa sẵn sàng');
    }

    const upload = await this.cloudinaryService.uploadImage(file);
    return {
      statusCode: HttpStatus.OK,
      message: 'Tải lên hình ảnh minh chứng thành công',
      data: {
        url: upload.url,
        fileType: 'image',
        format: upload.format,
        width: upload.width,
        height: upload.height,
        bytes: upload.bytes,
      },
    };
  }

  /**
   * Khởi tạo chữ ký direct upload video lên Cloudinary
   */
  async createEvidenceVideoSignature(dto: {
    fileName?: string;
    mimeType: string;
    fileSize: number;
    checksumSha256?: string;
  }) {
    if (!this.cloudinaryService) {
      throw new BadRequestException('Dịch vụ Cloudinary chưa sẵn sàng');
    }
    const signature = await this.cloudinaryService.createVideoUploadSignature({
      fileName: dto.fileName || `evidence-${Date.now()}.mp4`,
      fileSize: dto.fileSize,
      mimeType: dto.mimeType,
      checksumSha256: dto.checksumSha256,
    });
    return {
      statusCode: HttpStatus.OK,
      message: 'Khởi tạo chữ ký tải lên video thành công',
      data: signature,
    };
  }

  /**
   * P2-02 & P2-HG-68: Xác thực media do client cung cấp:
   * 1. Ràng buộc đúng CLOUDINARY_CLOUD_NAME.
   * 2. Giao thức HTTPS và đúng loại resource (image/video).
   * 3. Xác thực quyền sở hữu của caller (chặn URL tài nguyên của người dùng khác hoặc giả mạo).
   * 4. Bắt buộc video direct upload phải có chứng thực nguồn gốc (uploadReceipt hợp lệ).
   */
  private async validateReviewMedia(
    mediaItems:
      | Array<{
          mediaType: string;
          mediaUrl: string;
          thumbnailUrl?: string;
          uploadReceipt?: string;
          thumbnailUploadReceipt?: string;
        }>
      | undefined,
    currentUserId: string,
  ) {
    if (!mediaItems || mediaItems.length === 0) return;

    const configuredCloudName =
      this.configService?.cloudinaryCloudName ||
      process.env.CLOUDINARY_CLOUD_NAME ||
      'handygo';

    for (const item of mediaItems) {
      const type = (item.mediaType || '').toLowerCase();
      if (type !== 'image' && type !== 'video') {
        throw new BadRequestException(
          'Loại media không hợp lệ. Chỉ chấp nhận image hoặc video',
        );
      }

      let parsed: URL;
      try {
        parsed = new URL(item.mediaUrl);
      } catch {
        throw new BadRequestException('Đường dẫn media không hợp lệ');
      }

      if (parsed.protocol !== 'https:') {
        throw new BadRequestException(
          'Đường dẫn media phải sử dụng giao thức HTTPS',
        );
      }

      if (parsed.hostname !== 'res.cloudinary.com') {
        throw new BadRequestException(
          'Đường dẫn media phải thuộc hệ thống lưu trữ Cloudinary của HandyGo (https://res.cloudinary.com/...)',
        );
      }

      const pathSegments = parsed.pathname.split('/').filter(Boolean);
      // Format: /<cloud_name>/<resource_type>/upload/...
      const urlCloudName = pathSegments[0];
      if (urlCloudName !== configuredCloudName) {
        throw new BadRequestException(
          `Đường dẫn media không thuộc tài khoản Cloudinary của HandyGo (sai cloud_name: mong đợi '${configuredCloudName}', nhận '${urlCloudName}')`,
        );
      }

      const path = parsed.pathname;
      if (type === 'image' && !path.includes('/image/upload/')) {
        throw new BadRequestException(
          'Tệp hình ảnh không đúng loại tài nguyên Cloudinary image (/image/upload/...)',
        );
      }
      if (type === 'video' && !path.includes('/video/upload/')) {
        throw new BadRequestException(
          'Tệp video không đúng loại tài nguyên Cloudinary video (/video/upload/...)',
        );
      }

      // Trích xuất publicId từ URL (sau /upload/, bỏ qua version v123... nếu có)
      const uploadIdx = pathSegments.indexOf('upload');
      const afterUpload =
        uploadIdx !== -1 ? pathSegments.slice(uploadIdx + 1) : [];
      const assetSegments =
        afterUpload.length > 0 && /^v\d+$/i.test(afterUpload[0])
          ? afterUpload.slice(1)
          : afterUpload;
      const publicIdWithExt = assetSegments.join('/');
      const publicId = publicIdWithExt.replace(/\.[^/.]+$/, '');

      if (
        !this.cloudinaryService ||
        !(await this.cloudinaryService.verifyReviewMedia({
          publicId,
          ownerId: currentUserId,
          mediaType: type,
          uploadReceipt: item.uploadReceipt,
        }))
      ) {
        throw new BadRequestException(
          item.uploadReceipt
            ? `Mã xác thực upload (uploadReceipt) của ${type} không hợp lệ hoặc không thuộc caller`
            : 'Tài nguyên media không thuộc quyền sở hữu của người dùng (URL asset không thuộc caller)',
        );
      }

      // 3. Kiểm tra thumbnail nếu có
      if (item.thumbnailUrl) {
        let thumbParsed: URL;
        try {
          thumbParsed = new URL(item.thumbnailUrl);
        } catch {
          throw new BadRequestException(
            'Đường dẫn ảnh thu nhỏ (thumbnailUrl) không hợp lệ',
          );
        }
        if (
          thumbParsed.protocol !== 'https:' ||
          thumbParsed.hostname !== 'res.cloudinary.com' ||
          !/^\/[^/]+\/(image|video)\/upload\//.test(thumbParsed.pathname) ||
          !/\.(jpg|jpeg|png|webp)$/i.test(thumbParsed.pathname)
        ) {
          throw new BadRequestException(
            'Ảnh thu nhỏ (thumbnailUrl) phải là hình ảnh hợp lệ trên Cloudinary (/image/upload/...)',
          );
        }
        const thumbSegments = thumbParsed.pathname.split('/').filter(Boolean);
        if (thumbSegments[0] !== configuredCloudName) {
          throw new BadRequestException(
            'Đường dẫn ảnh thu nhỏ (thumbnailUrl) không thuộc tài khoản Cloudinary của HandyGo (sai cloud_name)',
          );
        }

        const thumbAfterUpload = thumbSegments.slice(3);
        const thumbKey = (
          /^v\d+$/.test(thumbAfterUpload[0] || '')
            ? thumbAfterUpload.slice(1)
            : thumbAfterUpload
        )
          .join('/')
          .replace(/\.[^/.]+$/, '');
        const derivedFromVideo =
          type === 'video' &&
          thumbSegments[1] === 'video' &&
          thumbKey === publicId;
        const ownedImage =
          thumbSegments[1] === 'image' &&
          (await this.cloudinaryService.verifyReviewMedia({
            publicId: thumbKey,
            ownerId: currentUserId,
            mediaType: 'image',
            uploadReceipt: item.thumbnailUploadReceipt,
          }));
        if (!derivedFromVideo && !ownedImage) {
          throw new BadRequestException(
            'Ảnh thu nhỏ (thumbnailUrl) không thuộc quyền sở hữu của người dùng',
          );
        }
      }
    }
  }

  /**
   * Tạo đánh giá cho đơn hàng đã hoàn thành (số sao, nhận xét, hình ảnh, video)
   */
  async createReview(
    currentUserId: string,
    dto: CreateReviewDto,
    orderIdParam?: string,
    files?: {
      file?: Express.Multer.File[];
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
    },
  ) {
    const orderId = orderIdParam || dto.orderId;
    if (!orderId) {
      throw new BadRequestException('Mã đơn hàng không được để trống');
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        orderId,
      );
    if (!isUuid) {
      throw new BadRequestException('Mã đơn hàng không đúng định dạng UUID');
    }

    // 1. Kiểm tra đơn hàng đã được đánh giá trước đó chưa
    const existing = await this.db.workerReview.findUnique({
      where: { orderId },
    });
    if (existing) {
      throw new ConflictException('Đơn hàng này đã được đánh giá trước đó');
    }

    // 2. Xác thực đơn hàng thông qua OrderClient
    let workerUserId: string;
    let serviceId: string | null = null;
    let serviceName: string | null = null;
    if (this.orderClient) {
      const order = await this.orderClient.getOrder(orderId);
      if (order.customerUserId !== currentUserId) {
        throw new ForbiddenException(
          'Bạn không có quyền đánh giá đơn hàng này',
        );
      }

      // Kiểm tra trạng thái tranh chấp / hủy đơn
      if (order.status === 'disputed') {
        throw new BadRequestException(
          'Không thể đánh giá đơn hàng đang trong trạng thái khiếu nại hoặc tranh chấp',
        );
      }
      if (order.status === 'cancelled') {
        throw new BadRequestException('Không thể đánh giá đơn hàng đã bị hủy');
      }
      if (order.status !== 'completed') {
        throw new BadRequestException(
          'Chỉ có thể đánh giá đơn hàng khi đã hoàn thành',
        );
      }

      // Kiểm tra trạng thái thanh toán hoàn tiền / tranh chấp
      if (order.paymentState === 'refunded') {
        throw new BadRequestException(
          'Không thể đánh giá đơn hàng đã được hoàn tiền',
        );
      }
      if (order.paymentState === 'disputed') {
        throw new BadRequestException(
          'Không thể đánh giá đơn hàng đang có khiếu nại về thanh toán',
        );
      }

      serviceId = order.serviceId ?? null;
      serviceName = order.serviceName?.trim() || null;

      // P2-HG-68: Giới hạn thời gian đánh giá (Review Window: bắt buộc completedAt hợp lệ, tối đa 14 ngày kể từ khi hoàn thành)
      if (!order.completedAt) {
        throw new BadRequestException(
          'Đơn hàng thiếu thông tin thời điểm hoàn thành (completedAt)',
        );
      }
      const completedTime = new Date(order.completedAt).getTime();
      if (Number.isNaN(completedTime)) {
        throw new BadRequestException(
          'Thời điểm hoàn thành đơn hàng không hợp lệ (invalid timestamp)',
        );
      }
      const now = Date.now();
      // Chống timestamp gian lận trong tương lai (cho phép sai số đồng hồ tối đa 5 phút)
      if (completedTime > now + 5 * 60 * 1000) {
        throw new BadRequestException(
          'Thời điểm hoàn thành đơn hàng không hợp lệ (nằm trong tương lai)',
        );
      }
      const maxReviewDays = 14;
      const diffMs = now - completedTime;
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      if (diffDays > maxReviewDays) {
        throw new BadRequestException(
          'Đã quá thời hạn đánh giá đơn hàng (tối đa 14 ngày kể từ khi hoàn thành)',
        );
      }

      if (serviceId && !serviceName && this.catalogClient) {
        try {
          const catalogService = await this.catalogClient.getService(serviceId);
          serviceName = catalogService.name?.trim() || null;
        } catch {
          this.logger.warn(
            `Không lấy được tên dịch vụ từ Catalog cho review đơn ${orderId}; vẫn tiếp tục lưu đánh giá với serviceName null`,
          );
        }
      }

      workerUserId = order.workerUserId;
    } else {
      throw new ServiceUnavailableException(
        'Order Service client chưa được cấu hình',
      );
    }

    // 3. Kiểm tra thợ có tồn tại
    const worker = await this.db.workerProfile.findFirst({
      where: {
        OR: [{ id: workerUserId }, { userId: workerUserId }],
      },
      include: {
        user: { select: { id: true, fullName: true, avatarUrl: true } },
      },
    });
    if (!worker) {
      throw new NotFoundException('Không tìm thấy thông tin thợ của đơn hàng');
    }

    // 4. Kiểm tra giới hạn số lượng media và xử lý upload media trực tiếp nếu có multipart files
    if (files?.videos && files.videos.length > 0) {
      throw new BadRequestException(
        'Video đánh giá không hỗ trợ tải trực tiếp qua multipart. Vui lòng sử dụng API direct upload signature (/reviews/video-upload-signature) và truyền URL vào danh sách media.',
      );
    }

    const imgFromDto = (dto.media || []).filter(
      (m) => (m.mediaType || '').toLowerCase() === 'image',
    ).length;
    const vidFromDto = (dto.media || []).filter(
      (m) => (m.mediaType || '').toLowerCase() === 'video',
    ).length;
    const uploadedImgCount =
      (files?.images?.length || 0) + (files?.file?.length || 0);

    const totalImages = imgFromDto + uploadedImgCount;
    const totalVideos = vidFromDto;
    const totalMedia = totalImages + totalVideos;

    if (totalMedia > 6) {
      throw new BadRequestException(
        'Chỉ được đính kèm tối đa 6 hình ảnh hoặc video',
      );
    }
    if (totalImages > 5) {
      throw new BadRequestException('Chỉ được đính kèm tối đa 5 hình ảnh');
    }
    if (totalVideos > 1) {
      throw new BadRequestException('Chỉ được đính kèm tối đa 1 video');
    }

    if (dto.media && dto.media.length > 0) {
      await this.validateReviewMedia(dto.media, currentUserId);
    }

    const mediaItems: Array<{
      mediaType: 'image' | 'video';
      mediaUrl: string;
      thumbnailUrl?: string;
    }> = (dto.media || []).map((m) => ({
      mediaType: m.mediaType.toLowerCase() === 'video' ? 'video' : 'image',
      mediaUrl: m.mediaUrl,
      thumbnailUrl: m.thumbnailUrl,
    }));

    const uploadedImages = [...(files?.images || []), ...(files?.file || [])];
    if (uploadedImages.length > 0 && this.cloudinaryService) {
      for (const img of uploadedImages) {
        const res = await this.cloudinaryService.uploadImage(img);
        mediaItems.push({
          mediaType: 'image',
          mediaUrl: res.url,
        });
      }
    }

    // 5. Chuẩn hóa đánh giá phụ (attitude, quality, speed)
    const defaultSub =
      dto.rating >= 4 ? 'good' : dto.rating === 3 ? 'neutral' : 'bad';
    const attitudeRating = dto.attitudeRating || defaultSub;
    const qualityRating = dto.qualityRating || defaultSub;
    const speedRating = dto.speedRating || defaultSub;

    const reviewId = crypto.randomUUID();
    const now = new Date();

    // 6. Thực hiện giao dịch lưu đánh giá và cập nhật thống kê thợ
    let review: any;
    try {
      review = await this.db.$transaction(async (tx) => {
        // P1-HG-68: Khóa dòng worker_profiles bằng FOR UPDATE để serialize các request đánh giá đồng thời cho cùng một worker,
        // ngăn ngừa race condition đọc cũ / ghi đè thống kê ratingCount và averageRating.
        if (typeof tx.$queryRaw === 'function') {
          try {
            await tx.$queryRaw`SELECT id FROM user_trust_service.worker_profiles WHERE user_id = ${worker.userId}::uuid FOR UPDATE`;
          } catch (err: any) {
            if (
              err?.code === '42P01' ||
              (typeof err?.message === 'string' &&
                err.message.includes('user_trust_service'))
            ) {
              await tx.$queryRaw`SELECT id FROM worker_profiles WHERE user_id = ${worker.userId}::uuid FOR UPDATE`;
            } else {
              throw err;
            }
          }
        }

        const createdReview = await tx.workerReview.create({
          data: {
            id: reviewId,
            orderId,
            serviceId,
            serviceName,
            customerUserId: currentUserId,
            workerUserId: worker.userId,
            rating: dto.rating,
            attitudeRating,
            qualityRating,
            speedRating,
            comment: dto.comment?.trim() || null,
            status: 'published',
            createdAt: now,
            updatedAt: now,
            media:
              mediaItems.length > 0
                ? {
                    create: mediaItems.map((m) => ({
                      mediaType: m.mediaType,
                      mediaUrl: m.mediaUrl,
                      thumbnailUrl: m.thumbnailUrl || null,
                    })),
                  }
                : undefined,
          },
          include: {
            media: true,
            customer: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
              },
            },
            worker: {
              select: {
                id: true,
                fullName: true,
                avatarUrl: true,
              },
            },
          },
        });

        // Tính toán lại rating trung bình và tổng số lượng đánh giá của thợ
        const agg = await tx.workerReview.aggregate({
          where: {
            workerUserId: worker.userId,
            status: 'published',
          },
          _avg: { rating: true },
          _count: { rating: true },
        });

        const ratingCount = agg._count.rating;
        const avgScore = Number(agg._avg.rating || 0);

        await tx.workerProfile.updateMany({
          where: { userId: worker.userId },
          data: {
            ratingCount,
            averageRating: new Prisma.Decimal(avgScore.toFixed(2)),
          },
        });

        // Lưu outbox event cho notification / event streaming
        await tx.outboxEvent.create({
          data: {
            eventType: 'review.created',
            payload: {
              reviewId: createdReview.id,
              orderId,
              customerUserId: currentUserId,
              workerUserId: worker.userId,
              rating: createdReview.rating,
              comment: createdReview.comment,
              mediaCount: mediaItems.length,
              createdAt: now.toISOString(),
            },
          },
        });

        return createdReview;
      });
    } catch (err: any) {
      if (
        err?.code === 'P2002' ||
        (typeof err?.message === 'string' &&
          (err.message.includes('Unique constraint failed') ||
            err.message.includes('worker_reviews_order_id_idx') ||
            err.message.includes('orderId')))
      ) {
        throw new ConflictException('Đơn hàng này đã được đánh giá');
      }
      throw err;
    }

    return {
      statusCode: HttpStatus.CREATED,
      message: 'Đánh giá đơn hàng thành công',
      data: {
        id: review.id,
        orderId: review.orderId,
        rating: review.rating,
        attitudeRating: review.attitudeRating,
        qualityRating: review.qualityRating,
        speedRating: review.speedRating,
        comment: review.comment,
        status: review.status,
        isEdited: review.isEdited,
        editedAt: review.editedAt,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        customer: review.customer,
        worker: review.worker,
        media: (review.media || []).map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      },
    };
  }

  /**
   * Chỉnh sửa đánh giá đơn hàng (cho phép khách hàng chỉnh sửa 1 lần duy nhất trong vòng 48 giờ kể từ khi tạo)
   */
  async updateReview(
    currentUserId: string,
    idOrOrderId: string,
    dto: UpdateReviewDto,
    files?: {
      file?: Express.Multer.File[];
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
    },
  ) {
    if (!idOrOrderId) {
      throw new BadRequestException(
        'Mã đánh giá hoặc đơn hàng không được để trống',
      );
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        idOrOrderId,
      );
    if (!isUuid) {
      throw new BadRequestException(
        'Mã đánh giá hoặc đơn hàng không đúng định dạng UUID',
      );
    }

    const review = await this.db.workerReview.findFirst({
      where: {
        OR: [{ id: idOrOrderId }, { orderId: idOrOrderId }],
      },
      include: {
        media: true,
      },
    });

    if (!review) {
      throw new NotFoundException('Không tìm thấy đánh giá');
    }

    if (review.customerUserId !== currentUserId) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa đánh giá này');
    }

    if (review.isEdited) {
      throw new BadRequestException(
        'Đánh giá chỉ được phép chỉnh sửa 1 lần duy nhất',
      );
    }

    const editWindowHours = 48;
    const diffHours =
      (Date.now() - new Date(review.createdAt).getTime()) / (1000 * 60 * 60);
    if (diffHours > editWindowHours) {
      throw new BadRequestException(
        `Đã quá thời hạn chỉnh sửa đánh giá (tối đa ${editWindowHours} giờ kể từ khi tạo)`,
      );
    }

    // Xử lý media nếu có cập nhật dto.media hoặc upload files
    if (files?.videos && files.videos.length > 0) {
      throw new BadRequestException(
        'Video đánh giá không hỗ trợ tải trực tiếp qua multipart. Vui lòng sử dụng API direct upload signature (/reviews/video-upload-signature) và truyền URL vào danh sách media.',
      );
    }

    // The authorized review establishes ownership only for exact persisted attachments.
    const newMedia = dto.media?.filter(
      (item) =>
        !(review.media || []).some(
          (existing) =>
            existing.mediaType === item.mediaType.toLowerCase() &&
            existing.mediaUrl === item.mediaUrl &&
            (existing.thumbnailUrl || undefined) ===
              (item.thumbnailUrl || undefined),
        ),
    );
    await this.validateReviewMedia(newMedia, currentUserId);

    let updatedMediaItems: Array<{
      mediaType: 'image' | 'video';
      mediaUrl: string;
      thumbnailUrl?: string;
    }> | null = null;

    const hasNewFiles = Boolean(
      (files?.images && files.images.length > 0) ||
      (files?.file && files.file.length > 0),
    );

    if (dto.media !== undefined || hasNewFiles) {
      const mediaList: Array<{
        mediaType: 'image' | 'video';
        mediaUrl: string;
        thumbnailUrl?: string;
      }> = (dto.media || []).map((m) => ({
        mediaType: m.mediaType.toLowerCase() === 'video' ? 'video' : 'image',
        mediaUrl: m.mediaUrl,
        thumbnailUrl: m.thumbnailUrl,
      }));

      const uploadedImages = [...(files?.images || []), ...(files?.file || [])];
      if (uploadedImages.length > 0 && this.cloudinaryService) {
        for (const img of uploadedImages) {
          const res = await this.cloudinaryService.uploadImage(img);
          mediaList.push({
            mediaType: 'image',
            mediaUrl: res.url,
          });
        }
      }

      const imgCount = mediaList.filter(
        (m) => (m.mediaType || '').toLowerCase() === 'image',
      ).length;
      const vidCount = mediaList.filter(
        (m) => (m.mediaType || '').toLowerCase() === 'video',
      ).length;

      if (mediaList.length > 6) {
        throw new BadRequestException(
          'Chỉ được đính kèm tối đa 6 hình ảnh hoặc video',
        );
      }
      if (imgCount > 5) {
        throw new BadRequestException('Chỉ được đính kèm tối đa 5 hình ảnh');
      }
      if (vidCount > 1) {
        throw new BadRequestException('Chỉ được đính kèm tối đa 1 video');
      }

      updatedMediaItems = mediaList;
    }

    const newRating = dto.rating !== undefined ? dto.rating : review.rating;
    const defaultSub =
      newRating >= 4 ? 'good' : newRating === 3 ? 'neutral' : 'bad';
    const attitudeRating =
      dto.attitudeRating !== undefined
        ? dto.attitudeRating
        : dto.rating !== undefined
          ? defaultSub
          : review.attitudeRating;
    const qualityRating =
      dto.qualityRating !== undefined
        ? dto.qualityRating
        : dto.rating !== undefined
          ? defaultSub
          : review.qualityRating;
    const speedRating =
      dto.speedRating !== undefined
        ? dto.speedRating
        : dto.rating !== undefined
          ? defaultSub
          : review.speedRating;
    const comment =
      dto.comment !== undefined ? dto.comment.trim() || null : review.comment;

    const now = new Date();
    const isRatingChanged =
      dto.rating !== undefined && dto.rating !== review.rating;

    const updatedReview = await this.db.$transaction(async (tx) => {
      // P1-HG-68: Khóa dòng worker_profiles nếu rating thay đổi để serialize tính toán thống kê đánh giá
      if (isRatingChanged && typeof tx.$queryRaw === 'function') {
        try {
          await tx.$queryRaw`SELECT id FROM user_trust_service.worker_profiles WHERE user_id = ${review.workerUserId}::uuid FOR UPDATE`;
        } catch (err: any) {
          if (
            err?.code === '42P01' ||
            (typeof err?.message === 'string' &&
              err.message.includes('user_trust_service'))
          ) {
            await tx.$queryRaw`SELECT id FROM worker_profiles WHERE user_id = ${review.workerUserId}::uuid FOR UPDATE`;
          } else {
            throw err;
          }
        }
      }

      // 1. Atomic conditional update: check isEdited: false directly in DB to prevent race condition
      const updateResult = await tx.workerReview.updateMany({
        where: {
          id: review.id,
          isEdited: false,
        },
        data: {
          rating: newRating,
          attitudeRating,
          qualityRating,
          speedRating,
          comment,
          isEdited: true,
          editedAt: now,
          updatedAt: now,
        },
      });

      if (updateResult.count === 0) {
        throw new BadRequestException(
          'Đánh giá chỉ được phép chỉnh sửa 1 lần duy nhất',
        );
      }

      // 2. Cập nhật media nếu có thay đổi
      if (updatedMediaItems !== null) {
        await tx.reviewMedia.deleteMany({
          where: { reviewId: review.id },
        });

        if (updatedMediaItems.length > 0) {
          await tx.reviewMedia.createMany({
            data: updatedMediaItems.map((m) => ({
              id: crypto.randomUUID(),
              reviewId: review.id,
              mediaType: m.mediaType,
              mediaUrl: m.mediaUrl,
              thumbnailUrl: m.thumbnailUrl || null,
            })),
          });
        }
      }

      // 3. Đọc lại review sau khi cập nhật cùng quan hệ
      const updated = await tx.workerReview.findUnique({
        where: { id: review.id },
        include: {
          media: true,
          customer: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
            },
          },
          worker: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
            },
          },
        },
      });

      if (!updated) {
        throw new NotFoundException('Không tìm thấy đánh giá sau khi cập nhật');
      }

      // Nếu số sao thay đổi, cập nhật lại thống kê trung bình của thợ
      if (dto.rating !== undefined && dto.rating !== review.rating) {
        const agg = await tx.workerReview.aggregate({
          where: {
            workerUserId: review.workerUserId,
            status: 'published',
          },
          _avg: { rating: true },
          _count: { rating: true },
        });

        const ratingCount = agg._count.rating;
        const avgScore = Number(agg._avg.rating || 0);

        await tx.workerProfile.updateMany({
          where: { userId: review.workerUserId },
          data: {
            ratingCount,
            averageRating: new Prisma.Decimal(avgScore.toFixed(2)),
          },
        });
      }

      // Lưu outbox event cho notification / event streaming
      await tx.outboxEvent.create({
        data: {
          eventType: 'review.updated',
          payload: {
            reviewId: updated.id,
            orderId: updated.orderId,
            customerUserId: currentUserId,
            workerUserId: review.workerUserId,
            oldRating: review.rating,
            newRating: updated.rating,
            comment: updated.comment,
            editedAt: now.toISOString(),
          },
        },
      });

      return updated;
    });

    return {
      statusCode: HttpStatus.OK,
      message: 'Chỉnh sửa đánh giá thành công',
      data: {
        id: updatedReview.id,
        orderId: updatedReview.orderId,
        rating: updatedReview.rating,
        attitudeRating: updatedReview.attitudeRating,
        qualityRating: updatedReview.qualityRating,
        speedRating: updatedReview.speedRating,
        comment: updatedReview.comment,
        status: updatedReview.status,
        isEdited: updatedReview.isEdited,
        editedAt: updatedReview.editedAt,
        createdAt: updatedReview.createdAt,
        updatedAt: updatedReview.updatedAt,
        customer: updatedReview.customer,
        worker: updatedReview.worker,
        media: (updatedReview.media || []).map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      },
    };
  }

  /**
   * Kiểm tra xem caller có quyền xem review không (helper dùng chung cho getReviewByOrderId và getReviewById)
   * - Published: ai cũng thấy
   * - Hidden/flagged/removed: chỉ customer sở hữu, worker, hoặc admin mới thấy
   */
  private canViewNonPublishedReview(
    review: { customerUserId: string; workerUserId: string },
    caller?: { userId: string; roles?: string[]; permissions?: string[] },
  ): boolean {
    if (!caller) return false;
    if (caller.userId === review.customerUserId) return true;
    if (caller.userId === review.workerUserId) return true;
    const roles = (caller.roles || []).map((r) => r.toLowerCase());
    if (roles.includes('admin')) return true;
    if ((caller.permissions || []).includes(StandardPermissions.USER_MANAGE))
      return true;
    return false;
  }

  /**
   * Lấy thông tin đánh giá theo mã đơn hàng
   */
  async getReviewByOrderId(
    orderId: string,
    caller?: { userId: string; roles?: string[]; permissions?: string[] },
  ) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        orderId,
      );
    if (!isUuid) {
      throw new BadRequestException('Mã đơn hàng không đúng định dạng UUID');
    }

    const review = await this.db.workerReview.findUnique({
      where: { orderId },
      include: {
        media: true,
        customer: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
        worker: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    if (!review) {
      throw new NotFoundException('Đơn hàng này chưa có đánh giá');
    }

    // P1-03: Kiểm tra visibility — nếu review không ở trạng thái published, chỉ cho phép người có quyền xem
    if (review.status !== 'published') {
      if (!this.canViewNonPublishedReview(review, caller)) {
        throw new NotFoundException('Đơn hàng này chưa có đánh giá');
      }
    }

    return {
      statusCode: HttpStatus.OK,
      data: {
        id: review.id,
        orderId: review.orderId,
        rating: review.rating,
        attitudeRating: review.attitudeRating,
        qualityRating: review.qualityRating,
        speedRating: review.speedRating,
        comment: review.comment,
        status: review.status,
        isEdited: review.isEdited,
        editedAt: review.editedAt,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        customer: review.customer,
        worker: review.worker,
        media: (review.media || []).map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      },
    };
  }

  /**
   * Lấy chi tiết một đánh giá theo reviewId
   */
  async getReviewById(
    reviewId: string,
    caller?: { userId: string; roles?: string[]; permissions?: string[] },
  ) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        reviewId,
      );
    if (!isUuid) {
      throw new BadRequestException('Mã đánh giá không đúng định dạng UUID');
    }

    const review = await this.db.workerReview.findUnique({
      where: { id: reviewId },
      include: {
        media: true,
        customer: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
        worker: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    if (!review) {
      throw new NotFoundException('Không tìm thấy đánh giá');
    }

    // P1-03: Kiểm tra visibility — nếu review không ở trạng thái published, chỉ cho phép người có quyền xem
    if (review.status !== 'published') {
      if (!this.canViewNonPublishedReview(review, caller)) {
        throw new NotFoundException('Không tìm thấy đánh giá');
      }
    }

    return {
      statusCode: HttpStatus.OK,
      data: {
        id: review.id,
        orderId: review.orderId,
        rating: review.rating,
        attitudeRating: review.attitudeRating,
        qualityRating: review.qualityRating,
        speedRating: review.speedRating,
        comment: review.comment,
        status: review.status,
        isEdited: review.isEdited,
        editedAt: review.editedAt,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        customer: review.customer,
        worker: review.worker,
        media: (review.media || []).map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      },
    };
  }

  /**
   * Khởi tạo chữ ký direct upload video nhận xét đánh giá lên Cloudinary
   */
  async createReviewVideoSignature(
    userId: string,
    dto: { fileName?: string; mimeType: string; fileSize?: number },
  ) {
    if (!this.cloudinaryService) {
      throw new BadRequestException('Dịch vụ Cloudinary chưa sẵn sàng');
    }
    const signature = await this.cloudinaryService.createVideoUploadSignature(
      {
        fileName: dto.fileName || `review-video-${Date.now()}.mp4`,
        mimeType: dto.mimeType,
        fileSize: dto.fileSize || 10 * 1024 * 1024,
        intent: 'review',
      },
      userId,
    );

    return {
      statusCode: HttpStatus.OK,
      message: 'Khởi tạo chữ ký upload video đánh giá thành công',
      data: {
        ...signature,
      },
    };
  }
}
