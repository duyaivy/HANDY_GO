import crypto from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserTrustPrismaService } from '@app/database';
import { RegisterRole, Role, StandardPermissions } from '@app/auth';
import { UserTrustServiceService } from './user-trust-service.service.js';
import { CatalogClient } from './clients/catalog.client.js';
import { OrderClient } from './clients/order.client.js';
import { AuthClient } from './clients/auth.client.js';
import { CloudinaryService } from '@app/cloudinary';

describe('UserTrustServiceService', () => {
  let service: UserTrustServiceService;
  let dbMock: any;
  let catalogClientMock: any;
  let orderClientMock: any;
  let authClientMock: { getUserPhone: ReturnType<typeof vi.fn> };
  let cloudinaryMock: any;

  beforeEach(async () => {
    dbMock = {
      eventInbox: {
        findUnique: vi.fn(),
        create: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
      },
      workerOrderContribution: {
        findUnique: vi.fn(),
        create: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
        count: vi.fn(),
      },
      customerProfile: {
        findUnique: vi.fn(),
        create: vi.fn(),
        upsert: vi.fn(),
      },
      userBankAccount: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
        count: vi.fn(),
      },
      workerProfile: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        upsert: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      workerReview: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        count: vi.fn(),
        aggregate: vi.fn(),
      },
      outboxEvent: {
        create: vi.fn(),
      },
      kycCase: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      workerServiceRegistration: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      workerServiceOffering: {
        upsert: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      workerServiceArea: {
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      $queryRaw: vi.fn(),
      $executeRaw: vi.fn().mockResolvedValue(1),
      $transaction: vi.fn(async (cb) => cb(dbMock)),
    };

    catalogClientMock = {
      getService: vi.fn().mockResolvedValue({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'Sửa chữa điện',
      }),
      getServices: vi.fn(),
    };

    orderClientMock = {
      getOrder: vi.fn(),
    };
    authClientMock = { getUserPhone: vi.fn().mockResolvedValue(null) };

    const verifier = new CloudinaryService(
      {} as any,
      { cloudinaryApiSecret: 'test-secret' } as any,
    );
    cloudinaryMock = {
      verifyReviewMedia: verifier.verifyReviewMedia.bind(verifier),
      uploadImage: vi.fn(),
      createVideoUploadSignature: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserTrustServiceService,
        { provide: UserTrustPrismaService, useValue: dbMock },
        { provide: CatalogClient, useValue: catalogClientMock },
        { provide: OrderClient, useValue: orderClientMock },
        { provide: AuthClient, useValue: authClientMock },
        { provide: CloudinaryService, useValue: cloudinaryMock },
      ],
    }).compile();

    service = module.get<UserTrustServiceService>(UserTrustServiceService);
  });

  describe('handleUserRegistered', () => {
    const event = {
      eventId: 'evt-001',
      eventVersion: 2,
      occurredAt: new Date(),
      producer: 'auth-service',
      data: {
        userId: 'user-001',
        accountId: 'account-001',
        fullName: 'Nguyen Van A',
        role: RegisterRole.CUSTOMER,
      },
    };

    it('should create user and customer profile when event is received for the first time', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.user.findUnique.mockResolvedValue(null);
      dbMock.user.create.mockResolvedValue({ id: 'user-001' });
      dbMock.customerProfile.upsert.mockResolvedValue({ id: 'prof-001' });

      const result = await service.handleUserRegistered(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(false);
      expect(dbMock.eventInbox.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ id: 'evt-001' }),
        }),
      );
      expect(dbMock.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ id: 'user-001' }),
        }),
      );
      expect(dbMock.customerProfile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-001' },
          create: expect.objectContaining({ userId: 'user-001' }),
        }),
      );
      expect(dbMock.workerProfile.upsert).not.toHaveBeenCalled();
    });

    it('should be idempotent and skip processing if eventId already exists in eventInbox', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue({ id: 'evt-001' });

      const result = await service.handleUserRegistered(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(true);
      expect(dbMock.eventInbox.create).not.toHaveBeenCalled();
      expect(dbMock.user.create).not.toHaveBeenCalled();
    });

    it('should create both customer and draft worker profiles when eventVersion 3 is received', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.user.findUnique.mockResolvedValue(null);
      dbMock.user.create.mockResolvedValue({ id: 'user-unified' });
      dbMock.customerProfile.upsert.mockResolvedValue({ id: 'cust-prof' });
      dbMock.workerProfile.upsert.mockResolvedValue({ id: 'work-prof' });

      const eventV3 = {
        eventId: 'evt-v3-001',
        eventVersion: 3,
        occurredAt: new Date(),
        producer: 'auth-service',
        data: {
          userId: 'user-unified',
          accountId: 'acc-unified',
          fullName: 'Unified User',
          roles: ['Customer', 'Worker'],
        },
      };

      const result = await service.handleUserRegistered(eventV3);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(false);
      expect(dbMock.eventInbox.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ id: 'evt-v3-001' }),
        }),
      );
      expect(dbMock.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            id: 'user-unified',
            fullName: 'Unified User',
            status: 'active',
          }),
        }),
      );
      expect(dbMock.customerProfile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-unified' },
          create: expect.objectContaining({ userId: 'user-unified' }),
        }),
      );
      expect(dbMock.workerProfile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-unified' },
          create: expect.objectContaining({
            userId: 'user-unified',
            status: 'draft',
            verifiedAt: null,
          }),
        }),
      );
    });

    it('should be idempotent and skip eventVersion 3 if already in inbox', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue({ id: 'evt-v3-001' });

      const eventV3 = {
        eventId: 'evt-v3-001',
        eventVersion: 3,
        occurredAt: new Date(),
        producer: 'auth-service',
        data: {
          userId: 'user-unified',
          accountId: 'acc-unified',
          fullName: 'Unified User',
          roles: ['Customer', 'Worker'],
        },
      };

      const result = await service.handleUserRegistered(eventV3);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(true);
      expect(dbMock.eventInbox.create).not.toHaveBeenCalled();
      expect(dbMock.customerProfile.upsert).not.toHaveBeenCalled();
      expect(dbMock.workerProfile.upsert).not.toHaveBeenCalled();
    });

    it('creates only a draft WorkerProfile for Worker registration', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.user.findUnique.mockResolvedValue(null);
      dbMock.user.create.mockResolvedValue({ id: 'user-worker' });

      const result = await service.handleUserRegistered({
        ...event,
        eventId: 'evt-worker',
        data: {
          ...event.data,
          userId: 'user-worker',
          role: RegisterRole.WORKER,
        },
      });

      expect(result.processed).toBe(true);
      expect(dbMock.workerProfile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-worker' },
          create: expect.objectContaining({
            userId: 'user-worker',
            status: 'draft',
          }),
        }),
      );
      expect(dbMock.customerProfile.upsert).not.toHaveBeenCalled();
    });
  });

  describe('handleOrderCompleted', () => {
    const workerUserId = 'worker-uuid-1';
    const orderId = 'order-uuid-1';
    const event = {
      eventId: 'evt-order-completed-1',
      eventType: 'order.completed',
      producer: 'order-service',
      occurredAt: new Date(),
      data: {
        orderId,
        workerUserId,
      },
    };

    it('increments completedOrderCount and ensures orderCountTotal >= completedOrderCount', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        completedOrderCount: 5,
        orderCountTotal: 5,
      });

      const result = await service.handleOrderCompleted(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(false);
      expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'wp-1' },
          data: expect.objectContaining({
            completedOrderCount: 6,
            orderCountTotal: 6,
          }),
        }),
      );
      expect(dbMock.eventInbox.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'evt-order-completed-1' },
        }),
      );
    });

    it('keeps orderCountTotal unchanged if it was already greater than new completed count', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        completedOrderCount: 2,
        orderCountTotal: 10,
      });
      // Order had already contributed to total when it was created
      dbMock.workerOrderContribution.findUnique.mockResolvedValue({
        orderId,
        workerUserId,
        hasContributedTotal: true,
        hasContributedCompleted: false,
      });

      const result = await service.handleOrderCompleted(event);

      expect(result.processed).toBe(true);
      expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'wp-1' },
          data: expect.objectContaining({
            completedOrderCount: 3,
            orderCountTotal: 10,
          }),
        }),
      );
    });

    it('handles out-of-order delivery: order.completed before order.created yields exactly 1 completed and 1 total', async () => {
      const orderOutOfOrder = 'order-out-of-order-1';
      let currentCompleted = 0;
      let currentTotal = 0;
      let contributionRecord: any = null;

      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockImplementation(async () => ({
        id: 'wp-1',
        userId: workerUserId,
        completedOrderCount: currentCompleted,
        orderCountTotal: currentTotal,
      }));
      dbMock.workerOrderContribution.findUnique.mockImplementation(
        async () => contributionRecord,
      );
      dbMock.workerOrderContribution.upsert.mockImplementation(
        async ({ create, update }: any) => {
          if (!contributionRecord) {
            contributionRecord = { ...create };
          } else {
            contributionRecord = { ...contributionRecord, ...update };
          }
          return contributionRecord;
        },
      );
      dbMock.workerProfile.update.mockImplementation(async ({ data }: any) => {
        currentCompleted = data.completedOrderCount ?? currentCompleted;
        currentTotal = data.orderCountTotal ?? currentTotal;
        return {
          id: 'wp-1',
          completedOrderCount: currentCompleted,
          orderCountTotal: currentTotal,
        };
      });

      // 1. order.completed arrives FIRST
      const completedEvt = {
        eventId: 'evt-comp-first',
        eventType: 'order.completed',
        data: { orderId: orderOutOfOrder, workerUserId },
      };
      await service.handleOrderCompleted(completedEvt);
      expect(currentCompleted).toBe(1);
      expect(currentTotal).toBe(1);

      // 2. order.created arrives LATER for the same order
      const createdEvt = {
        eventId: 'evt-created-second',
        eventType: 'order.created',
        data: { orderId: orderOutOfOrder, workerUserId },
      };
      await service.handleOrderCreated(createdEvt);
      // Total MUST remain 1, NOT increment to 2!
      expect(currentCompleted).toBe(1);
      expect(currentTotal).toBe(1);
    });

    it('handles in-order delivery: order.created before order.completed yields exactly 1 completed and 1 total', async () => {
      const orderInOrder = 'order-in-order-1';
      let currentCompleted = 0;
      let currentTotal = 0;
      let contributionRecord: any = null;

      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockImplementation(async () => ({
        id: 'wp-1',
        userId: workerUserId,
        completedOrderCount: currentCompleted,
        orderCountTotal: currentTotal,
      }));
      dbMock.workerOrderContribution.findUnique.mockImplementation(
        async () => contributionRecord,
      );
      dbMock.workerOrderContribution.upsert.mockImplementation(
        async ({ create, update }: any) => {
          if (!contributionRecord) {
            contributionRecord = { ...create };
          } else {
            contributionRecord = { ...contributionRecord, ...update };
          }
          return contributionRecord;
        },
      );
      dbMock.workerProfile.update.mockImplementation(async ({ data }: any) => {
        currentCompleted = data.completedOrderCount ?? currentCompleted;
        currentTotal = data.orderCountTotal ?? currentTotal;
        return {
          id: 'wp-1',
          completedOrderCount: currentCompleted,
          orderCountTotal: currentTotal,
        };
      });

      // 1. order.created arrives FIRST
      await service.handleOrderCreated({
        eventId: 'evt-created-first',
        eventType: 'order.created',
        data: { orderId: orderInOrder, workerUserId },
      });
      expect(currentCompleted).toBe(0);
      expect(currentTotal).toBe(1);

      // 2. order.completed arrives LATER
      await service.handleOrderCompleted({
        eventId: 'evt-comp-second',
        eventType: 'order.completed',
        data: { orderId: orderInOrder, workerUserId },
      });
      expect(currentCompleted).toBe(1);
      expect(currentTotal).toBe(1);
    });

    it('throws WorkerProfileNotReadyException when worker profile is missing and does not mark event as processed', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockResolvedValue(null);

      await expect(service.handleOrderCompleted(event)).rejects.toThrow(
        'WorkerProfile not found',
      );
      expect(dbMock.eventInbox.upsert).not.toHaveBeenCalled();
      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
    });

    it('is idempotent and skips if event is already in eventInbox', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue({
        id: 'evt-order-completed-1',
        processedAt: new Date(),
      });

      const result = await service.handleOrderCompleted(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(true);
      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      expect(dbMock.eventInbox.upsert).not.toHaveBeenCalled();
    });

    it('handles payload format with payloadObj or top-level workerId', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        completedOrderCount: 0,
        orderCountTotal: 0,
      });

      const outboxStyleEvent = {
        id: 'evt-outbox-1',
        eventType: 'order.completed',
        payload: {
          orderId: 'order-123',
          workerId: workerUserId,
        },
      };

      const result = await service.handleOrderCompleted(outboxStyleEvent);

      expect(result.processed).toBe(true);
      expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'wp-1' },
          data: expect.objectContaining({
            completedOrderCount: 1,
            orderCountTotal: 1,
          }),
        }),
      );
    });

    it('returns processed false when workerUserId is missing', async () => {
      const invalidEvent = {
        eventId: 'evt-no-worker',
        data: {},
      };

      const result = await service.handleOrderCompleted(invalidEvent);

      expect(result.processed).toBe(false);
      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
    });
  });

  describe('handleOrderCreated', () => {
    const workerUserId = 'worker-uuid-1';
    const event = {
      eventId: 'evt-order-created-1',
      eventType: 'order.created',
      data: {
        orderId: 'order-1',
        workerUserId,
      },
    };

    it('increments orderCountTotal when an order is created', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue(null);
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        orderCountTotal: 3,
      });

      const result = await service.handleOrderCreated(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(false);
      expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'wp-1' },
          data: expect.objectContaining({
            orderCountTotal: 4,
          }),
        }),
      );
    });

    it('is idempotent on duplicate order.created event', async () => {
      dbMock.eventInbox.findUnique.mockResolvedValue({
        id: 'evt-order-created-1',
        processedAt: new Date(),
      });

      const result = await service.handleOrderCreated(event);

      expect(result.processed).toBe(true);
      expect(result.idempotent).toBe(true);
      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
    });
  });

  describe('getUserAuthStatus', () => {
    it('should return user status and provisioned flag', async () => {
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-001',
        status: 'active',
        customerProfile: { id: 'prof-001' },
      });

      const result = await service.getUserAuthStatus('user-001', [
        RegisterRole.CUSTOMER,
      ]);
      expect(result).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: true,
      });
    });

    it('should return exists: false when user is not found', async () => {
      dbMock.user.findUnique.mockResolvedValue(null);

      const result = await service.getUserAuthStatus('non-existent', [
        RegisterRole.CUSTOMER,
      ]);
      expect(result).toEqual({
        exists: false,
        status: 'none',
        isProvisioned: false,
      });
    });

    it('checks WorkerProfile rather than CustomerProfile for Worker login', async () => {
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-worker',
        status: 'active',
        customerProfile: null,
        workerProfile: { status: 'draft' },
      });

      expect(
        await service.getUserAuthStatus('user-worker', [RegisterRole.WORKER]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: true,
      });
      expect(
        await service.getUserAuthStatus('user-worker', [RegisterRole.CUSTOMER]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: false,
      });
    });

    it('allows an Admin user without a Customer or Worker profile', async () => {
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-admin',
        status: 'active',
        customerProfile: null,
        workerProfile: null,
      });

      expect(
        await service.getUserAuthStatus('user-admin', [Role.ADMIN]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: true,
      });
      expect(await service.getUserAuthStatus('user-admin', [])).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: false,
      });
    });

    it('requires both customerProfile and workerProfile for unified account with Customer and Worker roles', async () => {
      // 1. Both profiles exist -> isProvisioned: true
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-unified',
        status: 'active',
        customerProfile: { id: 'cust-1' },
        workerProfile: { id: 'work-1', status: 'draft' },
      });

      expect(
        await service.getUserAuthStatus('user-unified', [
          RegisterRole.CUSTOMER,
          RegisterRole.WORKER,
        ]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: true,
      });

      // 2. Missing workerProfile -> isProvisioned: false
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-unified',
        status: 'active',
        customerProfile: { id: 'cust-1' },
        workerProfile: null,
      });

      expect(
        await service.getUserAuthStatus('user-unified', [
          RegisterRole.CUSTOMER,
          RegisterRole.WORKER,
        ]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: false,
      });

      // 3. Missing customerProfile -> isProvisioned: false
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-unified',
        status: 'active',
        customerProfile: null,
        workerProfile: { id: 'work-1', status: 'draft' },
      });

      expect(
        await service.getUserAuthStatus('user-unified', [
          RegisterRole.CUSTOMER,
          RegisterRole.WORKER,
        ]),
      ).toEqual({
        exists: true,
        status: 'active',
        isProvisioned: false,
      });
    });
  });

  describe('getProfile', () => {
    it('should allow user to read their own profile', async () => {
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-001',
        fullName: 'Nguyen Van A',
        avatarUrl: null,
        customerProfile: { bio: null },
      });

      const result: any = await service.getProfile('user-001', 'user-001', [
        StandardPermissions.PROFILE_READ,
      ]);

      expect(result.statusCode).toBe(200);
      expect(result.data.id).toBe('user-001');
      expect(result.data).not.toHaveProperty('phone');
      expect(result.data).not.toHaveProperty('email');
    });

    it('should forbid reading other user profile without user:read permission', async () => {
      await expect(
        service.getProfile('user-001', 'user-002', [
          StandardPermissions.PROFILE_READ,
        ]),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow admin with user:read to view another user profile', async () => {
      dbMock.user.findUnique.mockResolvedValue({
        id: 'user-002',
        fullName: 'Nguyen Van B',
      });

      const result: any = await service.getProfile('admin-001', 'user-002', [
        StandardPermissions.USER_READ,
      ]);

      expect(result.statusCode).toBe(200);
      expect(result.data.id).toBe('user-002');
    });

    it('should throw NotFoundException if user does not exist', async () => {
      dbMock.user.findUnique.mockResolvedValue(null);

      await expect(
        service.getProfile('user-001', 'user-001', [
          StandardPermissions.PROFILE_READ,
        ]),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getWorkerOrderSummary', () => {
    it('returns a flat worker summary for an active worker', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        userId: 'worker-101',
        averageRating: 4.85,
        ratingCount: 15,
        completedOrderCount: 42,
        orderCountTotal: 45,
        user: {
          id: 'worker-101',
          fullName: 'Trần Văn Thợ',
          avatarUrl: 'https://cdn.example.com/worker.jpg',
          status: 'active',
        },
        serviceOfferings: [{ title: 'Chuyên sửa điện nước' }],
      });

      const result: any = await service.getWorkerOrderSummary('worker-101');
      expect(result.statusCode).toBe(200);
      expect(result.data.workerUserId).toBe('worker-101');
      expect(result.data.fullName).toBe('Trần Văn Thợ');
      expect(result.data.avatarUrl).toBe('https://cdn.example.com/worker.jpg');
      expect(result.data.averageRating).toBe(4.85);
      expect(result.data.completedOrderCount).toBe(42);
      expect(result.data.orderCountTotal).toBe(45);
      expect(result.data.headline).toBe('Chuyên sửa điện nước');
    });

    it('falls back to the user record before a worker profile exists', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue(null);
      dbMock.user.findUnique.mockResolvedValue({
        id: 'worker-102',
        fullName: 'Lê Văn Thợ Mới',
        avatarUrl: null,
        status: 'active',
      });

      const result: any = await service.getWorkerOrderSummary('worker-102');
      expect(result.statusCode).toBe(200);
      expect(result.data.workerUserId).toBe('worker-102');
      expect(result.data.fullName).toBe('Lê Văn Thợ Mới');
      expect(result.data.averageRating).toBeNull();
      expect(result.data.completedOrderCount).toBe(0);
      expect(result.data.orderCountTotal).toBe(0);
    });

    it('throws when no active worker or user exists', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue(null);
      dbMock.user.findUnique.mockResolvedValue(null);

      await expect(
        service.getWorkerOrderSummary('non-existent'),
      ).rejects.toThrow(NotFoundException);
    });

    it('sanitizes contact info in headline for non-admin callers while preserving for Admin', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        userId: 'worker-103',
        averageRating: 4.9,
        ratingCount: 5,
        completedOrderCount: 10,
        orderCountTotal: 10,
        user: {
          id: 'worker-103',
          fullName: 'Phạm Văn Thợ',
          avatarUrl: null,
          status: 'active',
        },
        serviceOfferings: [
          { title: 'Sửa điện 0912345678 hoặc tho@gmail.com qua Zalo' },
        ],
      });

      const customerSummary: any = await service.getWorkerOrderSummary(
        'worker-103',
        [Role.CUSTOMER],
      );
      expect(customerSummary.data.headline).not.toContain('0912345678');
      expect(customerSummary.data.headline).not.toContain('tho@gmail.com');
      expect(customerSummary.data.headline).not.toMatch(/\bzalo\b/i);

      const workerSummary: any = await service.getWorkerOrderSummary(
        'worker-103',
        [Role.WORKER],
      );
      expect(workerSummary.data.headline).not.toContain('0912345678');

      const adminSummary: any = await service.getWorkerOrderSummary(
        'worker-103',
        [Role.ADMIN],
      );
      expect(adminSummary.data.headline).toBe(
        'Sửa điện 0912345678 hoặc tho@gmail.com qua Zalo',
      );
    });
  });

  describe('listUsers', () => {
    it('should return paginated list of users with default params', async () => {
      dbMock.user.count.mockResolvedValue(2);
      dbMock.user.findMany.mockResolvedValue([
        {
          id: 'user-1',
          fullName: 'Nguyen Van A',
          avatarUrl: null,
          status: 'active',
          customerProfile: {
            id: 'cp-1',
            bio: 'Customer bio',
            createdAt: new Date(),
          },
          workerProfile: null,
          bankAccounts: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'user-2',
          fullName: 'Tran Van B',
          avatarUrl: 'https://cdn.com/b.jpg',
          status: 'active',
          customerProfile: null,
          workerProfile: {
            id: 'wp-1',
            status: 'verified',
            averageRating: 5.0,
            ratingCount: 10,
            completedOrderCount: 15,
            orderCountTotal: 15,
          },
          bankAccounts: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const result: any = await service.listUsers({});

      expect(result.statusCode).toBe(200);
      expect(result.data).toHaveLength(2);
      expect(result.data[0].roles).toContain('customer');
      expect(result.data[1].roles).toContain('worker');
      expect(result.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
      });
    });

    it('should filter by role=worker and search term', async () => {
      dbMock.user.count.mockResolvedValue(1);
      dbMock.user.findMany.mockResolvedValue([
        {
          id: 'user-2',
          fullName: 'Tran Van B',
          avatarUrl: null,
          status: 'active',
          customerProfile: null,
          workerProfile: { id: 'wp-1', status: 'verified' },
          bankAccounts: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const result: any = await service.listUsers({
        role: 'worker',
        search: 'Tran',
        page: 1,
        limit: 10,
      });

      expect(result.statusCode).toBe(200);
      expect(dbMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            workerProfile: { isNot: null },
            fullName: { contains: 'Tran', mode: 'insensitive' },
          }),
          skip: 0,
          take: 10,
        }),
      );
    });

    it('should filter by role=customer and UUID search', async () => {
      dbMock.user.count.mockResolvedValue(1);
      dbMock.user.findMany.mockResolvedValue([]);

      const testUuid = '11111111-2222-3333-4444-555555555555';
      await service.listUsers({
        role: 'customer',
        search: testUuid,
      });

      expect(dbMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            customerProfile: { isNot: null },
            OR: [
              { id: testUuid },
              { fullName: { contains: testUuid, mode: 'insensitive' } },
            ],
          }),
        }),
      );
    });

    it('should filter customers and workers by single or multiple account statuses', async () => {
      dbMock.user.count.mockResolvedValue(0);
      dbMock.user.findMany.mockResolvedValue([]);

      await service.listUsers({
        role: 'customer',
        status: ['active'],
      });
      expect(dbMock.user.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            customerProfile: { isNot: null },
            status: 'active',
          }),
        }),
      );

      await service.listUsers({
        role: 'worker',
        status: ['active', 'suspended'],
      });
      expect(dbMock.user.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            workerProfile: { isNot: null },
            status: { in: ['active', 'suspended'] },
          }),
        }),
      );
    });
  });

  describe('updateProfile', () => {
    it('should allow user to update their own profile', async () => {
      dbMock.user.findUnique.mockResolvedValue({ id: 'user-001' });
      dbMock.user.update.mockResolvedValue({
        id: 'user-001',
        fullName: 'Nguyen Van New',
      });

      const result: any = await service.updateProfile(
        'user-001',
        'user-001',
        { fullName: 'Nguyen Van New' },
        [StandardPermissions.PROFILE_UPDATE],
      );

      expect(result.statusCode).toBe(200);
      expect(result.data.fullName).toBe('Nguyen Van New');
    });

    it('should update avatarUrl and bio in customerProfile', async () => {
      dbMock.user.findUnique.mockResolvedValue({ id: 'user-001' });
      dbMock.customerProfile.upsert.mockResolvedValue({
        id: 'cp-1',
        bio: 'Thợ lành nghề',
      });
      dbMock.user.update.mockResolvedValue({
        id: 'user-001',
        fullName: 'Nguyen Van A',
        avatarUrl: 'https://cloudinary.com/avatar.jpg',
        customerProfile: { bio: 'Thợ lành nghề' },
      });

      const result: any = await service.updateProfile(
        'user-001',
        'user-001',
        {
          avatarUrl: 'https://cloudinary.com/avatar.jpg',
          bio: 'Thợ lành nghề',
        },
        [StandardPermissions.PROFILE_UPDATE],
      );

      expect(result.statusCode).toBe(200);
      expect(result.data.avatarUrl).toBe('https://cloudinary.com/avatar.jpg');
      expect(result.data.customerProfile.bio).toBe('Thợ lành nghề');
    });

    it('should upload avatar via Cloudinary and save avatarUrl', async () => {
      const cloudinaryMock = {
        uploadImage: vi.fn().mockResolvedValue({
          url: 'https://cloudinary.com/uploaded.jpg',
          publicId: 'pid-1',
          format: 'jpg',
          bytes: 1024,
        }),
      };
      (service as any).cloudinaryService = cloudinaryMock;

      dbMock.user.findUnique.mockResolvedValue({ id: 'user-001' });
      dbMock.user.update.mockResolvedValue({
        id: 'user-001',
        fullName: 'Nguyen Van A',
        avatarUrl: 'https://cloudinary.com/uploaded.jpg',
      });

      const fakeFile = {
        buffer: Buffer.from('img'),
        mimetype: 'image/jpeg',
      } as any;
      const result: any = await service.uploadAvatar('user-001', fakeFile);

      expect(result.statusCode).toBe(200);
      expect(result.data.avatarUrl).toBe('https://cloudinary.com/uploaded.jpg');
      expect(cloudinaryMock.uploadImage).toHaveBeenCalledWith(fakeFile);
    });

    it('should manage bank accounts (get, add, delete)', async () => {
      dbMock.userBankAccount.findMany.mockResolvedValue([
        { id: 'bank-1', bankCode: 'VCB', accountNumber: '123' },
      ]);
      const getResult: any = await service.getBankAccounts('user-001');
      expect(getResult.statusCode).toBe(200);
      expect(getResult.data).toHaveLength(1);

      dbMock.userBankAccount.count.mockResolvedValue(0);
      dbMock.userBankAccount.create.mockResolvedValue({
        id: 'bank-2',
        bankCode: 'MB',
        accountNumber: '456',
        isDefault: true,
      });
      const addResult: any = await service.addBankAccount('user-001', {
        bankCode: 'MB',
        bankName: 'MBBank',
        accountNumber: '456',
        accountHolderName: 'NGUYEN VAN A',
      });
      expect(addResult.statusCode).toBe(201);
      expect(addResult.data.isDefault).toBe(true);

      dbMock.userBankAccount.findFirst.mockResolvedValue({
        id: 'bank-2',
        userId: 'user-001',
      });
      dbMock.userBankAccount.delete.mockResolvedValue({ id: 'bank-2' });
      const delResult: any = await service.deleteBankAccount(
        'user-001',
        'bank-2',
      );
      expect(delResult.statusCode).toBe(200);
    });

    it('should forbid updating another user profile without user:manage permission', async () => {
      await expect(
        service.updateProfile(
          'user-001',
          'user-002',
          { fullName: 'Hacked Name' },
          [StandardPermissions.PROFILE_UPDATE],
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getAllActiveUserIds', () => {
    it('should return all active user IDs when targetGroup is ALL or omitted', async () => {
      dbMock.user.findMany.mockResolvedValue([
        { id: 'user-1' },
        { id: 'user-2' },
      ]);

      const result = await service.getAllActiveUserIds();
      expect(result).toEqual({ userIds: ['user-1', 'user-2'] });
      expect(dbMock.user.findMany).toHaveBeenCalledWith({
        where: { status: 'active' },
        select: { id: true },
      });
    });

    it('should filter by customerProfile when targetGroup is CUSTOMERS', async () => {
      dbMock.user.findMany.mockResolvedValue([{ id: 'cust-1' }]);

      const result = await service.getAllActiveUserIds('CUSTOMERS');
      expect(result).toEqual({ userIds: ['cust-1'] });
      expect(dbMock.user.findMany).toHaveBeenCalledWith({
        where: { status: 'active', customerProfile: { isNot: null } },
        select: { id: true },
      });
    });

    it('should filter by workerProfile when targetGroup is WORKERS', async () => {
      dbMock.user.findMany.mockResolvedValue([{ id: 'work-1' }]);

      const result = await service.getAllActiveUserIds('WORKERS');
      expect(result).toEqual({ userIds: ['work-1'] });
      expect(dbMock.user.findMany).toHaveBeenCalledWith({
        where: { status: 'active', workerProfile: { isNot: null } },
        select: { id: true },
      });
    });
  });

  describe('getWorkerPublicProfile', () => {
    const validWorkerId = '00000000-0000-0000-0000-000000000001';
    const validUserId = '00000000-0000-0000-0000-000000000002';

    it('should throw BadRequestException if worker identifier is not UUID', async () => {
      await expect(
        service.getWorkerPublicProfile('invalid-uuid'),
      ).rejects.toThrow('Mã định danh thợ không đúng định dạng UUID');
    });

    it('should throw NotFoundException if worker not found', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue(null);

      await expect(
        service.getWorkerPublicProfile(validWorkerId),
      ).rejects.toThrow(NotFoundException);
    });

    it('should return complete public worker profile with bio, stats, distribution, services, and reviews', async () => {
      const mockWorker = {
        id: validWorkerId,
        userId: validUserId,
        status: 'verified',
        averageRating: 4.85,
        ratingCount: 15,
        completedOrderCount: 20,
        orderCountTotal: 22,
        verifiedAt: new Date('2026-10-01T00:00:00Z'),
        approvedAt: new Date('2026-10-01T00:00:00Z'),
        createdAt: new Date('2026-09-01T00:00:00Z'),
        user: {
          fullName: 'Trần Thợ Lành Nghề',
          avatarUrl: 'https://example.com/avatar.jpg',
          status: 'active',
          customerProfile: {
            bio: 'Thợ điện nước 10 năm kinh nghiệm, tận tâm, chu đáo.',
          },
        },
        serviceOfferings: [
          {
            id: 'offering-1',
            serviceId: '00000000-0000-0000-0000-000000000010',
            title: 'Sửa điện nước dân dụng',
            description: 'Khắc phục mọi sự cố chập điện, rò rỉ nước',
            experienceYears: 10,
            isActive: true,
          },
        ],
        serviceAreas: [
          {
            id: 'area-1',
            latitude: 10.762622,
            longitude: 106.660172,
            radiusKm: 15,
            isActive: true,
          },
        ],
      };

      dbMock.workerProfile.findFirst.mockResolvedValue(mockWorker);
      dbMock.workerReview.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 12 } },
        { rating: 4, _count: { rating: 3 } },
      ]);
      dbMock.workerReview.findMany.mockResolvedValue([
        {
          id: 'review-1',
          orderId: '00000000-0000-0000-0000-000000000050',
          rating: 5,
          attitudeRating: 'good',
          qualityRating: 'excellent',
          speedRating: 'fast',
          comment: 'Thợ đến đúng giờ, làm rất nhiệt tình và sạch sẽ.',
          createdAt: new Date('2026-11-01T00:00:00Z'),
          customer: {
            id: 'cust-1',
            fullName: 'Lê Khách Hàng',
            avatarUrl: null,
          },
        },
      ]);

      authClientMock.getUserPhone.mockResolvedValue('+84912345678');
      const result: any = await service.getWorkerPublicProfile(
        validWorkerId,
        'cust-1',
        [Role.CUSTOMER],
      );

      expect(result.statusCode).toBe(200);
      expect(authClientMock.getUserPhone).toHaveBeenCalledWith(validUserId);
      expect(result.data.phone).toBe('09***78');
      expect(result.data.id).toBe(validWorkerId);
      expect(result.data.fullName).toBe('Trần Thợ Lành Nghề');
      expect(result.data.bio).toBe(
        'Thợ điện nước 10 năm kinh nghiệm, tận tâm, chu đáo.',
      );
      expect(result.data.headline).toBe('Sửa điện nước dân dụng');
      expect(result.data.isVerified).toBe(true);
      expect(result.data.stats.averageRating).toBe(4.85);
      expect(result.data.stats.ratingDistribution).toEqual({
        1: 0,
        2: 0,
        3: 0,
        4: 3,
        5: 12,
      });
      expect(result.data.services).toHaveLength(1);
      expect(result.data.services[0].title).toBe('Sửa điện nước dân dụng');
      expect(result.data.recentReviews).toHaveLength(1);
      expect(result.data.recentReviews[0].customer.fullName).toBe(
        'Lê Khách Hàng',
      );
    });

    it('should mask worker phone for Worker role and unauthenticated/unknown roles', async () => {
      const mockWorker = {
        id: validWorkerId,
        userId: validUserId,
        status: 'verified',
        averageRating: 4.8,
        ratingCount: 1,
        completedOrderCount: 1,
        orderCountTotal: 1,
        verifiedAt: new Date('2026-10-01T00:00:00Z'),
        approvedAt: new Date('2026-10-01T00:00:00Z'),
        createdAt: new Date('2026-09-01T00:00:00Z'),
        user: {
          fullName: 'Trần Thợ Lành Nghề',
          avatarUrl: null,
          status: 'active',
          customerProfile: { bio: null },
        },
        serviceOfferings: [],
        serviceAreas: [],
      };
      dbMock.workerProfile.findFirst.mockResolvedValue(mockWorker);
      dbMock.workerReview.groupBy.mockResolvedValue([]);
      dbMock.workerReview.findMany.mockResolvedValue([]);
      authClientMock.getUserPhone.mockResolvedValue('+84912345678');

      const workerResult: any = await service.getWorkerPublicProfile(
        validWorkerId,
        'worker-2',
        [Role.WORKER],
      );
      expect(workerResult.data.phone).toBe('09***78');

      const defaultResult: any =
        await service.getWorkerPublicProfile(validWorkerId);
      expect(defaultResult.data.phone).toBe('09***78');
    });

    it('should return full unmasked worker phone for Admin role', async () => {
      const mockWorker = {
        id: validWorkerId,
        userId: validUserId,
        status: 'verified',
        averageRating: 4.8,
        ratingCount: 1,
        completedOrderCount: 1,
        orderCountTotal: 1,
        verifiedAt: new Date('2026-10-01T00:00:00Z'),
        approvedAt: new Date('2026-10-01T00:00:00Z'),
        createdAt: new Date('2026-09-01T00:00:00Z'),
        user: {
          fullName: 'Trần Thợ Lành Nghề',
          avatarUrl: null,
          status: 'active',
          customerProfile: { bio: null },
        },
        serviceOfferings: [],
        serviceAreas: [],
      };
      dbMock.workerProfile.findFirst.mockResolvedValue(mockWorker);
      dbMock.workerReview.groupBy.mockResolvedValue([]);
      dbMock.workerReview.findMany.mockResolvedValue([]);
      authClientMock.getUserPhone.mockResolvedValue('+84912345678');

      const adminResult: any = await service.getWorkerPublicProfile(
        validWorkerId,
        'admin-1',
        [Role.ADMIN],
      );
      expect(adminResult.data.phone).toBe('+84912345678');
    });

    it('should sanitize embedded phone/email in bio, headline, and service descriptions for non-admin callers while preserving for Admin', async () => {
      const mockWorker = {
        id: validWorkerId,
        userId: validUserId,
        status: 'verified',
        averageRating: 4.8,
        ratingCount: 1,
        completedOrderCount: 1,
        orderCountTotal: 1,
        verifiedAt: new Date('2026-10-01T00:00:00Z'),
        approvedAt: new Date('2026-10-01T00:00:00Z'),
        createdAt: new Date('2026-09-01T00:00:00Z'),
        user: {
          fullName: 'Trần Thợ Lành Nghề',
          avatarUrl: null,
          status: 'active',
          customerProfile: {
            bio: 'Liên hệ 0912345678 hoặc tho@gmail.com qua Zalo',
          },
        },
        serviceOfferings: [
          {
            id: 'offering-1',
            serviceId: '00000000-0000-0000-0000-000000000010',
            title: 'Sửa điện 0912345678',
            description: 'Gọi +84912345678 hoặc mail nguyenvan@gmail.com',
            experienceYears: 5,
            isActive: true,
          },
        ],
        serviceAreas: [],
      };
      dbMock.workerProfile.findFirst.mockResolvedValue(mockWorker);
      dbMock.workerReview.groupBy.mockResolvedValue([]);
      dbMock.workerReview.findMany.mockResolvedValue([]);
      authClientMock.getUserPhone.mockResolvedValue('+84912345678');

      const customerRes: any = await service.getWorkerPublicProfile(
        validWorkerId,
        'cust-1',
        [Role.CUSTOMER],
      );
      expect(customerRes.data.bio).not.toContain('0912345678');
      expect(customerRes.data.bio).not.toContain('tho@gmail.com');
      expect(customerRes.data.headline).not.toContain('0912345678');
      expect(customerRes.data.services[0].title).not.toContain('0912345678');
      expect(customerRes.data.services[0].description).not.toContain(
        '+84912345678',
      );
      expect(customerRes.data.services[0].description).not.toContain(
        'nguyenvan@gmail.com',
      );

      const adminRes: any = await service.getWorkerPublicProfile(
        validWorkerId,
        'admin-1',
        [Role.ADMIN],
      );
      expect(adminRes.data.bio).toBe(
        'Liên hệ 0912345678 hoặc tho@gmail.com qua Zalo',
      );
      expect(adminRes.data.headline).toBe('Sửa điện 0912345678');
      expect(adminRes.data.services[0].description).toBe(
        'Gọi +84912345678 hoặc mail nguyenvan@gmail.com',
      );
    });

    it('should reject phone/email/off-platform contact info when updating bio or submitting worker service registration', async () => {
      dbMock.user.findUnique.mockResolvedValue({ id: 'user-1' });

      await expect(
        service.updateProfile('user-1', 'user-1', {
          bio: 'Gọi 0912345678 để đặt lịch',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateProfile('user-1', 'user-1', {
          bio: 'Mail: nguyenvan@gmail.com',
        }),
      ).rejects.toThrow(BadRequestException);

      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: 'wp-1',
        userId: 'user-1',
      });
      dbMock.workerServiceRegistration.findFirst.mockResolvedValue(null);
      catalogClientMock.getServices.mockResolvedValue([
        {
          id: '00000000-0000-0000-0000-000000000010',
          categoryId: 'cat-1',
          isActive: true,
          categoryIsActive: true,
          name: 'Sửa điện',
        },
      ]);

      await expect(
        service.submitWorkerServiceRegistration('user-1', {
          categoryIds: ['cat-1'],
          services: [
            {
              serviceId: '00000000-0000-0000-0000-000000000010',
              title: 'Sửa điện nhanh',
              description: 'Liên hệ Zalo 0912345678 hoặc mail worker@gmail.com',
              experienceYears: 3,
            },
          ],
          serviceArea: {
            address: 'Đà Nẵng',
            latitude: 16.05,
            longitude: 108.2,
            radiusKm: 10,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/a.jpg',
              fileType: 'image',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getWorkerReviews', () => {
    const validWorkerId = '00000000-0000-0000-0000-000000000001';

    it('should return paginated worker reviews', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: validWorkerId,
        userId: 'user-w1',
      });

      dbMock.workerReview.findMany.mockResolvedValue([
        {
          id: 'rev-1',
          orderId: 'order-1',
          rating: 5,
          attitudeRating: 'great',
          qualityRating: 'great',
          speedRating: 'fast',
          comment: 'Rất hài lòng',
          createdAt: new Date(),
          customer: {
            id: 'cust-1',
            fullName: 'Nguyễn Văn A',
            avatarUrl: null,
          },
        },
      ]);
      dbMock.workerReview.count.mockResolvedValue(1);

      const result: any = await service.getWorkerReviews(validWorkerId, {
        page: 1,
        limit: 10,
        rating: 5,
      });

      expect(result.statusCode).toBe(200);
      expect(result.data).toHaveLength(1);
      expect(result.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(dbMock.workerReview.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            workerUserId: 'user-w1',
            status: 'published',
            rating: 5,
          },
        }),
      );
    });

    it('should return worker reviews when self-viewing with "me" and currentUserId', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: validWorkerId,
        userId: 'user-w1',
        ratingCount: 1,
        averageRating: 5,
        user: { fullName: 'Thợ Giỏi', avatarUrl: 'https://avatar.png' },
      });
      dbMock.workerReview.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 1 } },
      ]);
      dbMock.workerReview.findMany.mockResolvedValue([
        {
          id: 'rev-1',
          orderId: 'order-1',
          rating: 5,
          attitudeRating: 'good',
          qualityRating: 'good',
          speedRating: 'good',
          comment: 'Rất tốt',
          createdAt: new Date(),
          customer: { id: 'c1', fullName: 'Khách A', avatarUrl: null },
          media: [
            {
              id: 'med-1',
              mediaType: 'image',
              mediaUrl: 'https://img.jpg',
              thumbnailUrl: null,
              createdAt: new Date(),
            },
          ],
        },
      ]);
      dbMock.workerReview.count.mockResolvedValue(1);

      const result: any = await service.getWorkerReviews('me', {}, 'user-w1');
      expect(result.statusCode).toBe(200);
      expect(result.worker.fullName).toBe('Thợ Giỏi');
      expect(result.stats.ratingDistribution[5]).toBe(1);
      expect(result.data[0].media).toHaveLength(1);
      expect(result.data[0].media[0].mediaUrl).toBe('https://img.jpg');
    });

    it('should throw BadRequestException if self-viewing "me" without currentUserId', async () => {
      await expect(service.getWorkerReviews('me', {})).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('Order Reviews (Customer reviews worker)', () => {
    const customerUserId = '00000000-0000-4000-8000-000000000001';
    const workerUserId = '00000000-0000-4000-8000-000000000002';
    const orderId = 'a0000000-0000-4000-8000-000000000001';
    const serviceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    it('rejects createReview if orderId is missing', async () => {
      await expect(
        service.createReview(customerUserId, { rating: 5 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects createReview if orderId is not a valid UUID', async () => {
      await expect(
        service.createReview(customerUserId, { rating: 5 }, 'invalid-id'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects createReview if order was already reviewed (ConflictException)', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue({
        id: 'rev-existing',
        orderId,
      });

      await expect(
        service.createReview(customerUserId, { rating: 5, orderId }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects createReview if current user is not customer of the order (ForbiddenException)', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId: 'someone-else',
        workerUserId,
        status: 'completed',
      });

      await expect(
        service.createReview(customerUserId, { rating: 5, orderId }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects createReview if order status is not completed (BadRequestException)', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId,
        workerUserId,
        status: 'in_progress',
      });

      await expect(
        service.createReview(customerUserId, { rating: 5, orderId }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects createReview if worker profile is not found', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId,
        workerUserId,
        serviceId,
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
      dbMock.workerProfile.findFirst.mockResolvedValue(null);

      await expect(
        service.createReview(customerUserId, { rating: 5, orderId }),
      ).rejects.toThrow(NotFoundException);
    });

    it('successfully creates review with stars, comment, media and updates worker stats', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId,
        workerUserId,
        serviceId,
        serviceName: 'Tên dịch vụ theo đơn',
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        user: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
      });

      const mockCreated = {
        id: 'rev-new',
        orderId,
        customerUserId,
        workerUserId,
        rating: 5,
        attitudeRating: 'good',
        qualityRating: 'good',
        speedRating: 'good',
        comment: 'Dịch vụ rất tốt!',
        status: 'published',
        createdAt: new Date(),
        customer: {
          id: customerUserId,
          fullName: 'Khách Hàng',
          avatarUrl: null,
        },
        worker: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
        media: [
          {
            id: 'med-1',
            mediaType: 'image',
            mediaUrl: 'https://cloudinary.com/img1.jpg',
            thumbnailUrl: null,
            createdAt: new Date(),
          },
        ],
      };

      dbMock.workerReview.create.mockResolvedValue(mockCreated);
      dbMock.workerReview.aggregate.mockResolvedValue({
        _avg: { rating: 4.8 },
        _count: { rating: 10 },
      });
      dbMock.workerProfile.updateMany.mockResolvedValue({ count: 1 });
      dbMock.outboxEvent.create.mockResolvedValue({ id: 'evt-1' });

      const dto = {
        rating: 5,
        comment: 'Dịch vụ rất tốt!',
        media: [
          {
            mediaType: 'image' as const,
            mediaUrl:
              'https://res.cloudinary.com/handygo/image/upload/img1.jpg',
            uploadReceipt: crypto
              .createHmac('sha256', 'test-secret')
              .update(`${customerUserId}:image:img1`)
              .digest('hex'),
          },
        ],
      };

      const result = await service.createReview(customerUserId, dto, orderId);

      expect(result.statusCode).toBe(201);
      expect(result.data.id).toBe('rev-new');
      expect(result.data.rating).toBe(5);
      expect(result.data.media).toHaveLength(1);
      expect(dbMock.workerReview.create).toHaveBeenCalled();
      expect(dbMock.workerReview.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            serviceId,
            serviceName: 'Tên dịch vụ theo đơn',
          }),
        }),
      );
      expect(catalogClientMock.getService).not.toHaveBeenCalled();
      expect(dbMock.workerProfile.updateMany).toHaveBeenCalledWith({
        where: { userId: workerUserId },
        data: {
          ratingCount: 10,
          averageRating: expect.any(Object),
        },
      });
      expect(dbMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'review.created',
          }),
        }),
      );
    });

    it('saves an eligible review if Catalog fails to resolve the service name', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId,
        workerUserId,
        serviceId,
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
      catalogClientMock.getService.mockRejectedValue(
        new ServiceUnavailableException('Catalog unavailable'),
      );
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        user: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
      });
      dbMock.workerReview.create.mockImplementation(({ data }: any) => ({
        id: 'rev-catalog-unavailable',
        ...data,
        customer: {
          id: customerUserId,
          fullName: 'Khách Hàng',
          avatarUrl: null,
        },
        worker: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
        media: [],
      }));
      dbMock.workerReview.aggregate.mockResolvedValue({
        _avg: { rating: 5 },
        _count: { rating: 1 },
      });
      dbMock.workerProfile.updateMany.mockResolvedValue({ count: 1 });
      dbMock.outboxEvent.create.mockResolvedValue({ id: 'evt-1' });

      const result = await service.createReview(
        customerUserId,
        { rating: 5 },
        orderId,
      );

      expect(result.statusCode).toBe(201);
      expect(dbMock.workerReview.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            serviceId,
            serviceName: null,
          }),
        }),
      );
    });

    it('uploads multipart image files and appends them to review media', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);
      orderClientMock.getOrder.mockResolvedValue({
        orderId,
        customerUserId,
        workerUserId,
        serviceId,
        status: 'completed',
        completedAt: new Date().toISOString(),
      });
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: 'wp-1',
        userId: workerUserId,
        user: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
      });

      cloudinaryMock.uploadImage.mockResolvedValue({
        url: 'https://cloudinary.com/uploaded.jpg',
      });

      dbMock.workerReview.create.mockImplementation(({ data }: any) => ({
        id: 'rev-upload',
        ...data,
        customer: {
          id: customerUserId,
          fullName: 'Khách Hàng',
          avatarUrl: null,
        },
        worker: { id: workerUserId, fullName: 'Thợ Giỏi', avatarUrl: null },
        media: [
          {
            id: 'med-upload',
            mediaType: 'image',
            mediaUrl: 'https://cloudinary.com/uploaded.jpg',
            thumbnailUrl: null,
            createdAt: new Date(),
          },
        ],
      }));
      dbMock.workerReview.aggregate.mockResolvedValue({
        _avg: { rating: 5 },
        _count: { rating: 1 },
      });
      dbMock.workerProfile.updateMany.mockResolvedValue({ count: 1 });
      dbMock.outboxEvent.create.mockResolvedValue({ id: 'evt-1' });

      const fakeFile = {
        buffer: Buffer.from('fake image'),
        originalname: 'img.jpg',
        mimetype: 'image/jpeg',
      } as Express.Multer.File;

      const result = await service.createReview(
        customerUserId,
        { rating: 5, comment: 'Đẹp' },
        orderId,
        { images: [fakeFile] },
      );

      expect(result.statusCode).toBe(201);
      expect(cloudinaryMock.uploadImage).toHaveBeenCalledWith(fakeFile);
    });

    it('getReviewByOrderId returns review if found', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue({
        id: 'rev-1',
        orderId,
        rating: 5,
        attitudeRating: 'good',
        qualityRating: 'good',
        speedRating: 'good',
        comment: 'Great',
        status: 'published',
        createdAt: new Date(),
        customer: { id: customerUserId, fullName: 'Khách', avatarUrl: null },
        worker: { id: workerUserId, fullName: 'Thợ', avatarUrl: null },
        media: [],
      });

      const result = await service.getReviewByOrderId(orderId);
      expect(result.statusCode).toBe(200);
      expect(result.data.orderId).toBe(orderId);
    });

    it('getReviewByOrderId throws NotFoundException if review does not exist', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue(null);

      await expect(service.getReviewByOrderId(orderId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('getReviewById returns review if found', async () => {
      dbMock.workerReview.findUnique.mockResolvedValue({
        id: 'rev-1',
        orderId,
        rating: 5,
        attitudeRating: 'good',
        qualityRating: 'good',
        speedRating: 'good',
        comment: 'Great',
        status: 'published',
        createdAt: new Date(),
        customer: { id: customerUserId, fullName: 'Khách', avatarUrl: null },
        worker: { id: workerUserId, fullName: 'Thợ', avatarUrl: null },
        media: [],
      });

      const result = await service.getReviewById(
        'b0000000-0000-4000-8000-000000000001',
      );
      expect(result.statusCode).toBe(200);
      expect(result.data.id).toBe('rev-1');
    });

    it('createReviewVideoSignature returns signature from cloudinaryService', async () => {
      cloudinaryMock.createVideoUploadSignature.mockResolvedValue({
        uploadUrl: 'https://api.cloudinary.com/...',
        signature: 'sig123',
      });

      const result = await service.createReviewVideoSignature(customerUserId, {
        fileName: 'review.mp4',
        mimeType: 'video/mp4',
      });

      expect(result.statusCode).toBe(200);
      expect(result.data.signature).toBe('sig123');
    });
  });

  describe('Worker Service Registration', () => {
    const workerUserId = 'user-w1';
    const workerProfileId = 'wp-1';
    const categoryId = '0986472e-1728-4731-82b2-ff77a7251326';
    const serviceId = 'a26e3c78-f202-4ec0-a2f9-2462371d05a4';

    const validDto: any = {
      categoryIds: [categoryId],
      services: [
        {
          serviceId,
          title: 'Vệ sinh máy lạnh',
          description: 'Hơn 5 năm kinh nghiệm',
          experienceYears: 5,
        },
      ],
      serviceArea: {
        address: 'Quận Cẩm Lệ, Đà Nẵng',
        latitude: 16.0544,
        longitude: 108.2022,
        radiusKm: 15,
      },
      evidenceFiles: [
        {
          url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
          fileType: 'image',
          name: 'Chứng chỉ nghề',
        },
      ],
    };

    it('submitWorkerServiceRegistration successfully creates a pending registration', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
        userId: workerUserId,
        status: 'draft',
      });

      catalogClientMock.getServices.mockResolvedValue([
        {
          id: serviceId,
          name: 'Vệ sinh máy lạnh',
          categoryId,
          categoryName: 'Điện lạnh',
          categoryIsActive: true,
          isActive: true,
        },
      ]);

      dbMock.workerServiceRegistration.findFirst.mockResolvedValue(null);
      dbMock.workerServiceRegistration.create.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'pending',
      });

      const res = await service.submitWorkerServiceRegistration(
        workerUserId,
        validDto,
      );

      expect(res.statusCode).toBe(201);
      expect(dbMock.workerServiceRegistration.create).toHaveBeenCalled();
    });

    it('submitWorkerServiceRegistration throws if catalog services do not match', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
        userId: workerUserId,
      });

      catalogClientMock.getServices.mockResolvedValue([]); // No catalog service found

      await expect(
        service.submitWorkerServiceRegistration(workerUserId, validDto),
      ).rejects.toThrow('Một hoặc nhiều dịch vụ đã chọn không tồn tại');
    });

    it('submitWorkerServiceRegistration throws ServiceUnavailableException if catalog service fails', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
        userId: workerUserId,
      });

      catalogClientMock.getServices.mockRejectedValue(
        new ServiceUnavailableException('Catalog unavailable'),
      );

      await expect(
        service.submitWorkerServiceRegistration(workerUserId, validDto),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('submitWorkerServiceRegistration throws ConflictException if worker already has a pending registration', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
        userId: workerUserId,
        status: 'draft',
      });

      catalogClientMock.getServices.mockResolvedValue([
        {
          id: serviceId,
          name: 'Vệ sinh máy lạnh',
          categoryId,
          categoryName: 'Điện lạnh',
          categoryIsActive: true,
          isActive: true,
        },
      ]);

      dbMock.workerServiceRegistration.findFirst.mockResolvedValue({
        id: 'reg-already-pending',
        workerProfileId,
        status: 'pending',
      });

      await expect(
        service.submitWorkerServiceRegistration(workerUserId, validDto),
      ).rejects.toThrow(ConflictException);
    });

    it('getMyServiceRegistrations returns list of registrations and filters out cancelled ones', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
        userId: workerUserId,
      });
      dbMock.workerServiceRegistration.findMany.mockResolvedValue([
        { id: 'reg-1', status: 'pending', rejectionReason: null },
        { id: 'reg-2', status: 'approved', rejectionReason: null },
        {
          id: 'reg-3',
          status: 'rejected',
          rejectionReason: 'Ảnh mờ không rõ thiết bị',
        },
        {
          id: 'reg-4',
          status: 'rejected',
          rejectionReason: '[Thợ chủ động hủy yêu cầu]',
        },
        {
          id: 'reg-5',
          status: 'rejected',
          rejectionReason: 'Admin từ chối do dịch vụ bị hủy từ phía quản trị',
        },
      ]);

      const res = await service.getMyServiceRegistrations(workerUserId);
      expect(res.statusCode).toBe(200);
      expect(res.data).toHaveLength(4);
      expect(res.data.map((r: any) => r.id)).toEqual([
        'reg-1',
        'reg-2',
        'reg-3',
        'reg-5',
      ]);
      expect(res.data.find((r: any) => r.id === 'reg-4')).toBeUndefined();
    });

    describe('cancelWorkerServiceRegistration', () => {
      it('successfully cancels a pending registration by setting status rejected and reason', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: 'reg-to-cancel',
            workerProfileId,
            status: 'pending',
            version: 1,
          })
          .mockResolvedValueOnce({
            id: 'reg-to-cancel',
            workerProfileId,
            status: 'rejected',
            version: 2,
            rejectionReason: '[Thợ chủ động hủy yêu cầu]',
          });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });

        const res = await service.cancelWorkerServiceRegistration(
          workerUserId,
          'reg-to-cancel',
        );

        expect(res.statusCode).toBe(200);
        expect(res.message).toBe('Hủy đơn đăng ký dịch vụ thành công');
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith({
          where: {
            id: 'reg-to-cancel',
            workerProfileId,
            status: 'pending',
            version: 1,
          },
          data: expect.objectContaining({
            status: 'rejected',
            rejectionReason: '[Thợ chủ động hủy yêu cầu]',
            version: { increment: 1 },
          }),
        });
      });

      it('throws ConflictException if concurrent cancel or review occurs (updateMany count 0)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-to-cancel',
          workerProfileId,
          status: 'pending',
        });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 0,
        });

        await expect(
          service.cancelWorkerServiceRegistration(
            workerUserId,
            'reg-to-cancel',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('throws BadRequestException if registration status is not pending', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-approved',
          workerProfileId,
          status: 'approved',
        });

        await expect(
          service.cancelWorkerServiceRegistration(workerUserId, 'reg-approved'),
        ).rejects.toThrow('Chỉ có thể hủy đơn đăng ký đang chờ phê duyệt');
      });

      it('throws NotFoundException if registration does not belong to the worker', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-other-worker',
          workerProfileId: 'other-profile-id',
          status: 'pending',
        });

        await expect(
          service.cancelWorkerServiceRegistration(
            workerUserId,
            'reg-other-worker',
          ),
        ).rejects.toThrow('Không tìm thấy đơn đăng ký dịch vụ của bạn');
      });
    });

    it('listAdminServiceRegistrations returns paginated list of registrations', async () => {
      dbMock.workerServiceRegistration.findMany.mockResolvedValue([
        {
          id: 'reg-1',
          workerProfileId,
          workerProfile: {
            user: {
              id: workerUserId,
              fullName: 'Nguyễn Thợ',
              avatarUrl: null,
              status: 'active',
            },
          },
          reviewer: null,
          categoryIds: [categoryId],
          services: [],
          serviceArea: {},
          evidenceFiles: [],
          status: 'pending',
          version: 1,
          rejectionReason: null,
          reviewedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      dbMock.workerServiceRegistration.count.mockResolvedValue(1);

      const res = await service.listAdminServiceRegistrations({
        page: 1,
        limit: 10,
        status: ['pending'],
      });

      expect(res.statusCode).toBe(200);
      expect(res.data).toHaveLength(1);
      expect(res.data[0].version).toBe(1);
      expect(res.pagination.total).toBe(1);
      expect(dbMock.workerServiceRegistration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'pending' },
        }),
      );
    });

    it('listAdminServiceRegistrations filters by multiple statuses with Prisma in', async () => {
      dbMock.workerServiceRegistration.findMany.mockResolvedValue([]);
      dbMock.workerServiceRegistration.count.mockResolvedValue(0);

      await service.listAdminServiceRegistrations({
        page: 1,
        limit: 10,
        status: ['pending', 'rejected'],
      });

      expect(dbMock.workerServiceRegistration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: { in: ['pending', 'rejected'] } },
        }),
      );
    });

    it('getAdminServiceRegistrationDetail returns detail of registration', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        workerProfile: {
          user: {
            id: workerUserId,
            fullName: 'Nguyễn Thợ',
            avatarUrl: null,
            status: 'active',
            createdAt: new Date(),
          },
        },
        reviewer: null,
        categoryIds: [categoryId],
        services: [],
        serviceArea: {},
        evidenceFiles: [],
        status: 'pending',
        version: 1,
        rejectionReason: null,
        reviewedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await service.getAdminServiceRegistrationDetail('reg-1');
      expect(res.statusCode).toBe(200);
      expect(res.data.id).toBe('reg-1');
      expect(res.data.version).toBe(1);
      expect(res.data.worker.fullName).toBe('Nguyễn Thợ');
    });

    it('reviewServiceRegistration approves and activates services and area', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'pending',
        version: 1,
        services: [
          {
            serviceId,
            serviceName: 'Vệ sinh máy lạnh',
            title: 'Vệ sinh máy lạnh',
          },
        ],
        serviceArea: {
          address: 'Quận Cẩm Lệ',
          areaLabel: 'Unverified client supplied label',
          latitude: 16.0544,
          longitude: 108.2022,
          radiusKm: 15,
        },
        workerProfile: {
          status: 'draft',
        },
      });

      dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
        count: 1,
      });
      dbMock.workerServiceOffering.upsert.mockResolvedValue({});
      dbMock.workerServiceArea.updateMany.mockResolvedValue({ count: 1 });
      dbMock.workerServiceArea.create.mockResolvedValue({});
      dbMock.workerProfile.update.mockResolvedValue({});

      const res = await service.reviewServiceRegistration('admin-1', 'reg-1', {
        decision: 'approved',
        expectedVersion: 1,
      });

      expect(res.statusCode).toBe(200);
      expect(res.data.status).toBe('approved');
      expect(dbMock.workerServiceOffering.upsert).toHaveBeenCalled();
      expect(dbMock.workerServiceArea.create).toHaveBeenCalled();
      expect(
        dbMock.workerServiceArea.create.mock.calls[0][0].data.areaLabel,
      ).toBe(null);
      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
    });

    it('does not upgrade workerProfile status to verified on service approval (preserves KYC independence)', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'pending',
        version: 1,
        services: [{ serviceId, serviceName: 'Vệ sinh máy lạnh' }],
        serviceArea: null,
        workerProfile: {
          id: workerProfileId,
          status: 'draft',
        },
      });

      dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
        count: 1,
      });
      dbMock.workerServiceOffering.upsert.mockResolvedValue({});

      await service.reviewServiceRegistration('admin-1', 'reg-1', {
        decision: 'approved',
        expectedVersion: 1,
      });

      expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
    });

    it('reviewServiceRegistration rejects with reason', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'pending',
        version: 1,
        workerProfile: { status: 'draft' },
      });

      dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
        count: 1,
      });

      const res = await service.reviewServiceRegistration('admin-1', 'reg-1', {
        decision: 'rejected',
        reason: 'Ảnh mờ',
        expectedVersion: 1,
      });

      expect(res.statusCode).toBe(200);
      expect(res.data.status).toBe('rejected');
      expect(res.data.reason).toBe('Ảnh mờ');
    });

    it('throws ConflictException if reviewing a registration that is not pending', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'approved',
        version: 1,
        workerProfile: { status: 'verified' },
      });

      await expect(
        service.reviewServiceRegistration('admin-1', 'reg-1', {
          decision: 'approved',
          expectedVersion: 1,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('throws ConflictException if concurrent review or cancellation occurs during approve (updateMany count 0)', async () => {
      dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        workerProfileId,
        status: 'pending',
        version: 1,
        services: [],
        serviceArea: null,
        workerProfile: { status: 'draft' },
      });

      dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.reviewServiceRegistration('admin-1', 'reg-1', {
          decision: 'approved',
          expectedVersion: 1,
        }),
      ).rejects.toThrow(ConflictException);
    });

    describe('geocodeAddress', () => {
      it('throws BadRequestException if address is empty', async () => {
        await expect(service.geocodeAddress('')).rejects.toThrow(
          BadRequestException,
        );
      });

      it('returns coordinates when geocoding succeeds', async () => {
        const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce({
          ok: true,
          json: async () => [
            {
              lat: '16.0544',
              lon: '108.2022',
              display_name: 'Quận Cẩm Lệ, Đà Nẵng, Việt Nam',
            },
          ],
        } as any);

        const res = await service.geocodeAddress('Quận Cẩm Lệ, Đà Nẵng');
        expect(res.statusCode).toBe(200);
        expect(res.data.latitude).toBe(16.0544);
        expect(res.data.longitude).toBe(108.2022);
        expect(res.data.displayName).toBe('Quận Cẩm Lệ, Đà Nẵng, Việt Nam');
        fetchSpy.mockRestore();
      });

      it('throws NotFoundException when geocoding fails or returns empty array', async () => {
        const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce({
          ok: true,
          json: async () => [],
        } as any);

        await expect(
          service.geocodeAddress('Địa chỉ không tồn tại 123456789xyz'),
        ).rejects.toThrow(NotFoundException);
        fetchSpy.mockRestore();
      });
    });

    describe('updateWorkerServiceRegistration', () => {
      it('updates a pending registration directly', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-pending',
          workerProfileId,
          status: 'pending',
        });

        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: 'reg-pending',
            workerProfileId,
            status: 'pending',
            version: 1,
            updatedAt: new Date(),
          })
          .mockResolvedValueOnce({
            id: 'reg-pending',
            workerProfileId,
            status: 'pending',
            version: 2,
          });

        catalogClientMock.getServices.mockResolvedValue([
          {
            id: serviceId,
            name: 'Vệ sinh máy lạnh',
            categoryId,
            categoryName: 'Điện lạnh',
            categoryIsActive: true,
            isActive: true,
          },
        ]);

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });

        const res = await service.updateWorkerServiceRegistration(
          workerUserId,
          'reg-pending',
          validDto,
        );

        expect(res.statusCode).toBe(200);
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith({
          where: {
            id: 'reg-pending',
            workerProfileId,
            status: 'pending',
            version: 1,
          },
          data: expect.objectContaining({
            version: { increment: 1 },
          }),
        });
      });

      it('throws ConflictException if concurrent update or admin review occurs during worker PUT (updateMany count 0) (P1-02)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-pending',
          workerProfileId,
          status: 'pending',
          updatedAt: new Date(),
        });

        catalogClientMock.getServices.mockResolvedValue([
          {
            id: serviceId,
            name: 'Vệ sinh máy lạnh',
            categoryId,
            categoryName: 'Điện lạnh',
            categoryIsActive: true,
            isActive: true,
          },
        ]);

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 0,
        });

        await expect(
          service.updateWorkerServiceRegistration(
            workerUserId,
            'reg-pending',
            validDto,
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('throws ConflictException if idempotencyKey belongs to a different registration (P1-03)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        // Đơn đăng ký mục tiêu là reg-B
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: 'reg-B',
            workerProfileId,
            status: 'pending',
          })
          // Khi tìm key của đơn A, trả về đơn reg-A
          .mockResolvedValueOnce({
            id: 'reg-A',
            workerProfileId,
            status: 'pending',
            idempotencyKey: 'key-from-reg-A',
            categoryIds: [categoryId],
            services: [
              {
                serviceId,
                title: 'Vệ sinh máy lạnh',
                description: 'Hơn 5 năm kinh nghiệm',
                experienceYears: 5,
              },
            ],
            serviceArea: {
              address: 'Quận Cẩm Lệ, Đà Nẵng',
              latitude: 16.0544,
              longitude: 108.2022,
              radiusKm: 15,
            },
            evidenceFiles: [
              {
                url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
                fileType: 'image',
              },
            ],
          });

        await expect(
          service.updateWorkerServiceRegistration(
            workerUserId,
            'reg-B',
            validDto,
            'key-from-reg-A',
          ),
        ).rejects.toThrow(
          'Idempotency-Key đã được liên kết với một đơn đăng ký khác',
        );
      });

      it('throws NotFoundException if registrationId does not exist even when idempotencyKey matches another record (P1-03)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        // Không tìm thấy đơn đăng ký reg-nonexistent
        dbMock.workerServiceRegistration.findUnique.mockResolvedValueOnce(null);

        await expect(
          service.updateWorkerServiceRegistration(
            workerUserId,
            'reg-nonexistent',
            validDto,
            'some-key',
          ),
        ).rejects.toThrow(NotFoundException);
      });

      it('creates a new registration if existing registration was rejected (Huong A)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-rejected',
          workerProfileId,
          status: 'rejected',
          rejectionReason: 'Ảnh mờ',
        });

        catalogClientMock.getServices.mockResolvedValue([
          {
            id: serviceId,
            name: 'Vệ sinh máy lạnh',
            categoryId,
            categoryName: 'Điện lạnh',
            categoryIsActive: true,
            isActive: true,
          },
        ]);

        dbMock.workerServiceRegistration.create.mockResolvedValue({
          id: 'reg-new',
          workerProfileId,
          status: 'pending',
        });

        const res = await service.updateWorkerServiceRegistration(
          workerUserId,
          'reg-rejected',
          validDto,
        );

        expect(res.statusCode).toBe(201);
        expect(dbMock.workerServiceRegistration.create).toHaveBeenCalled();
        expect(res.message).toContain('Nộp lại đơn đăng ký thành công');
      });

      it('throws BadRequestException if registration was already approved', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-approved',
          workerProfileId,
          status: 'approved',
        });

        await expect(
          service.updateWorkerServiceRegistration(
            workerUserId,
            'reg-approved',
            validDto,
          ),
        ).rejects.toThrow('không thể chỉnh sửa');
      });

      it('returns existing registration when idempotencyKey matches (Idempotent update)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        const matchingRecord = {
          id: 'reg-pending',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-update-key-123',
          categoryIds: [categoryId],
          services: [
            {
              serviceId,
              title: 'Vệ sinh máy lạnh',
              description: 'Hơn 5 năm kinh nghiệm',
              experienceYears: 5,
            },
          ],
          serviceArea: {
            address: 'Quận Cẩm Lệ, Đà Nẵng',
            latitude: 16.0544,
            longitude: 108.2022,
            radiusKm: 15,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'image',
            },
          ],
        };

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue(
          matchingRecord,
        );

        const res = await service.updateWorkerServiceRegistration(
          workerUserId,
          'reg-pending',
          validDto,
          'idem-update-key-123',
        );

        expect(res.statusCode).toBe(200);
        expect(res.message).toContain('Idempotent');
        expect(res.data.id).toBe('reg-pending');
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).not.toHaveBeenCalled();
      });
    });

    describe('idempotency in submitWorkerServiceRegistration', () => {
      it('returns existing record when idempotencyKey and payload match for same worker', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-existing-submit',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-submit-key-123',
          categoryIds: [categoryId],
          services: [
            {
              serviceId,
              title: 'Vệ sinh máy lạnh',
              description: 'Hơn 5 năm kinh nghiệm',
              experienceYears: 5,
            },
          ],
          serviceArea: {
            address: 'Quận Cẩm Lệ, Đà Nẵng',
            latitude: 16.0544,
            longitude: 108.2022,
            radiusKm: 15,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'image',
            },
          ],
        });

        const res = await service.submitWorkerServiceRegistration(
          workerUserId,
          validDto,
          'idem-submit-key-123',
        );

        expect(res.statusCode).toBe(200);
        expect(res.message).toContain('Idempotent');
        expect(res.data.id).toBe('reg-existing-submit');
        expect(dbMock.workerServiceRegistration.create).not.toHaveBeenCalled();
      });

      it('throws ConflictException if idempotencyKey belongs to a different worker', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-other-worker',
          workerProfileId: 'wp-other-worker',
          status: 'pending',
          idempotencyKey: 'idem-submit-key-123',
          categoryIds: [categoryId],
          services: [{ serviceId }],
          serviceArea: { address: 'Quận Cẩm Lệ, Đà Nẵng' },
          evidenceFiles: [
            { url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg' },
          ],
        });

        await expect(
          service.submitWorkerServiceRegistration(
            workerUserId,
            validDto,
            'idem-submit-key-123',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('throws ConflictException if same idempotencyKey is used with different payload', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-same-worker',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-submit-key-123',
          categoryIds: ['other-cat-id'],
          services: [{ serviceId: 'other-service-id' }],
          serviceArea: { address: 'Hà Nội' },
          evidenceFiles: [],
        });

        await expect(
          service.submitWorkerServiceRegistration(
            workerUserId,
            validDto,
            'idem-submit-key-123',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('throws ConflictException if radiusKm differs with same idempotencyKey (P1-01)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        // Existing registration has radiusKm: 10
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-radius-10',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-radius-key',
          categoryIds: [categoryId],
          services: [
            {
              serviceId,
              title: 'Vệ sinh máy lạnh',
              description: 'Hơn 5 năm kinh nghiệm',
              experienceYears: 5,
            },
          ],
          serviceArea: {
            address: 'Quận Cẩm Lệ, Đà Nẵng',
            latitude: 16.0544,
            longitude: 108.2022,
            radiusKm: 10,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'image',
            },
          ],
        });

        // Retry with radiusKm: 30
        const retryDto = {
          ...validDto,
          serviceArea: {
            ...validDto.serviceArea,
            radiusKm: 30,
          },
        };

        await expect(
          service.submitWorkerServiceRegistration(
            workerUserId,
            retryDto,
            'idem-radius-key',
          ),
        ).rejects.toThrow('Payload conflict');
      });

      it('throws ConflictException if title, description or experienceYears differs with same idempotencyKey (P1-01)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-exp-5',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-exp-key',
          categoryIds: [categoryId],
          services: [
            {
              serviceId,
              title: 'Vệ sinh máy lạnh',
              description: 'Hơn 5 năm kinh nghiệm',
              experienceYears: 5,
            },
          ],
          serviceArea: {
            address: 'Quận Cẩm Lệ, Đà Nẵng',
            latitude: 16.0544,
            longitude: 108.2022,
            radiusKm: 15,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'image',
            },
          ],
        });

        // Retry with experienceYears: 8
        const retryDto = {
          ...validDto,
          services: [
            {
              ...validDto.services[0],
              experienceYears: 8,
            },
          ],
        };

        await expect(
          service.submitWorkerServiceRegistration(
            workerUserId,
            retryDto,
            'idem-exp-key',
          ),
        ).rejects.toThrow('Payload conflict');
      });

      it('throws ConflictException if evidence fileType differs with same idempotencyKey (P1-01)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: 'reg-filetype-img',
          workerProfileId,
          status: 'pending',
          idempotencyKey: 'idem-filetype-key',
          categoryIds: [categoryId],
          services: [
            {
              serviceId,
              title: 'Vệ sinh máy lạnh',
              description: 'Hơn 5 năm kinh nghiệm',
              experienceYears: 5,
            },
          ],
          serviceArea: {
            address: 'Quận Cẩm Lệ, Đà Nẵng',
            latitude: 16.0544,
            longitude: 108.2022,
            radiusKm: 15,
          },
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'image',
            },
          ],
        });

        // Retry with fileType: 'video'
        const retryDto = {
          ...validDto,
          evidenceFiles: [
            {
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              fileType: 'video',
            },
          ],
        };

        await expect(
          service.submitWorkerServiceRegistration(
            workerUserId,
            retryDto,
            'idem-filetype-key',
          ),
        ).rejects.toThrow('Payload conflict');
      });

      it('handles P2002 race condition on concurrent duplicate submit', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
          status: 'draft',
        });

        catalogClientMock.getServices.mockResolvedValue([
          {
            id: serviceId,
            name: 'Vệ sinh máy lạnh',
            categoryId,
            categoryName: 'Điện lạnh',
            categoryIsActive: true,
            isActive: true,
          },
        ]);

        // findUnique at start returns null (simulate concurrent race condition)
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce(null) // initial check
          .mockResolvedValueOnce({
            id: 'reg-race-winner',
            workerProfileId,
            status: 'pending',
            idempotencyKey: 'idem-race-key',
            categoryIds: [categoryId],
            services: [
              {
                serviceId,
                title: 'Vệ sinh máy lạnh',
                description: 'Hơn 5 năm kinh nghiệm',
                experienceYears: 5,
              },
            ],
            serviceArea: {
              address: 'Quận Cẩm Lệ, Đà Nẵng',
              latitude: 16.0544,
              longitude: 108.2022,
              radiusKm: 15,
            },
            evidenceFiles: [
              {
                url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
                fileType: 'image',
              },
            ],
          }); // check after P2002

        dbMock.workerServiceRegistration.findFirst.mockResolvedValue(null);

        const p2002Error: any = new Error('Unique constraint failed');
        p2002Error.code = 'P2002';
        dbMock.workerServiceRegistration.create.mockRejectedValue(p2002Error);

        const res = await service.submitWorkerServiceRegistration(
          workerUserId,
          validDto,
          'idem-race-key',
        );

        expect(res.statusCode).toBe(200);
        expect(res.message).toContain('Idempotent');
        expect(res.data.id).toBe('reg-race-winner');
      });
    });

    describe('reviewServiceRegistration & concurrency', () => {
      const adminUserId = 'admin-user-1';
      const regId = 'reg-review-1';

      it('Admin approves pending registration successfully with matching version', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            services: [
              {
                serviceId,
                title: 'Vệ sinh máy lạnh',
                description: 'Kinh nghiệm 5 năm',
                experienceYears: 5,
              },
            ],
            serviceArea: {
              address: 'Đà Nẵng',
              latitude: 16.0544,
              longitude: 108.2022,
              radiusKm: 15,
            },
          });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });
        dbMock.workerServiceOffering.upsert.mockResolvedValue({});
        dbMock.workerServiceArea.updateMany.mockResolvedValue({ count: 1 });
        dbMock.workerServiceArea.create.mockResolvedValue({});

        const res = await service.reviewServiceRegistration(
          adminUserId,
          regId,
          {
            decision: 'approved',
            expectedVersion: 1,
          },
        );

        expect(res.statusCode).toBe(200);
        expect(res.data.status).toBe('approved');
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith({
          where: {
            id: regId,
            status: 'pending',
            version: 1,
          },
          data: expect.objectContaining({
            status: 'approved',
            reviewedByUserId: adminUserId,
            version: { increment: 1 },
          }),
        });
        expect(dbMock.outboxEvent.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            eventType: 'worker.service_registration.approved',
            eventVersion: 1,
            status: 'pending',
            payload: expect.objectContaining({
              source: 'user-trust-service',
              eventType: 'worker.service_registration.approved',
              data: expect.objectContaining({
                registrationId: regId,
                decision: 'approved',
                reviewedBy: adminUserId,
              }),
            }),
          }),
        });
      });

      it('Admin rejects pending registration successfully with matching version', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'pending',
          version: 2,
          workerProfile: { id: workerProfileId },
        });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });

        const res = await service.reviewServiceRegistration(
          adminUserId,
          regId,
          {
            decision: 'rejected',
            reason: 'Hồ sơ chưa đạt tiêu chuẩn kinh nghiệm',
            expectedVersion: 2,
          },
        );

        expect(res.statusCode).toBe(200);
        expect(res.data.status).toBe('rejected');
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith({
          where: {
            id: regId,
            status: 'pending',
            version: 2,
          },
          data: expect.objectContaining({
            status: 'rejected',
            rejectionReason: 'Hồ sơ chưa đạt tiêu chuẩn kinh nghiệm',
            reviewedByUserId: adminUserId,
            version: { increment: 1 },
          }),
        });
        expect(dbMock.outboxEvent.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            eventType: 'worker.service_registration.rejected',
            eventVersion: 1,
            status: 'pending',
            payload: expect.objectContaining({
              source: 'user-trust-service',
              eventType: 'worker.service_registration.rejected',
              data: expect.objectContaining({
                registrationId: regId,
                decision: 'rejected',
                reason: 'Hồ sơ chưa đạt tiêu chuẩn kinh nghiệm',
                reviewedBy: adminUserId,
              }),
            }),
          }),
        });
      });

      it('rolls back and does not commit review when outbox creation fails', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            services: [{ serviceId }],
          });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });
        dbMock.workerServiceOffering.upsert.mockResolvedValue({});
        dbMock.outboxEvent.create.mockRejectedValueOnce(
          new Error('Outbox database write error'),
        );

        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
            expectedVersion: 1,
          }),
        ).rejects.toThrow('Outbox database write error');
      });

      it('throws ConflictException if registration is already not pending', async () => {
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'approved',
          version: 2,
          workerProfile: { id: workerProfileId },
        });

        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
            expectedVersion: 1,
          }),
        ).rejects.toThrow(ConflictException);
      });

      it('throws BadRequestException when expectedVersion is missing or invalid', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'pending',
          version: 1,
          workerProfile: { id: workerProfileId },
        });

        // Missing expectedVersion
        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
          } as any),
        ).rejects.toThrow(BadRequestException);

        // Null expectedVersion
        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'rejected',
            reason: 'Lý do',
            expectedVersion: null,
          } as any),
        ).rejects.toThrow(BadRequestException);

        // Non-number expectedVersion
        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
            expectedVersion: '1',
          } as any),
        ).rejects.toThrow(BadRequestException);
      });

      it('throws ConflictException if worker updated registration while Admin was reviewing (version mismatch on approval)', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'pending',
          version: 1,
          workerProfile: { id: workerProfileId },
        });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 0,
        });

        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
            expectedVersion: 1,
          }),
        ).rejects.toThrow(
          'Đơn đăng ký đã được xử lý hoặc có cập nhật mới từ thợ. Vui lòng tải lại trang.',
        );
      });

      it('throws ConflictException if worker updated registration while Admin was reviewing (version mismatch on rejection)', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'pending',
          version: 1,
          workerProfile: { id: workerProfileId },
        });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 0,
        });

        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'rejected',
            reason: 'Ảnh chưa hợp lệ',
            expectedVersion: 1,
          }),
        ).rejects.toThrow(
          'Đơn đăng ký đã được xử lý hoặc có cập nhật mới từ thợ. Vui lòng tải lại trang.',
        );
      });

      it('throws ConflictException when Admin expectedVersion does not match current registration version (stale screen approval and rejection)', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        // Current registration in DB has progressed to version 2 (worker edited it)
        dbMock.workerServiceRegistration.findUnique.mockResolvedValue({
          id: regId,
          workerProfileId,
          status: 'pending',
          version: 2,
          workerProfile: { id: workerProfileId },
        });

        // Admin was viewing the page with version 1
        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'approved',
            expectedVersion: 1,
          }),
        ).rejects.toThrow(
          'Đơn đăng ký đã có cập nhật mới từ thợ sau khi bạn mở trang. Vui lòng tải lại trang để xem nội dung mới nhất.',
        );

        // Also for rejection
        await expect(
          service.reviewServiceRegistration(adminUserId, regId, {
            decision: 'rejected',
            reason: 'Ảnh mờ',
            expectedVersion: 1,
          }),
        ).rejects.toThrow(
          'Đơn đăng ký đã có cập nhật mới từ thợ sau khi bạn mở trang. Vui lòng tải lại trang để xem nội dung mới nhất.',
        );
      });

      it('passes expectedVersion to atomic CAS updateMany condition when expectedVersion matches (for both approve and reject)', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            services: [],
            serviceArea: {},
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          });

        dbMock.workerServiceRegistration.updateMany.mockResolvedValue({
          count: 1,
        });

        // Approve with matching expectedVersion 1 -> 200 OK
        const resApprove = await service.reviewServiceRegistration(
          adminUserId,
          regId,
          {
            decision: 'approved',
            expectedVersion: 1,
          },
        );

        expect(resApprove.statusCode).toBe(200);
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: regId,
              status: 'pending',
              version: 1,
            },
          }),
        );

        // Reject with matching expectedVersion 1 -> 200 OK
        const resReject = await service.reviewServiceRegistration(
          adminUserId,
          regId,
          {
            decision: 'rejected',
            reason: 'Lý do hợp lệ',
            expectedVersion: 1,
          },
        );

        expect(resReject.statusCode).toBe(200);
        expect(
          dbMock.workerServiceRegistration.updateMany,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: regId,
              status: 'pending',
              version: 1,
            },
          }),
        );
      });

      it('simulates 2 concurrent Admin reviews: only 1 succeeds, other throws ConflictException', async () => {
        dbMock.user.findUnique.mockResolvedValue({ id: adminUserId });
        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            services: [],
            serviceArea: {},
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
            workerProfile: { id: workerProfileId },
          });

        dbMock.workerServiceRegistration.updateMany
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 0 });

        const admin1Promise = service.reviewServiceRegistration(
          adminUserId,
          regId,
          {
            decision: 'approved',
            expectedVersion: 1,
          },
        );
        const admin2Promise = service.reviewServiceRegistration(
          'admin-user-2',
          regId,
          {
            decision: 'rejected',
            reason: 'Trùng lặp',
            expectedVersion: 1,
          },
        );

        const res1 = await admin1Promise;
        expect(res1.statusCode).toBe(200);
        expect(res1.data.status).toBe('approved');

        await expect(admin2Promise).rejects.toThrow(ConflictException);
      });

      it('simulates 2 concurrent worker updates: only 1 succeeds, other throws ConflictException', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerProfileId,
          userId: workerUserId,
        });

        dbMock.workerServiceRegistration.findUnique
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 2,
          })
          .mockResolvedValueOnce({
            id: regId,
            workerProfileId,
            status: 'pending',
            version: 1,
          });

        catalogClientMock.getServices.mockResolvedValue([
          {
            id: serviceId,
            name: 'Vệ sinh máy lạnh',
            categoryId,
            categoryName: 'Điện lạnh',
            categoryIsActive: true,
            isActive: true,
          },
        ]);

        dbMock.workerServiceRegistration.updateMany
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 0 });

        const worker1Promise = service.updateWorkerServiceRegistration(
          workerUserId,
          regId,
          validDto,
        );
        const worker2Promise = service.updateWorkerServiceRegistration(
          workerUserId,
          regId,
          validDto,
        );

        const res1 = await worker1Promise;
        expect(res1.statusCode).toBe(200);

        await expect(worker2Promise).rejects.toThrow(ConflictException);
      });
    });
  });

  describe('updateServiceOffering', () => {
    const userId = '00000000-0000-0000-0000-000000000001';
    const workerProfileId = '00000000-0000-0000-0000-000000000002';
    const offeringId = '00000000-0000-0000-0000-000000000003';

    it('should throw BadRequestException if offeringId is not a valid UUID', async () => {
      await expect(
        service.updateServiceOffering(userId, 'invalid-uuid', true),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if workerProfile not found', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue(null);

      await expect(
        service.updateServiceOffering(userId, offeringId, true),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException if offering not found or belongs to another worker', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
      });
      dbMock.workerServiceOffering.findUnique.mockResolvedValue({
        id: offeringId,
        workerProfileId: 'other-worker-id',
      });

      await expect(
        service.updateServiceOffering(userId, offeringId, true),
      ).rejects.toThrow(NotFoundException);
    });

    it('should update offering isActive to specified value', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
      });
      dbMock.workerServiceOffering.findUnique.mockResolvedValue({
        id: offeringId,
        workerProfileId,
        isActive: true,
      });
      dbMock.workerServiceOffering.update.mockResolvedValue({
        id: offeringId,
        serviceId: 's1',
        title: 'Sửa điện',
        isActive: false,
        updatedAt: new Date(),
      });

      const res: any = await service.updateServiceOffering(
        userId,
        offeringId,
        false,
      );

      expect(res.statusCode).toBe(200);
      expect(res.data.isActive).toBe(false);
      expect(dbMock.workerServiceOffering.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: offeringId },
          data: expect.objectContaining({ isActive: false }),
        }),
      );
    });

    it('should toggle offering isActive if no boolean provided', async () => {
      dbMock.workerProfile.findUnique.mockResolvedValue({
        id: workerProfileId,
      });
      dbMock.workerServiceOffering.findUnique.mockResolvedValue({
        id: offeringId,
        workerProfileId,
        isActive: false,
      });
      dbMock.workerServiceOffering.update.mockResolvedValue({
        id: offeringId,
        serviceId: 's1',
        title: 'Sửa điện',
        isActive: true,
        updatedAt: new Date(),
      });

      const res: any = await service.updateServiceOffering(userId, offeringId);

      expect(res.statusCode).toBe(200);
      expect(res.data.isActive).toBe(true);
      expect(dbMock.workerServiceOffering.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: offeringId },
          data: expect.objectContaining({ isActive: true }),
        }),
      );
    });
  });

  describe('handleKycCompleted & handleKycFailed & reviewKycCase', () => {
    const userId = 'u-worker-1';
    const workerId = 'wp-1';
    const caseId = 'case-1';
    const oldCaseId = 'case-old-rejected';

    describe('handleKycCompleted', () => {
      it('[P1] blocks late kyc.completed from overriding already rejected KYC case', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'rejected',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'rejected',
        });

        const event = {
          eventId: 'evt-completed-late',
          data: {
            userId,
            kycCaseId: caseId,
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        // Case rejected must NOT be overwritten to approved
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        // WorkerProfile must NOT be modified
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('[P1] skips late kyc.completed if case is already approved', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'verified',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'approved',
        });

        const event = {
          eventId: 'evt-completed-dup',
          data: {
            userId,
            kycCaseId: caseId,
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('[P2] does NOT fallback to active case when kycCaseId is specified but not found', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue(null);

        const event = {
          eventId: 'evt-completed-missing-id',
          data: {
            userId,
            kycCaseId: 'non-existent-case-uuid',
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        // Must NOT fallback to findFirst active case
        expect(dbMock.kycCase.findFirst).not.toHaveBeenCalled();
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('ignores kyc.completed if kycCase belongs to another worker', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: 'other-worker',
          status: 'reviewing',
        });

        const event = {
          eventId: 'evt-completed-wrong-worker',
          data: {
            userId,
            kycCaseId: caseId,
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('successfully processes kyc.completed for reviewing case and marks worker verified', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'reviewing',
          version: 1,
        });
        dbMock.kycCase.updateMany.mockResolvedValue({ count: 1 });

        const event = {
          eventId: 'evt-completed-valid',
          data: {
            userId,
            kycCaseId: caseId,
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: caseId,
              status: { in: ['draft', 'submitted', 'reviewing'] },
              version: 1,
            },
            data: expect.objectContaining({
              status: 'approved',
              version: { increment: 1 },
            }),
          }),
        );
        expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: workerId },
            data: expect.objectContaining({ status: 'verified' }),
          }),
        );
      });

      it('[P1] aborts worker profile transition if kycCase was concurrently finalized or reviewed by Admin during handleKycCompleted (count 0)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'reviewing',
          version: 1,
        });
        // Admin reviewed the case in parallel, so conditional update with version: 1 returns count 0
        dbMock.kycCase.updateMany.mockResolvedValue({ count: 0 });

        const event = {
          eventId: 'evt-completed-race',
          data: {
            userId,
            kycCaseId: caseId,
          },
        };

        const result = await service.handleKycCompleted(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.updateMany).toHaveBeenCalled();
        // Crucial: WorkerProfile MUST NOT be overwritten to 'verified' because case update count was 0!
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });
    });

    describe('handleKycFailed', () => {
      it('[P1] blocks old rejected case event from mutating already verified worker (old vs new case)', async () => {
        // Worker was approved on a newer KYC case and is verified
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'verified',
        });
        // Event arrives with new eventId for an older case that was rejected
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: oldCaseId,
          workerProfileId: workerId,
          status: 'rejected',
        });

        const event = {
          eventId: 'evt-failed-retry-new-event-id',
          data: {
            userId,
            kycCaseId: oldCaseId,
            reason: 'Ảnh CMND cũ bị mờ',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        // Old case is not modified
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        // Crucial [P1]: workerProfile MUST NOT be updated to 'rejected'
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('[P1] blocks kyc.failed from mutating case and worker when case is already approved', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'verified',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'approved',
        });

        const event = {
          eventId: 'evt-failed-late',
          data: {
            userId,
            kycCaseId: caseId,
            reason: 'Phân tích AI thất bại',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('[P2] does NOT fallback to active case when kycCaseId is specified but not found', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue(null);

        const event = {
          eventId: 'evt-failed-missing-id',
          data: {
            userId,
            kycCaseId: 'non-existent-case-id',
            reason: 'Lỗi',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        // Must NOT fallback to findFirst active case
        expect(dbMock.kycCase.findFirst).not.toHaveBeenCalled();
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('ignores kyc.failed if kycCase belongs to another worker', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: 'other-worker',
          status: 'reviewing',
        });

        const event = {
          eventId: 'evt-failed-wrong-worker',
          data: {
            userId,
            kycCaseId: caseId,
            reason: 'Ảnh mờ',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('should NOT create duplicate kycCase when target case is already rejected (after admin review)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'rejected',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'rejected',
        });

        const event = {
          eventId: 'evt-1',
          data: {
            userId,
            kycCaseId: caseId,
            reason: 'Ảnh mờ',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.create).not.toHaveBeenCalled();
        expect(dbMock.kycCase.update).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('should NOT create a new kycCase when no active case is found for legacy event', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'rejected',
        });
        dbMock.kycCase.findFirst.mockResolvedValue(null);

        const event = {
          eventId: 'evt-2',
          data: {
            userId,
            reason: 'Lý do từ chối',
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.create).not.toHaveBeenCalled();
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });

      it('should update active kycCase and workerProfile when transitioning from reviewing', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'under_review',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'reviewing',
          aiSimilarityScore: 0.85,
          version: 1,
        });
        dbMock.kycCase.updateMany.mockResolvedValue({ count: 1 });

        const event = {
          eventId: 'evt-3',
          data: {
            userId,
            kycCaseId: caseId,
            reason: 'Ảnh CMND bị mờ',
            similarity: 0.7,
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: caseId,
              status: { in: ['draft', 'submitted', 'reviewing'] },
              version: 1,
            },
            data: expect.objectContaining({
              status: 'rejected',
              reviewNote: 'Ảnh CMND bị mờ',
              aiSimilarityScore: 0.7,
              version: { increment: 1 },
            }),
          }),
        );
        expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: workerId },
            data: expect.objectContaining({ status: 'rejected' }),
          }),
        );
        expect(dbMock.kycCase.create).not.toHaveBeenCalled();
      });

      it('[P1] aborts worker profile transition if kycCase was concurrently finalized or reviewed by Admin during handleKycFailed (count 0)', async () => {
        dbMock.workerProfile.findUnique.mockResolvedValue({
          id: workerId,
          userId,
          status: 'verified',
        });
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          workerProfileId: workerId,
          status: 'reviewing',
          aiSimilarityScore: 0.85,
          version: 1,
        });
        // Admin approved the case in parallel, so conditional update with version: 1 returns count 0
        dbMock.kycCase.updateMany.mockResolvedValue({ count: 0 });

        const event = {
          eventId: 'evt-failed-race-admin',
          data: {
            userId,
            kycCaseId: caseId,
            reason: 'Trùng lặp khuôn mặt',
            similarity: 0.4,
          },
        };

        const result = await service.handleKycFailed(event as any);
        expect(result).toEqual({ processed: true });
        expect(dbMock.kycCase.updateMany).toHaveBeenCalled();
        // Crucial: WorkerProfile MUST NOT be overwritten to 'rejected' because case update count was 0!
        expect(dbMock.workerProfile.update).not.toHaveBeenCalled();
      });
    });

    describe('reviewKycCase', () => {
      it('throws BadRequestException if KYC case is not in reviewing status', async () => {
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          status: 'submitted',
          version: 1,
          workerProfile: { id: workerId, userId },
        });

        await expect(
          service.reviewKycCase('admin-1', caseId, 'approved', 'Hồ sơ tốt'),
        ).rejects.toThrow(BadRequestException);
      });

      it('throws BadRequestException if KYC case is already approved or rejected', async () => {
        dbMock.kycCase.findUnique.mockResolvedValue({
          id: caseId,
          status: 'approved',
          version: 2,
          workerProfile: { id: workerId, userId },
        });

        await expect(
          service.reviewKycCase('admin-1', caseId, 'rejected', 'Không hợp lệ'),
        ).rejects.toThrow(BadRequestException);
      });

      it('[P1] throws ConflictException if concurrent review by another admin occurred (updateMany count 0)', async () => {
        dbMock.kycCase.findUnique.mockResolvedValueOnce({
          id: caseId,
          status: 'reviewing',
          version: 1,
          workerProfileId: workerId,
          workerProfile: { id: workerId, userId },
        });
        // Concurrent update won race, updateMany matches 0 rows
        dbMock.kycCase.updateMany.mockResolvedValue({ count: 0 });

        await expect(
          service.reviewKycCase(
            'admin-2',
            caseId,
            'rejected',
            'Từ chối đồng thời',
          ),
        ).rejects.toThrow(ConflictException);

        expect(dbMock.kycCase.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: caseId,
              status: 'reviewing',
              version: 1,
            },
          }),
        );
      });

      it('successfully reviews KYC case atomically when status is reviewing and count is 1', async () => {
        dbMock.kycCase.findUnique
          .mockResolvedValueOnce({
            id: caseId,
            status: 'reviewing',
            version: 1,
            workerProfileId: workerId,
            workerProfile: { id: workerId, userId },
          })
          .mockResolvedValueOnce({
            id: caseId,
            status: 'approved',
            version: 2,
            workerProfile: { id: workerId, userId },
          });

        dbMock.kycCase.updateMany.mockResolvedValue({ count: 1 });
        dbMock.workerProfile.update.mockResolvedValue({
          id: workerId,
          status: 'verified',
        });

        const res = await service.reviewKycCase(
          'admin-1',
          caseId,
          'approved',
          'Duyệt thành công',
        );
        expect(res.statusCode).toBe(200);
        expect(dbMock.kycCase.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: caseId,
              status: 'reviewing',
              version: 1,
            },
            data: expect.objectContaining({
              status: 'approved',
              reviewedByUserId: 'admin-1',
              version: { increment: 1 },
            }),
          }),
        );
        expect(dbMock.workerProfile.update).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: workerId },
            data: expect.objectContaining({ status: 'verified' }),
          }),
        );
      });
    });
  });
});

describe('minimal chat participant names', () => {
  it('selects only public names for unique IDs', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([{ id: 'u', fullName: 'Khách An', avatarUrl: null }]);
    const service = new UserTrustServiceService({ user: { findMany } } as any);
    expect(await service.getDisplayNames(['u', 'u'])).toEqual([
      { id: 'u', fullName: 'Khách An', avatarUrl: null },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: ['u'] } },
      select: { id: true, fullName: true, avatarUrl: true },
    });
  });
});
