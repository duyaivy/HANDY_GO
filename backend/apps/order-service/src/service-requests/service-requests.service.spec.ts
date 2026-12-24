import { describe, expect, it, vi, beforeEach } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '@app/common';
import { RequestStatus } from '@prisma/order-client';
import { ServiceRequestsService } from './service-requests.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { OrderOutboxRepository } from '../common/outbox/order-outbox.repository.js';
import type { PricingEstimatorService } from './services/pricing-estimator.service.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';
import { ORDER_ERROR_CODES } from '../common/constants/order-errors.js';

describe('ServiceRequestsService', () => {
  let service: ServiceRequestsService;
  let prismaMock: any;
  let outboxRepoMock: any;
  let pricingEstimatorMock: any;
  let catalogPricingMock: any;

  const mockUserId = '11111111-1111-1111-1111-111111111111';
  const mockRequestId = '22222222-2222-2222-2222-222222222222';

  beforeEach(() => {
    let lastUpdatedData: any = null;

    prismaMock = {
      $transaction: vi.fn(async (cb) => cb(prismaMock)),
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([]),
      serviceRequest: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(async (args) => {
          const current = await prismaMock.serviceRequest.findUnique(args);
          if (lastUpdatedData && current) {
            return { ...current, ...lastUpdatedData };
          }
          return current;
        }),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(async ({ data }: any) => {
          lastUpdatedData = data;
          return { count: 1 };
        }),
      },
      requestMedia: {
        deleteMany: vi.fn(),
        createMany: vi.fn(),
        create: vi.fn(),
        findFirst: vi.fn(),
        delete: vi.fn(),
      },
      bookingProposal: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };

    outboxRepoMock = {
      createEvent: vi.fn().mockResolvedValue({ id: 'outbox-1' }),
    };

    pricingEstimatorMock = {
      estimatePrice: vi.fn(),
    };
    catalogPricingMock = {
      getMinimumPrice: vi.fn().mockResolvedValue(150000),
      getServicePricing: vi.fn().mockResolvedValue(null),
    };

    service = new ServiceRequestsService(
      prismaMock as unknown as PrismaService,
      outboxRepoMock as unknown as OrderOutboxRepository,
      pricingEstimatorMock as unknown as PricingEstimatorService,
      catalogPricingMock,
    );
  });

  describe('createDraft', () => {
    it('returns a feasible reference estimate for a new draft when the Catalog fee exceeds the advisory range', async () => {
      const config = { get: () => 'true' };
      const enabled = new ServiceRequestsService(prismaMock, outboxRepoMock, pricingEstimatorMock, catalogPricingMock, config as never);
      catalogPricingMock.getServicePricing.mockResolvedValue({
        id: 'service-1', isActive: true, basePriceMin: 150000, basePriceMax: 350000, inspectionFee: 400000,
      });
      prismaMock.serviceRequest.create.mockImplementation(async ({ data }) => ({ id: mockRequestId, ...data }));
      await expect(enabled.createDraft(mockUserId, { serviceId: 'service-1', description: 'Repair' }))
        .resolves.toMatchObject({ aiRefPriceMin: 400000, aiRefPriceMax: 400000, status: RequestStatus.draft });
    });

    it('should create a draft service request without media', async () => {
      const dto = {
        description: 'Sửa bồn rửa',
        addressText: '123 Đường A',
      };

      const mockCreated = {
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        ...dto,
        media: [],
      };

      prismaMock.serviceRequest.create.mockResolvedValue(mockCreated);

      const result = await service.createDraft(mockUserId, dto);

      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerUserId: mockUserId,
          status: RequestStatus.draft,
          description: 'Sửa bồn rửa',
          addressText: '123 Đường A',
        }),
        include: { media: true },
      });
      expect(outboxRepoMock.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: mockRequestId,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_CREATED,
          payload: expect.objectContaining({
            serviceRequestId: mockRequestId,
            customerUserId: mockUserId,
            status: RequestStatus.draft,
          }),
        }),
        expect.anything(),
      );
      expect(result).toEqual(mockCreated);
    });

    it('should create a draft service request with media attached', async () => {
      const dto = {
        description: 'Sửa bồn rửa',
        media: [
          { mediaUrl: 'https://cdn.example.com/img1.webp', mediaType: 'image' },
        ],
      };

      const mockCreated = {
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        media: [
          {
            id: 'med-1',
            serviceRequestId: mockRequestId,
            mediaUrl: 'https://cdn.example.com/img1.webp',
            mediaType: 'image',
          },
        ],
      };

      prismaMock.serviceRequest.create.mockResolvedValue(mockCreated);

      const result = await service.createDraft(mockUserId, dto);

      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerUserId: mockUserId,
          status: RequestStatus.draft,
          media: {
            createMany: {
              data: [
                {
                  mediaUrl: 'https://cdn.example.com/img1.webp',
                  mediaType: 'image',
                },
              ],
            },
          },
        }),
        include: { media: true },
      });
      expect(result.media).toHaveLength(1);
    });

    it('should not persist client-provided reference prices as authoritative (HG96-REM-01)', async () => {
      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa',
        aiRefPriceMin: 1000,
        aiRefPriceMax: 2000,
      };

      pricingEstimatorMock.estimatePrice.mockResolvedValueOnce({
        aiRefPriceMin: 220000,
        aiRefPriceMax: 450000,
        isFallback: false,
      });

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await service.createDraft(mockUserId, dto);

      // Persisted prices must come from server-side pricing estimator, NOT client input (1000, 2000)
      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 220000,
            aiRefPriceMax: 450000,
          }),
        }),
      );
    });

    it('should derive authoritative reference prices from PricingEstimatorService when serviceId is provided (HG96-REM-01)', async () => {
      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa chén rò rỉ nước',
      };

      pricingEstimatorMock.estimatePrice.mockResolvedValueOnce({
        aiRefPriceMin: 250000,
        aiRefPriceMax: 500000,
        matchedReason: 'Bồn rửa rò rỉ',
        isFallback: false,
      });

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await service.createDraft(mockUserId, dto);

      expect(pricingEstimatorMock.estimatePrice).toHaveBeenCalledWith({
        serviceId: dto.serviceId,
        description: dto.description,
      });
      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 250000,
            aiRefPriceMax: 500000,
          }),
        }),
      );
    });

    it('should fallback to Catalog internal API when PricingEstimatorService fails without querying catalog DB directly', async () => {
      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa',
        aiRefPriceMin: 1000,
        aiRefPriceMax: 2000,
      };

      // AI estimator throws error (e.g., 500 Internal Error)
      pricingEstimatorMock.estimatePrice.mockRejectedValueOnce(
        new Error('AI Service 500 Internal Error'),
      );

      catalogPricingMock.getServicePricing.mockResolvedValueOnce({
        id: dto.serviceId,
        name: 'Sửa bồn rửa',
        isActive: true,
        basePriceMin: 180000,
        basePriceMax: 380000,
      });

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await service.createDraft(mockUserId, dto);

      expect(catalogPricingMock.getServicePricing).toHaveBeenCalledWith(dto.serviceId);
      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();

      // Persisted values should be the catalog base prices
      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 180000,
            aiRefPriceMax: 380000,
          }),
        }),
      );
    });

    it('should handle AI timeout deterministically and fallback to Catalog internal API baseline', async () => {
      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa',
      };

      pricingEstimatorMock.estimatePrice.mockRejectedValueOnce(
        new Error('AI Service request timed out after 15000ms'),
      );

      catalogPricingMock.getServicePricing.mockResolvedValueOnce({
        id: dto.serviceId,
        name: 'Sửa bồn rửa',
        isActive: true,
        basePriceMin: 200000,
        basePriceMax: 420000,
      });

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await service.createDraft(mockUserId, dto);

      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 200000,
            aiRefPriceMax: 420000,
          }),
        }),
      );
    });

    it('should fallback to system defaults (150000 - 350000) when AI and Catalog lookup are empty or invalid', async () => {
      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa',
      };

      pricingEstimatorMock.estimatePrice.mockRejectedValueOnce(
        new Error('Service not found'),
      );
      catalogPricingMock.getServicePricing.mockResolvedValueOnce(null);

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await service.createDraft(mockUserId, dto);

      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 150000,
            aiRefPriceMax: 350000,
          }),
        }),
      );
    });

    it('should resolve catalog baseline via CatalogPricingClient when PricingEstimatorService is not provided', async () => {
      const serviceWithoutEstimator = new ServiceRequestsService(
        prismaMock as unknown as PrismaService,
        outboxRepoMock as unknown as OrderOutboxRepository,
        undefined,
        catalogPricingMock,
      );

      const dto = {
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa bồn rửa',
      };

      catalogPricingMock.getServicePricing.mockResolvedValueOnce({
        id: dto.serviceId,
        name: 'Sửa bồn rửa',
        isActive: true,
        basePriceMin: 175000,
        basePriceMax: 325000,
      });

      prismaMock.serviceRequest.create.mockResolvedValue({
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      await serviceWithoutEstimator.createDraft(mockUserId, dto);

      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
      expect(prismaMock.serviceRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            aiRefPriceMin: 175000,
            aiRefPriceMax: 325000,
          }),
        }),
      );
    });
  });

  describe('findAll', () => {
    it('should return paginated list of user requests', async () => {
      prismaMock.serviceRequest.count.mockResolvedValue(1);
      prismaMock.serviceRequest.findMany.mockResolvedValue([
        { id: mockRequestId, customerUserId: mockUserId, media: [] },
      ]);

      const result = await service.findAll(mockUserId, { page: 1, limit: 10 });

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.totalPages).toBe(1);
      expect(prismaMock.serviceRequest.findMany).toHaveBeenCalledWith({
        where: { customerUserId: mockUserId },
        skip: 0,
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { media: true },
      });
    });

    it('should filter by multiple comma-separated statuses (MOB-01)', async () => {
      prismaMock.serviceRequest.count.mockResolvedValue(1);
      prismaMock.serviceRequest.findMany.mockResolvedValue([
        { id: mockRequestId, customerUserId: mockUserId, media: [] },
      ]);

      const result = await service.findAll(mockUserId, {
        page: 1,
        limit: 10,
        status: 'open_for_bidding,draft,bidding_closed',
      });

      expect(result.items).toHaveLength(1);
      expect(prismaMock.serviceRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: ['open_for_bidding', 'draft', 'bidding_closed'] },
          }),
        }),
      );
    });

    it('should filter by search keyword across requestCode, description, and addressText (HG-72)', async () => {
      prismaMock.serviceRequest.count.mockResolvedValue(1);
      prismaMock.serviceRequest.findMany.mockResolvedValue([
        { id: mockRequestId, customerUserId: mockUserId, media: [] },
      ]);

      const result = await service.findAll(mockUserId, {
        page: 1,
        limit: 10,
        search: 'sửa vòi nước',
      });

      expect(result.items).toHaveLength(1);
      expect(prismaMock.serviceRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([
              expect.objectContaining({
                OR: expect.arrayContaining([
                  { requestCode: { contains: 'sửa vòi nước', mode: 'insensitive' } },
                  { description: { contains: 'sửa vòi nước', mode: 'insensitive' } },
                  { addressText: { contains: 'sửa vòi nước', mode: 'insensitive' } },
                ]),
              }),
            ]),
          }),
        }),
      );
    });
  });

  describe('findById', () => {
    it('should return request for customer owner', async () => {
      const mockRequest = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        media: [],
        bookingProposals: [],
        order: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequest);

      const result = await service.findById(mockRequestId, mockUserId);
      expect(result).toEqual(mockRequest);
    });

    it('should throw 404 when request does not exist', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(null);

      await expect(
        service.findById(mockRequestId, mockUserId),
      ).rejects.toThrow(AppException);
    });

    it('should throw 403 when another user attempts to view a draft request', async () => {
      const mockRequest = {
        id: mockRequestId,
        customerUserId: 'another-user-id',
        status: RequestStatus.draft,
        media: [],
        bookingProposals: [],
        order: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequest);

      await expect(
        service.findById(mockRequestId, mockUserId, ['Customer']),
      ).rejects.toThrow(AppException);
    });

    it('should allow admin to view any request', async () => {
      const mockRequest = {
        id: mockRequestId,
        customerUserId: 'another-user-id',
        status: RequestStatus.draft,
        media: [],
        bookingProposals: [],
        order: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequest);

      const result = await service.findById(mockRequestId, mockUserId, ['Admin']);
      expect(result).toEqual(mockRequest);
    });

    it('should allow worker to view open_for_bidding request', async () => {
      const mockRequest = {
        id: mockRequestId,
        customerUserId: 'another-user-id',
        status: RequestStatus.open_for_bidding,
        media: [],
        bookingProposals: [],
        order: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequest);

      const result = await service.findById(mockRequestId, mockUserId, ['Worker']);
      expect(result).toEqual(mockRequest);
    });
  });

  describe('updateDraft', () => {
    it('should successfully update a draft request', async () => {
      const existing = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        media: [],
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(existing);
      prismaMock.serviceRequest.update.mockResolvedValue({
        ...existing,
        description: 'New Description',
      });

      const result = await service.updateDraft(mockRequestId, mockUserId, {
        description: 'New Description',
      });

      expect(result.description).toBe('New Description');
      expect(prismaMock.serviceRequest.updateMany).toHaveBeenCalled();
    });

    it('should throw 409 Conflict if draft was concurrently updated or published', async () => {
      const existing = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        media: [],
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(existing);
      prismaMock.serviceRequest.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.updateDraft(mockRequestId, mockUserId, { description: 'test' }),
      ).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
    });

    it('should throw 403 if user is not the owner', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: 'other-user',
        status: RequestStatus.draft,
      });

      await expect(
        service.updateDraft(mockRequestId, mockUserId, { description: 'test' }),
      ).rejects.toThrow(AppException);
    });

    it('should throw 400 if request is not draft', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.open_for_bidding,
      });

      await expect(
        service.updateDraft(mockRequestId, mockUserId, { description: 'test' }),
      ).rejects.toThrow(AppException);
    });

    it('should ignore client-provided prices and not overwrite server prices when only address/schedule changes (HG96-REM-04)', async () => {
      const existing = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa máy lạnh',
        aiRefPriceMin: 200000,
        aiRefPriceMax: 400000,
        version: 1,
        media: [],
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(existing);

      await service.updateDraft(mockRequestId, mockUserId, {
        addressText: '456 Lê Duẩn, Đà Nẵng',
        aiRefPriceMin: 1000,
        aiRefPriceMax: 2000,
      } as any);

      expect(prismaMock.serviceRequest.updateMany).toHaveBeenCalledWith({
        where: { id: mockRequestId, status: RequestStatus.draft, version: 1 },
        data: expect.objectContaining({
          addressText: '456 Lê Duẩn, Đà Nẵng',
          aiRefPriceMin: undefined,
          aiRefPriceMax: undefined,
          version: { increment: 1 },
        }),
      });
    });

    it('should recalculate reference price when description changes (HG96-REM-04)', async () => {
      const existing = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa máy lạnh nhẹ',
        aiRefPriceMin: 200000,
        aiRefPriceMax: 400000,
        version: 1,
        media: [],
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(existing);
      pricingEstimatorMock.estimatePrice.mockResolvedValueOnce({
        aiRefPriceMin: 350000,
        aiRefPriceMax: 700000,
        currency: 'VND',
        source: 'ai_semantic',
      });

      await service.updateDraft(mockRequestId, mockUserId, {
        description: 'Sửa máy lạnh hỏng block nặng',
      });

      expect(pricingEstimatorMock.estimatePrice).toHaveBeenCalledWith({
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Sửa máy lạnh hỏng block nặng',
      });
      expect(prismaMock.serviceRequest.updateMany).toHaveBeenCalledWith({
        where: { id: mockRequestId, status: RequestStatus.draft, version: 1 },
        data: expect.objectContaining({
          description: 'Sửa máy lạnh hỏng block nặng',
          aiRefPriceMin: 350000,
          aiRefPriceMax: 700000,
          version: { increment: 1 },
        }),
      });
    });

    it('should recalculate reference price when serviceId changes (HG96-REM-04)', async () => {
      const newServiceId = 'b1ffcd88-8d1c-4fe9-aa5e-5bb8bd270b22';
      const existing = {
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
        serviceId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        description: 'Bảo trì',
        aiRefPriceMin: 200000,
        aiRefPriceMax: 400000,
        version: 2,
        media: [],
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(existing);
      pricingEstimatorMock.estimatePrice.mockResolvedValueOnce({
        aiRefPriceMin: 500000,
        aiRefPriceMax: 900000,
        currency: 'VND',
        source: 'ai_semantic',
      });

      await service.updateDraft(mockRequestId, mockUserId, {
        serviceId: newServiceId,
      });

      expect(pricingEstimatorMock.estimatePrice).toHaveBeenCalledWith({
        serviceId: newServiceId,
        description: 'Bảo trì',
      });
      expect(prismaMock.serviceRequest.updateMany).toHaveBeenCalledWith({
        where: { id: mockRequestId, status: RequestStatus.draft, version: 2 },
        data: expect.objectContaining({
          serviceId: newServiceId,
          aiRefPriceMin: 500000,
          aiRefPriceMax: 900000,
          version: { increment: 1 },
        }),
      });
    });
  });

  describe('publish', () => {
    const oldDraft = {
      id: mockRequestId,
      customerUserId: mockUserId,
      serviceId: 'service-1',
      status: RequestStatus.draft,
      addressText: '123 Main Street',
      latitude: 10,
      longitude: 106,
      description: 'Repair',
      scheduledAt: new Date(Date.now() + 3600_000),
      aiRefPriceMin: 150000,
      aiRefPriceMax: 350000,
    };

    function enableInspection() {
      const config = { get: (key: string) => key === 'ORDER_INSPECTION_ENABLED' ? 'true' : undefined };
      return new ServiceRequestsService(prismaMock, outboxRepoMock, pricingEstimatorMock, catalogPricingMock, config as never);
    }

    it.each([[0, 'inspection-v1'], [250000, 'inspection-v1'], [null, null]])(
      'marks a draft according to authoritative fee %s when published after activation',
      async (inspectionFee, inspectionPolicyVersion) => {
        prismaMock.serviceRequest.findUnique.mockResolvedValue(oldDraft);
        catalogPricingMock.getServicePricing.mockResolvedValue({
          id: oldDraft.serviceId, isActive: true, basePriceMin: 150000, basePriceMax: 350000, inspectionFee,
        });
        await expect(enableInspection().publish(mockRequestId, mockUserId)).resolves.toMatchObject({
          inspectionPolicyVersion, minimumBidPriceSnapshot: 150000, aiRefPriceMin: 150000,
        });
        expect(catalogPricingMock.getServicePricing).toHaveBeenCalledWith(oldDraft.serviceId);
      },
    );

    it.each([undefined, 'false', 'TRUE'])('does not activate inspection during mixed-version rollout with flag %s', async (flag) => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(oldDraft);
      // An old Catalog response has no inspectionFee. The legacy branch must
      // still publish with its original minimum and no inspection marker.
      const config = { get: (key: string) => key === 'ORDER_INSPECTION_ENABLED' ? flag : undefined };
      const rolling = new ServiceRequestsService(prismaMock, outboxRepoMock, pricingEstimatorMock, catalogPricingMock, config as never);
      await expect(rolling.publish(mockRequestId, mockUserId)).resolves.toMatchObject({
        inspectionPolicyVersion: null, minimumBidPriceSnapshot: 150000,
      });
      expect(catalogPricingMock.getMinimumPrice).toHaveBeenCalledWith(oldDraft.serviceId);
      expect(catalogPricingMock.getServicePricing).not.toHaveBeenCalled();
    });

    it('rejects an old draft whose price range cannot reach the new floor', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(oldDraft);
      catalogPricingMock.getServicePricing.mockResolvedValue({
        id: oldDraft.serviceId, isActive: true, basePriceMin: 150000, basePriceMax: 550000, inspectionFee: 400000,
      });
      await expect(enableInspection().publish(mockRequestId, mockUserId)).rejects.toMatchObject({
        status: 409, response: { data: { minimumAllowedPrice: 400000 } },
      });
      expect(prismaMock.serviceRequest.updateMany).not.toHaveBeenCalled();
      expect(outboxRepoMock.createEvent).not.toHaveBeenCalled();
    });

    it('fails closed when the Catalog response omits the fee during activation', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(oldDraft);
      catalogPricingMock.getServicePricing.mockResolvedValue({
        id: oldDraft.serviceId, isActive: true, basePriceMin: 150000, basePriceMax: 350000,
      });
      await expect(enableInspection().publish(mockRequestId, mockUserId)).rejects.toMatchObject({ status: 503 });
      expect(prismaMock.serviceRequest.updateMany).not.toHaveBeenCalled();
    });

    const validScheduledAt = new Date(Date.now() + 2 * 24 * 3600 * 1000); // 2 days in future
    const validDraft = {
      id: mockRequestId,
      requestCode: 'REQ-20261023-A1B2',
      customerUserId: mockUserId,
      serviceId: '33333333-3333-3333-3333-333333333333',
      description: 'Sửa điều hòa rò gas',
      scheduledAt: validScheduledAt,
      addressText: '456 Lê Duẩn, Đà Nẵng',
      latitude: 16.068,
      longitude: 108.212,
      status: RequestStatus.draft,
      media: [],
    };

    it('should publish a valid draft and emit outbox event with 24h & 48h deadlines', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(validDraft);
      prismaMock.serviceRequest.update.mockImplementation(({ data }: any) =>
        Promise.resolve({ ...validDraft, ...data }),
      );

      const result = await service.publish(mockRequestId, mockUserId);

      expect(result.status).toBe(RequestStatus.open_for_bidding);
      expect(result.minimumBidPriceSnapshot).toBe(150000);
      expect(catalogPricingMock.getMinimumPrice).toHaveBeenCalledWith(validDraft.serviceId);
      expect(result.publishedAt).toBeDefined();
      expect(result.biddingClosesAt).toBeDefined();
      expect(result.selectionExpiresAt).toBeDefined();

      const biddingClosesTime = new Date(result.biddingClosesAt!).getTime();
      const publishedTime = new Date(result.publishedAt!).getTime();
      const selectionExpiresTime = new Date(result.selectionExpiresAt!).getTime();

      // Check +24h and +48h
      expect(biddingClosesTime - publishedTime).toBeCloseTo(24 * 3600 * 1000, -3);
      expect(selectionExpiresTime - publishedTime).toBeCloseTo(48 * 3600 * 1000, -3);

      expect(outboxRepoMock.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: mockRequestId,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_PUBLISHED,
          payload: expect.objectContaining({
            requestId: mockRequestId,
            addressText: '456 Lê Duẩn, Đà Nẵng',
            latitude: '16.068',
            longitude: '108.212',
          }),
        }),
        expect.anything(),
      );
    });

    it('should throw 422 if latitude is missing when publishing', async () => {
      const draftWithoutLat = {
        ...validDraft,
        latitude: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(draftWithoutLat);

      try {
        await service.publish(mockRequestId, mockUserId);
        expect.unreachable();
      } catch (err: any) {
        expect(err).toBeInstanceOf(AppException);
        expect(err.getStatus()).toBe(422);
        const resp = err.getResponse();
        expect(resp.code).toBe(ORDER_ERROR_CODES.INCOMPLETE_PUBLISH_PAYLOAD);
        expect(resp.message).toContain('latitude');
      }
    });

    it('freezes the current floor per publication and uses the updated price on the next draft', async () => {
      const secondId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      catalogPricingMock.getMinimumPrice.mockResolvedValueOnce(150000).mockResolvedValueOnce(210000);
      prismaMock.serviceRequest.findUnique.mockImplementation(async ({ where }: any) => ({
        ...validDraft, id: where.id, aiRefPriceMin: 220000, aiRefPriceMax: 350000,
      }));
      const first = await service.publish(mockRequestId, mockUserId);
      const second = await service.publish(secondId, mockUserId);
      expect(first.minimumBidPriceSnapshot).toBe(150000);
      expect(second.minimumBidPriceSnapshot).toBe(210000);
      expect(first.aiRefPriceMin).toBe(220000);
      expect(prismaMock.serviceRequest.updateMany).toHaveBeenCalledTimes(2);
    });

    it('rejects a concurrent change to a different valid Catalog service', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValueOnce(validDraft).mockResolvedValueOnce({
        ...validDraft, serviceId: '55555555-5555-4555-8555-555555555555',
      });
      await expect(service.publish(mockRequestId, mockUserId)).rejects.toMatchObject({ status: 409 });
      expect(prismaMock.serviceRequest.updateMany).not.toHaveBeenCalled();
      expect(outboxRepoMock.createEvent).not.toHaveBeenCalled();
    });

    it('preserves the draft and writes no event after a Catalog failure', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(validDraft);
      catalogPricingMock.getMinimumPrice.mockRejectedValueOnce(new AppException(503, 'SERVICE_UNAVAILABLE', 'Catalog unavailable'));
      await expect(service.publish(mockRequestId, mockUserId)).rejects.toMatchObject({ status: 503 });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(outboxRepoMock.createEvent).not.toHaveBeenCalled();
    });

    it('should throw 422 if longitude is missing when publishing', async () => {
      const draftWithoutLng = {
        ...validDraft,
        longitude: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(draftWithoutLng);

      try {
        await service.publish(mockRequestId, mockUserId);
        expect.unreachable();
      } catch (err: any) {
        expect(err).toBeInstanceOf(AppException);
        expect(err.getStatus()).toBe(422);
        const resp = err.getResponse();
        expect(resp.code).toBe(ORDER_ERROR_CODES.INCOMPLETE_PUBLISH_PAYLOAD);
        expect(resp.message).toContain('longitude');
      }
    });

    it('should throw 422 if required fields are missing', async () => {
      const incompleteDraft = {
        ...validDraft,
        serviceId: null,
        addressText: null,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(incompleteDraft);

      await expect(
        service.publish(mockRequestId, mockUserId),
      ).rejects.toThrow(AppException);
    });

    it('should throw 422 if scheduledAt is in the past', async () => {
      const pastDraft = {
        ...validDraft,
        scheduledAt: new Date(Date.now() - 3600 * 1000), // 1 hour ago
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(pastDraft);

      await expect(
        service.publish(mockRequestId, mockUserId),
      ).rejects.toThrow(AppException);
    });

    it('should throw 400 if request is already open or converted', async () => {
      const publishedDraft = {
        ...validDraft,
        status: RequestStatus.open_for_bidding,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(publishedDraft);

      await expect(
        service.publish(mockRequestId, mockUserId),
      ).rejects.toThrow(AppException);
    });

    it('should throw 409 Conflict if request was concurrently published or converted', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(validDraft);
      prismaMock.serviceRequest.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.publish(mockRequestId, mockUserId),
      ).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
    });

    it('should reject publish and not emit outbox event if concurrent updateDraft made draft invalid before row lock', async () => {
      let findUniqueCallCount = 0;
      prismaMock.serviceRequest.findUnique.mockImplementation(async () => {
        findUniqueCallCount++;
        if (findUniqueCallCount === 1) {
          // Pre-check outside transaction sees valid draft
          return validDraft;
        }
        // Under lock inside transaction: concurrent updateDraft removed serviceId and description
        return {
          ...validDraft,
          serviceId: null,
          description: '',
          version: 1,
        };
      });

      try {
        await service.publish(mockRequestId, mockUserId);
        expect.unreachable();
      } catch (err: any) {
        expect(err).toBeInstanceOf(AppException);
        expect(err.getStatus()).toBe(422);
        const resp = err.getResponse();
        expect(resp.code).toBe(ORDER_ERROR_CODES.INCOMPLETE_PUBLISH_PAYLOAD);
      }

      // Outbox event must NOT be emitted
      expect(outboxRepoMock.createEvent).not.toHaveBeenCalled();
      // Status update must NOT be executed
      expect(prismaMock.serviceRequest.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    it('should throw 409 Conflict if request was concurrently converted to order or cancelled', async () => {
      const openRequest = {
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.open_for_bidding,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(openRequest);
      prismaMock.serviceRequest.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.cancel(mockRequestId, mockUserId),
      ).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
    });
    it('should cancel an open request and withdraw open proposals', async () => {
      const openRequest = {
        id: mockRequestId,
        requestCode: 'REQ-20261023-A1B2',
        customerUserId: mockUserId,
        status: RequestStatus.open_for_bidding,
      };

      prismaMock.serviceRequest.findUnique.mockResolvedValue(openRequest);
      prismaMock.serviceRequest.update.mockResolvedValue({
        ...openRequest,
        status: RequestStatus.cancelled,
      });

      const result = await service.cancel(mockRequestId, mockUserId);

      expect(result.status).toBe(RequestStatus.cancelled);
      expect(prismaMock.bookingProposal.updateMany).toHaveBeenCalledWith({
        where: {
          serviceRequestId: mockRequestId,
          status: 'proposed',
        },
        data: {
          status: 'withdrawn',
        },
      });

      expect(outboxRepoMock.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateType: ORDER_CONSTANTS.AGGREGATE_SERVICE_REQUEST,
          aggregateId: mockRequestId,
          eventType: ORDER_CONSTANTS.EVENT_SERVICE_REQUEST_CANCELLED,
        }),
        expect.anything(),
      );
    });

    it('should throw 400 if request was converted to order', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.converted_to_order,
      });

      await expect(
        service.cancel(mockRequestId, mockUserId),
      ).rejects.toThrow(AppException);
    });
  });

  describe('addMedia', () => {
    it('should add media to draft service request', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      const mediaDto = {
        mediaUrl: 'https://cloudinary.com/test.jpg',
        mediaType: 'image',
      };

      const createdMedia = { id: 'media-1', serviceRequestId: mockRequestId, ...mediaDto };
      prismaMock.requestMedia.create.mockResolvedValue(createdMedia);

      const result = await service.addMedia(mockRequestId, mockUserId, mediaDto);

      expect(prismaMock.requestMedia.create).toHaveBeenCalledWith({
        data: {
          serviceRequestId: mockRequestId,
          mediaType: mediaDto.mediaType,
          mediaUrl: mediaDto.mediaUrl,
        },
      });
      expect(result).toEqual(createdMedia);
    });

    it('should throw 400 if request is not in draft status', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.open_for_bidding,
      });

      await expect(
        service.addMedia(mockRequestId, mockUserId, {
          mediaUrl: 'https://cloudinary.com/test.jpg',
          mediaType: 'image',
        }),
      ).rejects.toThrow(AppException);
    });

    it('should reject addMedia if request was concurrently published between check and lock', async () => {
      let callCount = 0;
      prismaMock.serviceRequest.findUnique.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            id: mockRequestId,
            customerUserId: mockUserId,
            status: RequestStatus.draft,
          };
        }
        return {
          id: mockRequestId,
          customerUserId: mockUserId,
          status: RequestStatus.open_for_bidding,
        };
      });

      await expect(
        service.addMedia(mockRequestId, mockUserId, {
          mediaUrl: 'https://cloudinary.com/test.jpg',
          mediaType: 'image',
        }),
      ).rejects.toThrow(AppException);

      expect(prismaMock.requestMedia.create).not.toHaveBeenCalled();
    });
  });

  describe('deleteMedia', () => {
    it('should delete media from draft service request', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      prismaMock.requestMedia.findFirst.mockResolvedValue({
        id: 'media-1',
        serviceRequestId: mockRequestId,
      });

      await service.deleteMedia(mockRequestId, 'media-1', mockUserId);

      expect(prismaMock.requestMedia.delete).toHaveBeenCalledWith({
        where: { id: 'media-1' },
      });
    });

    it('should throw 404 if media is not found', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue({
        id: mockRequestId,
        customerUserId: mockUserId,
        status: RequestStatus.draft,
      });

      prismaMock.requestMedia.findFirst.mockResolvedValue(null);

      await expect(
        service.deleteMedia(mockRequestId, 'media-999', mockUserId),
      ).rejects.toThrow(AppException);
    });

    it('should reject deleteMedia if request was concurrently published between check and lock', async () => {
      let callCount = 0;
      prismaMock.serviceRequest.findUnique.mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            id: mockRequestId,
            customerUserId: mockUserId,
            status: RequestStatus.draft,
          };
        }
        return {
          id: mockRequestId,
          customerUserId: mockUserId,
          status: RequestStatus.open_for_bidding,
        };
      });

      await expect(
        service.deleteMedia(mockRequestId, 'media-1', mockUserId),
      ).rejects.toThrow(AppException);

      expect(prismaMock.requestMedia.delete).not.toHaveBeenCalled();
    });
  });

  describe('findById (BE-12)', () => {
    const mockWorkerA = 'worker-uuid-a';
    const mockWorkerB = 'worker-uuid-b';
    const mockRequestWithProposals = {
      id: mockRequestId,
      customerUserId: mockUserId,
      status: RequestStatus.open_for_bidding,
      media: [],
      bookingProposals: [
        { id: 'prop-a', workerUserId: mockWorkerA, agreedPrice: 200000 },
        { id: 'prop-b', workerUserId: mockWorkerB, agreedPrice: 350000 },
      ],
      order: null,
    };

    it('customer owner can see all nested booking proposals', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequestWithProposals);

      const result = await service.findById(mockRequestId, mockUserId, ['Customer']);

      expect(result.bookingProposals).toHaveLength(2);
      expect(result.bookingProposals).toEqual(mockRequestWithProposals.bookingProposals);
    });

    it('Admin can see all nested booking proposals', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequestWithProposals);

      const result = await service.findById(mockRequestId, 'admin-id', ['Admin']);

      expect(result.bookingProposals).toHaveLength(2);
    });

    it('non-owner Customer (without Worker role) receives 403 Forbidden', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequestWithProposals);

      await expect(
        service.findById(mockRequestId, 'other-customer', ['Customer']),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
      });
    });

    it('Worker A only sees their own nested proposal and cannot see Worker B proposal', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequestWithProposals);

      const result = await service.findById(mockRequestId, mockWorkerA, ['Worker']);

      expect(result.bookingProposals).toHaveLength(1);
      expect(result.bookingProposals[0].workerUserId).toBe(mockWorkerA);
      expect(result.bookingProposals[0].id).toBe('prop-a');
    });

    it('Worker without any proposal sees empty proposals list [] and not other proposals', async () => {
      prismaMock.serviceRequest.findUnique.mockResolvedValue(mockRequestWithProposals);

      const result = await service.findById(mockRequestId, 'worker-c', ['Worker']);

      expect(result.bookingProposals).toHaveLength(0);
    });
  });
});
