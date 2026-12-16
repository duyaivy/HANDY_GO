import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UserTrustPrismaService } from '@app/database';
import { ReviewsAdminService } from './reviews-admin.service.js';
import {
  AdminReviewStatus,
  ModerationReasonType,
} from './reviews.constants.js';
import { ReviewSentimentAnalyzerService } from './sentiment/review-sentiment-analyzer.service.js';

describe.skipIf(!process.env.DATABASE_URL_USER_TRUST)(
  'ReviewsAdminService PostgreSQL concurrent moderation (P1-01)',
  () => {
    let db: UserTrustPrismaService;
    let service: ReviewsAdminService;

    const workerUserId = crypto.randomUUID();
    const customerUserId = crypto.randomUUID();
    const adminUserId = crypto.randomUUID();
    const workerProfileId = crypto.randomUUID();

    const review5Id = crypto.randomUUID();
    const review4Id = crypto.randomUUID();
    const review1Id = crypto.randomUUID();

    const order5Id = crypto.randomUUID();
    const order4Id = crypto.randomUUID();
    const order1Id = crypto.randomUUID();

    beforeAll(async () => {
      db = new UserTrustPrismaService();
      await db.$connect();
      service = new ReviewsAdminService(
        db,
        new ReviewSentimentAnalyzerService(),
      );

      const now = new Date();
      await db.user.createMany({
        data: [
          {
            id: workerUserId,
            fullName: 'Test Worker Concurrent',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          },
          {
            id: customerUserId,
            fullName: 'Test Customer Concurrent',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          },
          {
            id: adminUserId,
            fullName: 'Test Admin Concurrent',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          },
        ],
      });

      await db.workerProfile.create({
        data: {
          id: workerProfileId,
          userId: workerUserId,
          status: 'verified',
          averageRating: 3.33,
          ratingCount: 3,
          createdAt: now,
          updatedAt: now,
        },
      });

      await db.workerReview.createMany({
        data: [
          {
            id: review5Id,
            orderId: order5Id,
            customerUserId,
            workerUserId,
            rating: 5,
            attitudeRating: 'good',
            qualityRating: 'good',
            speedRating: 'good',
            comment: 'Rất tốt',
            status: AdminReviewStatus.PUBLISHED,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: review4Id,
            orderId: order4Id,
            customerUserId,
            workerUserId,
            rating: 4,
            attitudeRating: 'good',
            qualityRating: 'good',
            speedRating: 'good',
            comment: 'Ổn',
            status: AdminReviewStatus.PUBLISHED,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: review1Id,
            orderId: order1Id,
            customerUserId,
            workerUserId,
            rating: 1,
            attitudeRating: 'bad',
            qualityRating: 'bad',
            speedRating: 'bad',
            comment: 'Làm ẩu',
            status: AdminReviewStatus.PUBLISHED,
            createdAt: now,
            updatedAt: now,
          },
        ],
      });
    });

    afterAll(async () => {
      if (!db) return;
      await db.outboxEvent
        .deleteMany({
          where: {
            OR: [
              { payload: { path: ['reviewId'], equals: review4Id } },
              { payload: { path: ['reviewId'], equals: review1Id } },
            ],
          },
        })
        .catch(() => undefined);
      await db.workerReview
        .deleteMany({
          where: { id: { in: [review5Id, review4Id, review1Id] } },
        })
        .catch(() => undefined);
      await db.workerProfile
        .deleteMany({ where: { id: workerProfileId } })
        .catch(() => undefined);
      await db.user
        .deleteMany({
          where: { id: { in: [workerUserId, customerUserId, adminUserId] } },
        })
        .catch(() => undefined);
      await db.$disconnect();
    });

    it('serializes concurrent moderateReview calls for the same worker without lost rating updates', async () => {
      const [resA, resB] = await Promise.all([
        service.moderateReview(adminUserId, review1Id, {
          status: AdminReviewStatus.HIDDEN,
          reasonType: ModerationReasonType.FALSE_NEGATIVE,
          moderationNote: 'Concurrent hide 1-star review',
        }),
        service.moderateReview(adminUserId, review4Id, {
          status: AdminReviewStatus.FLAGGED,
          reasonType: ModerationReasonType.FALSE_POSITIVE,
          moderationNote: 'Concurrent flag 4-star review',
        }),
      ]);

      expect(resA.statusCode).toBe(200);
      expect(resB.statusCode).toBe(200);

      const finalProfile = await db.workerProfile.findUnique({
        where: { id: workerProfileId },
      });

      // Only the 5-star review remains published
      expect(finalProfile?.ratingCount).toBe(1);
      expect(Number(finalProfile?.averageRating)).toBe(5);
    });

    it('deletes stored replay data when its review is deleted', async () => {
      await db.reviewModerationRequest.create({
        data: {
          idempotencyKey: `review-delete-${crypto.randomUUID()}`,
          reviewId: review5Id,
          requestHash: 'a'.repeat(64),
          response: { comment: 'private review content' },
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      await db.workerReview.delete({ where: { id: review5Id } });

      await expect(
        db.reviewModerationRequest.count({ where: { reviewId: review5Id } }),
      ).resolves.toBe(0);
    });
  },
);
