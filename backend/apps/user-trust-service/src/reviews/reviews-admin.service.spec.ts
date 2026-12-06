import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewsAdminService } from './reviews-admin.service.js';
import { ReviewSentimentAnalyzerService } from './sentiment/review-sentiment-analyzer.service.js';
import {
  AdminReviewSortBy,
  AdminReviewStatus,
  ModerationReasonType,
  REVIEW_MODERATED_EVENT_TYPE,
  ReviewSentiment,
} from './reviews.constants.js';

describe('ReviewsAdminService', () => {
  let service: ReviewsAdminService;
  let dbMock: any;
  let txMock: any;

  const sampleReview = {
    id: '11111111-1111-4111-8111-111111111111',
    orderId: '22222222-2222-4222-8222-222222222222',
    customerUserId: '33333333-3333-4333-8333-333333333333',
    workerUserId: '44444444-4444-4444-8444-444444444444',
    rating: 5,
    attitudeRating: 'good',
    qualityRating: 'good',
    speedRating: 'good',
    comment: 'Tuyệt vời lắm luôn',
    status: AdminReviewStatus.PUBLISHED,
    isEdited: false,
    editedAt: null,
    moderatedByUserId: null,
    moderationNote: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
    customer: { id: '33333333-3333-4333-8333-333333333333', fullName: 'Khách A', avatarUrl: null },
    worker: { id: '44444444-4444-4444-8444-444444444444', fullName: 'Thợ B', avatarUrl: null },
    moderator: null,
    media: [],
  };

  beforeEach(() => {
    txMock = {
      workerReview: {
        findUnique: vi.fn().mockResolvedValue(sampleReview),
        update: vi.fn().mockResolvedValue({
          ...sampleReview,
          status: AdminReviewStatus.HIDDEN,
          moderatedByUserId: 'admin-1',
          moderationNote: '[false_positive] Seeding 5 sao sai sự thật',
          moderator: { id: 'admin-1', fullName: 'Admin', avatarUrl: null },
        }),
        aggregate: vi.fn().mockResolvedValue({
          _avg: { rating: 4.0 },
          _count: { rating: 2 },
        }),
      },
      workerProfile: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      outboxEvent: {
        create: vi.fn().mockResolvedValue({ id: 'evt-1' }),
      },
    };

    dbMock = {
      workerReview: {
        findMany: vi.fn().mockResolvedValue([sampleReview]),
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn().mockResolvedValue({
          ...sampleReview,
          worker: {
            ...sampleReview.worker,
            status: 'active',
            workerProfile: {
              id: 'wp-1',
              status: 'verified',
              averageRating: 4.5,
              ratingCount: 3,
            },
          },
        }),
        groupBy: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(txMock)),
    };

    service = new ReviewsAdminService(
      dbMock,
      new ReviewSentimentAnalyzerService(),
    );
  });

  it('listReviews filters negative reviews (rating <= 2) and returns pagination metadata', async () => {
    const res = await service.listReviews({
      sentiment: ReviewSentiment.NEGATIVE,
      status: AdminReviewStatus.PUBLISHED,
      search: 'làm ẩu',
      sortBy: AdminReviewSortBy.LOWEST_RATING,
      page: 1,
      limit: 10,
    });

    expect(res.statusCode).toBe(200);
    expect(res.meta).toEqual({ total: 1, page: 1, limit: 10, totalPages: 1 });
    expect(dbMock.workerReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: AdminReviewStatus.PUBLISHED,
          rating: { lte: 2 },
          OR: expect.any(Array),
        }),
        orderBy: [{ rating: 'asc' }, { createdAt: 'desc' }],
      }),
    );
  });

  it('listReviews throws BadRequestException when minRating > maxRating', async () => {
    await expect(
      service.listReviews({ minRating: 4, maxRating: 2 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('getReviewStats aggregates status, sentiment, and rating distribution', async () => {
    dbMock.workerReview.groupBy
      .mockResolvedValueOnce([
        { status: AdminReviewStatus.PUBLISHED, _count: { id: 8 } },
        { status: AdminReviewStatus.HIDDEN, _count: { id: 2 } },
        { status: AdminReviewStatus.FLAGGED, _count: { id: 1 } },
      ])
      .mockResolvedValueOnce([
        { rating: 1, _count: { id: 2 } },
        { rating: 3, _count: { id: 1 } },
        { rating: 5, _count: { id: 8 } },
      ]);
    dbMock.workerReview.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(3);

    const res = await service.getReviewStats();

    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({
      total: 11,
      byStatus: {
        published: 8,
        hidden: 2,
        flagged: 1,
        removed: 0,
      },
      bySentiment: {
        negative: 2,
        neutral: 1,
        positive: 8,
      },
      ratingDistribution: { 1: 2, 2: 0, 3: 1, 4: 0, 5: 8 },
      editedCount: 1,
      withMediaCount: 4,
      moderatedCount: 3,
    });
  });

  it('getReviewDetail throws NotFoundException when review does not exist', async () => {
    dbMock.workerReview.findUnique.mockResolvedValueOnce(null);
    await expect(service.getReviewDetail('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('moderateReview hides false positive review, recalculates worker rating, and emits outbox event', async () => {
    const res = await service.moderateReview('admin-1', sampleReview.id, {
      status: AdminReviewStatus.HIDDEN,
      reasonType: ModerationReasonType.FALSE_POSITIVE,
      moderationNote: 'Seeding 5 sao sai sự thật',
    });

    expect(res.statusCode).toBe(200);
    expect(res.workerStats).toEqual({ averageRating: 4, ratingCount: 2 });
    expect(txMock.workerReview.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: sampleReview.id },
        data: {
          status: AdminReviewStatus.HIDDEN,
          moderatedByUserId: 'admin-1',
          moderationNote: '[false_positive] Seeding 5 sao sai sự thật',
        },
      }),
    );
    expect(txMock.workerReview.aggregate).toHaveBeenCalledWith({
      where: {
        workerUserId: sampleReview.workerUserId,
        status: AdminReviewStatus.PUBLISHED,
      },
      _avg: { rating: true },
      _count: { rating: true },
    });
    expect(txMock.workerProfile.updateMany).toHaveBeenCalledWith({
      where: { userId: sampleReview.workerUserId },
      data: expect.objectContaining({ ratingCount: 2 }),
    });
    expect(txMock.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: REVIEW_MODERATED_EVENT_TYPE,
        payload: expect.objectContaining({
          reviewId: sampleReview.id,
          previousStatus: AdminReviewStatus.PUBLISHED,
          newStatus: AdminReviewStatus.HIDDEN,
          reasonType: ModerationReasonType.FALSE_POSITIVE,
          moderatedByUserId: 'admin-1',
        }),
      }),
    });
  });

  it('moderateReview throws NotFoundException if review is missing', async () => {
    txMock.workerReview.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.moderateReview('admin-1', 'missing-id', {
        status: AdminReviewStatus.REMOVED,
        moderationNote: 'Đánh giá tiêu cực sai sự thật',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});

