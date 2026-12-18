import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/user-trust-client';
import { UserTrustPrismaService } from '@app/database';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CatalogClient } from '../src/clients/catalog.client.js';
import { PublicWorkersService } from '../src/public/public-workers.service.js';
import type { PublicReviewSortBy } from '../src/public/dto/list-public-worker-reviews.dto.js';

describe.skipIf(!process.env.DATABASE_URL_USER_TRUST)(
  'Public service reviews with PostgreSQL',
  () => {
    let db: UserTrustPrismaService;
    let service: PublicWorkersService;
    const serviceId = randomUUID();
    const otherServiceId = randomUUID();
    const emptyServiceId = randomUUID();
    const reviewerId = randomUUID();
    const createdAt = new Date('2026-12-18T08:30:00Z');
    const earlier = new Date('2026-12-17T08:30:00Z');
    const reviewIdPrefix = randomUUID().slice(0, -3);
    const reviewId = (n: number) =>
      `${reviewIdPrefix}${String(n).padStart(3, '0')}`;
    const workerName = 'Nguyễn Văn An';
    const reviewerName = 'Trần Thị Khách';
    const privateAddress = '123 Nguyễn Trãi, Quận 1';
    const unsafeComment = `${reviewerName} hẹn ${workerName} tại ${privateAddress}. 0901234567, sample@example.test`;
    const unapprovedUrl = 'https://example.test/private-attachment';
    const stats = {
      averageRating: 3.33,
      ratingCount: 6,
      ratingDistribution: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 2 },
      commentCount: 2,
      mediaCount: 0,
    };
    const workerUserIds = Array.from({ length: 7 }, () => randomUUID());
    const workerProfileIds = workerUserIds.map(() => randomUUID());

    beforeAll(async () => {
      db = new UserTrustPrismaService();
      service = new PublicWorkersService(db, {
        getService: vi.fn(async (id: string) => ({
          id,
          name: 'Vệ sinh máy lạnh',
        })),
      } as unknown as CatalogClient);

      await db.user.create({
        data: {
          id: reviewerId,
          fullName: reviewerName,
          createdAt,
          updatedAt: createdAt,
        },
      });
      for (const [index, id] of workerUserIds.entries()) {
        await db.user.create({
          data: {
            id,
            fullName: workerName,
            status: index === 2 ? 'suspended' : 'active',
            createdAt,
            updatedAt: createdAt,
            workerProfile: {
              create: {
                id: workerProfileIds[index],
                status: index === 3 ? 'suspended' : 'verified',
                createdAt,
                updatedAt: createdAt,
                serviceOfferings: {
                  // Eligible workers currently advertise a different service.
                  create: {
                    id: randomUUID(),
                    serviceId: otherServiceId,
                    isActive: index !== 6,
                    createdAt,
                    updatedAt: createdAt,
                  },
                },
                kycCases: {
                  create: Array.from({ length: index === 0 ? 2 : 1 }, () => ({
                    id: randomUUID(),
                    idDocumentType: 'cccd',
                    documentFrontRef: 'private-identity-document',
                    selfieRef: 'private-selfie',
                    status: index === 4 ? 'rejected' : 'approved',
                    createdAt,
                    updatedAt: createdAt,
                  })),
                },
                serviceRegistrations: {
                  create: {
                    categoryIds: [],
                    services: [],
                    serviceArea: {},
                    evidenceFiles: [],
                    status: index === 5 ? 'pending' : 'approved',
                  },
                },
              },
            },
          },
        });
      }

      const defaultReview = {
        serviceId,
        customerUserId: reviewerId,
        workerUserId: workerUserIds[0],
        attitudeRating: 'good',
        qualityRating: 'good',
        speedRating: 'good',
        createdAt,
      };
      const fixtures: Partial<Prisma.WorkerReviewCreateManyInput>[] = [
        { rating: 5, comment: 'Rất hài lòng' },
        {
          rating: 5,
          workerUserId: workerUserIds[1],
          comment: unsafeComment,
          isEdited: true,
          editedAt: createdAt,
        },
        { rating: 4, comment: '', createdAt: earlier },
        {
          rating: 3,
          comment: ' \t\n',
          createdAt: new Date('2026-12-19T08:30:00Z'),
        },
        { rating: 2, comment: 'Chưa hài lòng', createdAt: earlier },
        { rating: 1, comment: null, createdAt: earlier },
        { rating: 5, serviceId: otherServiceId },
        { rating: 5, serviceId: null },
        { rating: 5, status: 'hidden' },
        { rating: 5, status: 'flagged' },
        { rating: 5, status: 'removed' },
        { rating: 0 },
        ...workerUserIds
          .slice(2)
          .map((workerUserId) => ({ rating: 5, workerUserId })),
      ];
      await db.workerReview.createMany({
        data: fixtures.map((fixture, index) => ({
          rating: 5,
          ...defaultReview,
          ...fixture,
          id: reviewId(index + 1),
          orderId: randomUUID(),
        })),
      });
      await db.reviewMedia.createMany({
        data: ['image', 'video'].map((mediaType) => ({
          reviewId: reviewId(1),
          mediaType,
          mediaUrl: unapprovedUrl,
          thumbnailUrl: `${unapprovedUrl}/thumbnail`,
        })),
      });
    }, 15_000);

    afterAll(async () => {
      if (!db) return;
      try {
        await db.workerReview.deleteMany({
          where: { customerUserId: reviewerId },
        });
        await db.kycCase.deleteMany({
          where: { workerProfileId: { in: workerProfileIds } },
        });
        await db.workerServiceOffering.deleteMany({
          where: { workerProfileId: { in: workerProfileIds } },
        });
        await db.workerProfile.deleteMany({
          where: { id: { in: workerProfileIds } },
        });
        await db.user.deleteMany({
          where: { id: { in: [reviewerId, ...workerUserIds] } },
        });
      } finally {
        await db.$disconnect();
      }
    });

    it('aggregates published reviews across eligible workers and exposes only public fields', async () => {
      const result = await service.listPublicReviewsByService(serviceId, {});

      expect(result.stats).toEqual(stats);
      expect(result.data.map((review) => review.id)).toEqual(
        [4, 1, 2, 3, 5, 6].map(reviewId),
      );
      expect(new Set(result.data.map((review) => review.worker.id))).toEqual(
        new Set(workerProfileIds.slice(0, 2)),
      );
      expect(result.data.find((review) => review.id === reviewId(1))).toEqual({
        id: reviewId(1),
        serviceId,
        serviceName: 'Vệ sinh máy lạnh',
        rating: 5,
        attitudeRating: 'good',
        qualityRating: 'good',
        speedRating: 'good',
        comment: 'Rất hài lòng',
        worker: {
          id: workerProfileIds[0],
          displayName: 'N*** V*** A***',
          isVerified: true,
        },
        reviewer: { displayName: 'Khách hàng ẩn danh' },
        media: [],
        isEdited: false,
        editedAt: null,
        createdAt,
      });
      expect(
        result.data.find((review) => review.id === reviewId(2)),
      ).toMatchObject({
        comment: null,
        isEdited: true,
        editedAt: createdAt,
      });
      const serialized = JSON.stringify(result);
      for (const secret of [
        workerName,
        reviewerName,
        reviewerId,
        workerUserIds[0],
        privateAddress,
        '0901234567',
        'sample@example.test',
        unapprovedUrl,
        'private-identity-document',
        'private-selfie',
      ]) {
        expect(serialized).not.toContain(secret);
      }
    });

    it.each([1, 2, 3, 4, 5])(
      'filters %i-star reviews with unchanged statistics',
      async (rating) => {
        const result = await service.listPublicReviewsByService(serviceId, {
          rating,
        });

        expect(result.data.map((review) => review.rating)).toEqual(
          Array(rating === 5 ? 2 : 1).fill(rating),
        );
        expect(result.stats).toEqual(stats);
        expect(result.pagination.total).toBe(result.data.length);
      },
    );

    it('combines rating, comment and media filters and counts only public content', async () => {
      const cases = [
        { query: { hasComment: true }, ids: [1, 5] },
        { query: { hasComment: false }, ids: [4, 2, 3, 6] },
        { query: { hasMedia: false }, ids: [4, 1, 2, 3, 5, 6] },
        { query: { hasMedia: true }, ids: [] },
        { query: { rating: 5, hasComment: true, hasMedia: false }, ids: [1] },
        { query: { rating: 5, hasComment: false, hasMedia: false }, ids: [2] },
        { query: { rating: 1, hasComment: true }, ids: [] },
      ];
      for (const { query, ids } of cases) {
        const result = await service.listPublicReviewsByService(
          serviceId,
          query,
        );
        expect(result.data.map((review) => review.id)).toEqual(
          ids.map(reviewId),
        );
        expect(result.pagination.total).toBe(ids.length);
        expect(result.stats).toEqual(stats);
      }
    });

    it.each<{ sortBy: PublicReviewSortBy; ids: number[] }>([
      { sortBy: 'newest', ids: [4, 1, 2, 3, 5, 6] },
      { sortBy: 'oldest', ids: [3, 5, 6, 1, 2, 4] },
      { sortBy: 'highest_rating', ids: [1, 2, 3, 4, 5, 6] },
      { sortBy: 'lowest_rating', ids: [6, 5, 4, 3, 1, 2] },
    ])(
      'paginates $sortBy with stable ordering for ties',
      async ({ sortBy, ids }) => {
        for (const page of [1, 2, 3, 4, 5, 6, 7]) {
          const result = await service.listPublicReviewsByService(serviceId, {
            page,
            limit: 1,
            sortBy,
          });
          expect(result.data.map((review) => review.id)).toEqual(
            ids.slice(page - 1, page).map(reviewId),
          );
          expect(result.stats).toEqual(stats);
          expect(result.pagination).toEqual({
            page,
            limit: 1,
            total: 6,
            totalPages: 6,
          });
        }
      },
    );

    it('returns zero statistics and pagination for an active service without reviews', async () => {
      const result = await service.listPublicReviewsByService(emptyServiceId, {
        page: 2,
      });

      expect(result).toMatchObject({
        data: [],
        stats: {
          averageRating: 0,
          ratingCount: 0,
          ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          commentCount: 0,
          mediaCount: 0,
        },
        pagination: { page: 2, limit: 10, total: 0, totalPages: 0 },
      });
    });
  },
);
