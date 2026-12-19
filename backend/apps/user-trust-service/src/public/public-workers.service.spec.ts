import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogClient } from '../clients/catalog.client.js';
import { PublicWorkersService } from './public-workers.service.js';

const SERVICE_1 = '00000000-0000-4000-8000-000000000001';
const SERVICE_2 = '00000000-0000-4000-8000-000000000002';
const SERVICE_EMPTY = '00000000-0000-4000-8000-000000000003';

const WORKER_PROFILE_1 = '10000000-0000-4000-8000-000000000001';
const WORKER_USER_1 = '20000000-0000-4000-8000-000000000001';
const WORKER_PROFILE_2 = '10000000-0000-4000-8000-000000000002';
const WORKER_USER_2 = '20000000-0000-4000-8000-000000000002';

describe('PublicWorkersService', () => {
  let dbMock: any;
  let service: PublicWorkersService;
  const catalogLookup = vi.fn();

  beforeEach(() => {
    dbMock = {
      $transaction: vi.fn((run) => run(dbMock)),
      workerServiceOffering: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
      workerProfile: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        count: vi.fn(),
      },
      $queryRaw: vi
        .fn()
        .mockImplementation((query: { sql: string }) =>
          query.sql.includes('COUNT(*)::bigint AS total')
            ? [{ total: 2n }]
            : [{ id: WORKER_PROFILE_1 }, { id: WORKER_PROFILE_2 }],
        ),
      workerReview: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
      },
    };
    catalogLookup.mockReset().mockResolvedValue({ id: SERVICE_1, name: 'Sửa điện' });
    service = new PublicWorkersService(dbMock, { getService: catalogLookup } as unknown as CatalogClient);
  });

  describe('listPublicReviewsByService', () => {
    it('retains unfiltered stats and skips loading the list when public media is required', async () => {
      dbMock.workerReview.groupBy.mockResolvedValue([
        { rating: 2, _count: { rating: 13 } },
        { rating: 3, _count: { rating: 27 } },
      ]);
      dbMock.workerReview.count.mockResolvedValue(1);

      const result = await service.listPublicReviewsByService(SERVICE_1, {
        hasMedia: true,
        hasComment: true,
        rating: 5,
      });

      expect(catalogLookup).toHaveBeenCalledWith(SERVICE_1, { publicOnly: true });
      expect(result).toMatchObject({
        stats: {
          averageRating: 2.68,
          ratingCount: 40,
          ratingDistribution: { 1: 0, 2: 13, 3: 27, 4: 0, 5: 0 },
          commentCount: 1,
          mediaCount: 0,
        },
        data: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
      });
      expect(dbMock.workerReview.findMany).not.toHaveBeenCalled();
    });

    it.each([
      [new NotFoundException(), 404],
      [new ServiceUnavailableException(), 500],
    ])('stops before querying reviews when Catalog rejects with %s', async (error, status) => {
      catalogLookup.mockRejectedValue(error);

      await expect(service.listPublicReviewsByService(SERVICE_1, {})).rejects.toMatchObject({ status });
      expect(dbMock.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('getPublicServiceWorkerCounts', () => {
    it('returns batch worker counts per serviceId including zero for services with no eligible workers', async () => {
      dbMock.workerServiceOffering.groupBy.mockResolvedValue([
        { serviceId: SERVICE_1, _count: { workerProfileId: 4 } },
        { serviceId: SERVICE_2, _count: { workerProfileId: 2 } },
      ]);

      const result = await service.getPublicServiceWorkerCounts([
        SERVICE_1,
        SERVICE_2,
        SERVICE_EMPTY,
        SERVICE_1,
      ]);

      expect(dbMock.workerServiceOffering.groupBy).toHaveBeenCalledTimes(1);
      expect(result.statusCode).toBe(200);
      expect(result.data.counts).toEqual({
        [SERVICE_1]: 4,
        [SERVICE_2]: 2,
        [SERVICE_EMPTY]: 0,
      });
      expect(result.data.items).toEqual([
        { serviceId: SERVICE_1, workerCount: 4 },
        { serviceId: SERVICE_2, workerCount: 2 },
        { serviceId: SERVICE_EMPTY, workerCount: 0 },
      ]);

      const callArg = dbMock.workerServiceOffering.groupBy.mock.calls[0][0];
      expect(callArg.where.isActive).toBe(true);
      expect(callArg.where.workerProfile).toEqual({
        status: 'verified',
        user: { status: 'active' },
        kycCases: { some: { status: 'approved' } },
        serviceRegistrations: { some: { status: 'approved' } },
      });
    });
  });

  describe('listPublicWorkersByService', () => {
    it('filters by minRating, sorts by experience/completedOrders/rating, paginates, and masks PII', async () => {
      dbMock.$queryRaw
        .mockResolvedValueOnce([{ total: 2n }])
        .mockResolvedValueOnce([
          { id: WORKER_PROFILE_2 },
          { id: WORKER_PROFILE_1 },
        ]);
      dbMock.workerProfile.findMany.mockResolvedValue([
        {
          id: WORKER_PROFILE_1,
          userId: WORKER_USER_1,
          status: 'verified',
          completedOrderCount: 15,
          user: {
            fullName: 'Nguyễn Văn An',
            avatarUrl: 'https://cdn.example.com/a1.jpg',
          },
          serviceOfferings: [
            {
              title: 'Sửa điện 0912345678 tại nhà',
              experienceYears: 5,
            },
          ],
          serviceAreas: [
            {
              address: '123 Nguyễn Trãi, Quận 1, TP. Hồ Chí Minh',
              areaLabel: null,
              latitude: 10.77,
              longitude: 106.7,
              radiusKm: 10,
            },
          ],
        },
        {
          id: WORKER_PROFILE_2,
          userId: WORKER_USER_2,
          status: 'verified',
          completedOrderCount: 30,
          user: {
            fullName: 'Trần Thị Bình',
            avatarUrl: null,
          },
          serviceOfferings: [
            {
              title: 'Thợ điện lạnh chuyên nghiệp',
              experienceYears: 8,
            },
          ],
          serviceAreas: [
            {
              address: '45 Lê Lợi, Hải Châu, Đà Nẵng',
              areaLabel: null,
              latitude: 16.06,
              longitude: 108.22,
              radiusKm: 15,
            },
          ],
        },
      ]);

      dbMock.workerReview.groupBy.mockResolvedValue([
        { workerUserId: WORKER_USER_1, rating: 5, _count: { rating: 2 } },
        { workerUserId: WORKER_USER_1, rating: 4, _count: { rating: 2 } },
        { workerUserId: WORKER_USER_2, rating: 5, _count: { rating: 3 } },
      ]);

      const allSorted = await service.listPublicWorkersByService(SERVICE_1, {
        sortBy: 'experience',
        sortOrder: 'desc',
        minRating: 4.5,
        page: 1,
        limit: 10,
      });

      expect(allSorted.data.total).toBe(2);
      expect(allSorted.data.items.map((i) => i.id)).toEqual([
        WORKER_PROFILE_2,
        WORKER_PROFILE_1,
      ]);

      const worker1Item = allSorted.data.items[1];
      expect(worker1Item.displayName).toBe('N*** V*** A***');
      expect(worker1Item.headline).not.toContain('0912345678');
      expect(worker1Item.averageRating).toBe(4.5);
      expect(worker1Item.ratingCount).toBe(4);
      expect(worker1Item.serviceAreas).toEqual([
        { areaLabel: null, radiusKm: 10 },
      ]);
      expect(JSON.stringify(worker1Item)).not.toContain('123 Nguyễn Trãi');
      expect(JSON.stringify(worker1Item)).not.toContain('10.77');
      expect(JSON.stringify(worker1Item)).not.toContain('106.7');
    });

    it('does not expose a raw address when areaLabel is unavailable', async () => {
      dbMock.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: WORKER_PROFILE_1 }]);
      dbMock.workerProfile.findMany.mockResolvedValue([
        {
          id: WORKER_PROFILE_1,
          userId: WORKER_USER_1,
          status: 'verified',
          completedOrderCount: 15,
          user: {
            fullName: 'Nguyễn Văn An',
            avatarUrl: null,
          },
          serviceOfferings: [
            {
              title: 'Sửa điện dân dụng',
              experienceYears: 5,
            },
          ],
          serviceAreas: [
            {
              address: '123 Nguyễn Trãi, Quận 1, TP. Hồ Chí Minh',
              areaLabel: null,
              latitude: 10.77,
              longitude: 106.7,
              radiusKm: 10,
            },
          ],
        },
      ]);
      dbMock.workerReview.groupBy.mockResolvedValue([]);

      const result = await service.listPublicWorkersByService(SERVICE_1, {});

      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0].serviceAreas).toEqual([
        { areaLabel: null, radiusKm: 10 },
      ]);
      expect(JSON.stringify(result.data.items)).not.toContain(
        '123 Nguyễn Trãi',
      );
    });

    it('paginates at the database and limits review aggregation to the page', async () => {
      dbMock.$queryRaw
        .mockResolvedValueOnce([{ total: 50n }])
        .mockResolvedValueOnce([{ id: WORKER_PROFILE_1 }]);
      dbMock.workerProfile.findMany.mockResolvedValue([
        {
          id: WORKER_PROFILE_1,
          userId: WORKER_USER_1,
          status: 'verified',
          completedOrderCount: 15,
          user: { fullName: 'Nguyễn Văn An', avatarUrl: null },
          serviceOfferings: [
            { title: 'Sửa điện dân dụng', experienceYears: 5 },
          ],
          serviceAreas: [
            {
              areaLabel: null,
              latitude: 10.77,
              longitude: 106.7,
              radiusKm: 10,
            },
          ],
        },
      ]);
      dbMock.workerReview.groupBy.mockResolvedValue([]);

      await service.listPublicWorkersByService(SERVICE_1, {
        page: 3,
        limit: 10,
        sortBy: 'rating',
        sortOrder: 'desc',
      });

      const pageQuery = dbMock.$queryRaw.mock.calls[1][0];
      expect(pageQuery.sql).toContain('LIMIT');
      expect(pageQuery.values).toContain(10);
      expect(pageQuery.values).toContain(20);
      expect(dbMock.workerProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: [WORKER_PROFILE_1] } } }),
      );
      expect(dbMock.workerReview.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            workerUserId: { in: [WORKER_USER_1] },
          }),
        }),
      );
    });

    it('applies exact radius and service-specific experience ordering before page and total', async () => {
      dbMock.$queryRaw
        .mockResolvedValueOnce([{ total: 2n }])
        .mockResolvedValueOnce([{ id: WORKER_PROFILE_2 }]);
      dbMock.workerProfile.findMany.mockResolvedValue([
        {
          id: WORKER_PROFILE_2,
          userId: WORKER_USER_2,
          status: 'verified',
          completedOrderCount: 30,
          user: { fullName: 'Trần Thị Bình', avatarUrl: null },
          serviceOfferings: [
            { title: 'Thợ điện lạnh chuyên nghiệp', experienceYears: 8 },
          ],
          serviceAreas: [
            {
              areaLabel: null,
              latitude: 16.06,
              longitude: 108.22,
              radiusKm: 15,
            },
          ],
        },
      ]);
      dbMock.workerReview.groupBy.mockResolvedValue([]);

      const result = await service.listPublicWorkersByService(SERVICE_1, {
        page: 2,
        limit: 1,
        sortBy: 'experience',
        sortOrder: 'desc',
        latitude: 16.06,
        longitude: 108.22,
      });

      expect(result.data.total).toBe(2);
      expect(result.data.items.map((item) => item.id)).toEqual([
        WORKER_PROFILE_2,
      ]);
      const countQuery = dbMock.$queryRaw.mock.calls[0][0];
      const pageQuery = dbMock.$queryRaw.mock.calls[1][0];
      const sql = pageQuery.sql;
      expect(countQuery.sql).toContain('ASIN(SQRT');
      expect(sql).toContain('ASIN(SQRT');
      expect(sql).toContain('ORDER BY experience_years DESC');
      expect(pageQuery.values.slice(-2)).toEqual([1, 1]);
    });

    it('rejects partial coordinates when only latitude or longitude is provided', async () => {
      await expect(
        service.listPublicWorkersByService(SERVICE_1, { latitude: 10.77 }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getGuestPublicWorkerProfile', () => {
    it('returns masked profile with consistent rating stats derived from published reviews', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: WORKER_PROFILE_1,
        userId: WORKER_USER_1,
        status: 'verified',
        completedOrderCount: 20,
        verifiedAt: new Date('2026-01-01T00:00:00Z'),
        createdAt: new Date('2025-12-01T00:00:00Z'),
        user: {
          fullName: 'Nguyễn Văn An',
          avatarUrl: 'https://cdn.example.com/a1.jpg',
          customerProfile: {
            bio: 'Kinh nghiệm 7 năm, liên hệ Zalo 0912345678 hoặc an@gmail.com',
          },
        },
        serviceOfferings: [
          {
            id: 'off-1',
            serviceId: SERVICE_1,
            title: 'Sửa điện dân dụng',
            description: 'Nhận sửa nhanh, gọi 0912345678',
            experienceYears: 7,
            isActive: true,
          },
        ],
        serviceAreas: [
          {
            address: '123 Nguyễn Trãi, Quận 1, TP. Hồ Chí Minh',
            areaLabel: null,
            radiusKm: 10,
          },
        ],
      });

      dbMock.workerReview.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 3 } },
        { rating: 4, _count: { rating: 1 } },
      ]);

      const result =
        await service.getGuestPublicWorkerProfile(WORKER_PROFILE_1);

      expect(result.statusCode).toBe(200);
      expect(result.data.displayName).toBe('N*** V*** A***');
      expect(result.data.bio).not.toContain('0912345678');
      expect(result.data.bio).not.toContain('an@gmail.com');
      expect(result.data.bio).not.toMatch(/\bzalo\b/i);
      expect(result.data.services[0].description).not.toContain('0912345678');
      expect(result.data.stats).toEqual({
        averageRating: 4.75,
        ratingCount: 4,
        completedOrderCount: 20,
        ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 3 },
      });
      expect(result.data.serviceAreas).toEqual([
        { areaLabel: null, radiusKm: 10 },
      ]);
      expect((result.data as any).phone).toBeUndefined();
      expect((result.data as any).email).toBeUndefined();
      expect((result.data as any).kycCases).toBeUndefined();
      expect((result.data as any).bankAccounts).toBeUndefined();
    });

    it('throws NotFoundException when worker is not eligible', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue(null);
      await expect(
        service.getGuestPublicWorkerProfile(WORKER_PROFILE_1),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getGuestPublicWorkerReviews', () => {
    it('returns only published reviews with serviceName, anonymized reviewer, and sanitized comments', async () => {
      dbMock.workerProfile.findFirst.mockResolvedValue({
        id: WORKER_PROFILE_1,
        userId: WORKER_USER_1,
        completedOrderCount: 20,
        user: { fullName: 'Nguyễn Văn An', avatarUrl: null },
        serviceOfferings: [{ serviceId: SERVICE_1, title: 'Sửa điện' }],
      });

      dbMock.workerReview.groupBy.mockResolvedValue([
        { rating: 5, _count: { rating: 1 } },
      ]);
      dbMock.workerReview.findMany.mockResolvedValue([
        {
          id: 'rev-1',
          serviceId: SERVICE_1,
          serviceName: 'Sửa điện dân dụng',
          rating: 5,
          attitudeRating: 'good',
          qualityRating: 'good',
          speedRating: 'fast',
          comment: 'Làm rất tốt, số mình 0987654321',
          isEdited: false,
          editedAt: null,
          createdAt: new Date('2026-05-01T00:00:00Z'),
          media: [],
        },
      ]);
      dbMock.workerReview.count.mockResolvedValue(1);

      const result = await service.getGuestPublicWorkerReviews(
        WORKER_PROFILE_1,
        {
          rating: 5,
          serviceId: SERVICE_1,
          sortBy: 'newest',
          page: 1,
          limit: 10,
        },
      );

      expect(result.statusCode).toBe(200);
      expect(result.worker.displayName).toBe('N*** V*** A***');
      expect(result.data).toHaveLength(1);
      expect(result.data[0].serviceId).toBe(SERVICE_1);
      expect(result.data[0].serviceName).toBe('Sửa điện dân dụng');
      expect(result.data[0].reviewer).toEqual({
        displayName: 'Khách hàng ẩn danh',
      });
      expect(result.data[0].comment).not.toContain('0987654321');
      expect((result.data[0] as any).orderId).toBeUndefined();
      expect((result.data[0] as any).customerUserId).toBeUndefined();
      expect(dbMock.workerReview.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            workerUserId: WORKER_USER_1,
            status: 'published',
            rating: 5,
            serviceId: SERVICE_1,
          }),
        }),
      );
    });
  });
});
