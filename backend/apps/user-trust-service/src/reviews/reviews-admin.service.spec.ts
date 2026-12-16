import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewsAdminService } from './reviews-admin.service.js';
import { ReviewSentimentAnalyzerService } from './sentiment/review-sentiment-analyzer.service.js';
import {
  AdminReviewSortBy,
  AdminReviewStatus,
  ModerationReasonType,
  REVIEW_MODERATION_IDEMPOTENCY_TTL_MS,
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
    serviceId: '55555555-5555-4555-8555-555555555555',
    serviceName: 'Sửa chữa điện',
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
    customer: {
      id: '33333333-3333-4333-8333-333333333333',
      fullName: 'Khách A',
      avatarUrl: null,
    },
    worker: {
      id: '44444444-4444-4444-8444-444444444444',
      fullName: 'Thợ B',
      avatarUrl: null,
    },
    moderator: null,
    media: [],
  };

  beforeEach(() => {
    txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'wp-1' }]),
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
      reviewModerationRequest: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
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
      reviewModerationRequest: {
        findUnique: vi.fn().mockResolvedValue(null),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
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
      sentiment: [ReviewSentiment.NEGATIVE],
      status: [AdminReviewStatus.PUBLISHED],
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
          rating: { in: [1, 2] },
          OR: expect.any(Array),
        }),
        orderBy: [{ rating: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('listReviews rejects contradictory rating + sentiment/range filters with 400 (P3-01)', async () => {
    await expect(
      service.listReviews({
        rating: [5],
        sentiment: [ReviewSentiment.NEGATIVE],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.listReviews({
        sentiment: [ReviewSentiment.POSITIVE],
        maxRating: 2,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('listReviews intersects compatible filters and uses id tie-breaker on all sort modes (P3-01, P3-03)', async () => {
    await service.listReviews({
      rating: [5],
      sentiment: [ReviewSentiment.POSITIVE],
      sortBy: AdminReviewSortBy.OLDEST,
    });
    expect(dbMock.workerReview.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ rating: 5 }),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );

    await service.listReviews({ sortBy: AdminReviewSortBy.HIGHEST_RATING });
    expect(dbMock.workerReview.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ rating: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      }),
    );

    await service.listReviews({ sortBy: AdminReviewSortBy.NEWEST });
    expect(dbMock.workerReview.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('listReviews throws BadRequestException when minRating > maxRating', async () => {
    await expect(
      service.listReviews({ minRating: 4, maxRating: 2 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('combines multi-select filters with OR inside each filter and AND across filters', async () => {
    await service.listReviews({
      serviceId: [
        '55555555-5555-4555-8555-555555555555',
        '66666666-6666-4666-8666-666666666666',
      ],
      rating: [1, 5],
      sentiment: [ReviewSentiment.NEGATIVE, ReviewSentiment.POSITIVE],
      status: [AdminReviewStatus.PUBLISHED, AdminReviewStatus.FLAGGED],
      workerUserId: '44444444-4444-4444-8444-444444444444',
      customerUserId: '33333333-3333-4333-8333-333333333333',
    });

    expect(dbMock.workerReview.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          serviceId: {
            in: [
              '55555555-5555-4555-8555-555555555555',
              '66666666-6666-4666-8666-666666666666',
            ],
          },
          rating: { in: [1, 5] },
          status: {
            in: [AdminReviewStatus.PUBLISHED, AdminReviewStatus.FLAGGED],
          },
          workerUserId: '44444444-4444-4444-8444-444444444444',
          customerUserId: '33333333-3333-4333-8333-333333333333',
        }),
      }),
    );
  });

  it('returns service ID and name in review list items', async () => {
    const result = await service.listReviews({});

    expect(result.data[0]).toEqual(
      expect.objectContaining({
        serviceId: sampleReview.serviceId,
        serviceName: sampleReview.serviceName,
      }),
    );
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

  it('getReviewDetail includes service ID and name', async () => {
    const result = await service.getReviewDetail(sampleReview.id);

    expect(result.data).toEqual(
      expect.objectContaining({
        serviceId: sampleReview.serviceId,
        serviceName: sampleReview.serviceName,
      }),
    );
  });

  it('moderateReview hides false positive review, locks worker_profiles FOR UPDATE first, recalculates rating, and emits outbox event (P1-01)', async () => {
    const callOrder: string[] = [];
    txMock.$queryRaw.mockImplementation(async () => {
      callOrder.push('lockWorkerProfile');
      return [{ id: 'wp-1' }];
    });
    txMock.workerReview.findUnique
      .mockResolvedValueOnce({
        id: sampleReview.id,
        workerUserId: sampleReview.workerUserId,
      })
      .mockResolvedValueOnce({
        ...sampleReview,
        status: AdminReviewStatus.FLAGGED,
      });
    txMock.workerReview.update.mockImplementation(async (args: any) => {
      callOrder.push('updateReview');
      return {
        ...sampleReview,
        ...args.data,
        moderator: { id: 'admin-1', fullName: 'Admin', avatarUrl: null },
      };
    });
    txMock.workerReview.aggregate.mockImplementation(async () => {
      callOrder.push('aggregateReviews');
      return { _avg: { rating: 4.0 }, _count: { rating: 2 } };
    });

    const res = await service.moderateReview('admin-1', sampleReview.id, {
      status: AdminReviewStatus.HIDDEN,
      reasonType: ModerationReasonType.FALSE_POSITIVE,
      moderationNote: 'Seeding 5 sao sai sự thật',
    });

    expect(callOrder).toEqual([
      'lockWorkerProfile',
      'updateReview',
      'aggregateReviews',
    ]);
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
          previousStatus: AdminReviewStatus.FLAGGED,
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

  it('moderateReview with Idempotency-Key throws NotFoundException before creating ledger when review is missing', async () => {
    txMock.workerReview.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.moderateReview(
        'admin-1',
        '99999999-9999-4999-8999-999999999999',
        {
          status: AdminReviewStatus.HIDDEN,
          moderationNote: 'Đánh giá không còn tồn tại',
        },
        'missing-review-key',
      ),
    ).rejects.toThrow(NotFoundException);
    expect(txMock.reviewModerationRequest.create).not.toHaveBeenCalled();
  });

  it('moderateReview with Idempotency-Key maps concurrent P2003 FK race to NotFoundException', async () => {
    dbMock.$transaction.mockRejectedValueOnce({ code: 'P2003' });
    await expect(
      service.moderateReview(
        'admin-1',
        '99999999-9999-4999-8999-999999999999',
        {
          status: AdminReviewStatus.HIDDEN,
          moderationNote: 'Đánh giá vừa bị xóa đồng thời',
        },
        'fk-race-key',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('replays the stored response without repeating moderation side effects for the same key', async () => {
    const dto = {
      status: AdminReviewStatus.HIDDEN,
      reasonType: ModerationReasonType.FALSE_POSITIVE,
      moderationNote: 'Seeding 5 sao sai sự thật',
    };
    const firstResponse = await service.moderateReview(
      'admin-1',
      sampleReview.id,
      dto,
      'retry-key-1',
    );
    const storedRequest =
      txMock.reviewModerationRequest.create.mock.calls[0][0].data;
    expect(storedRequest).toMatchObject({
      idempotencyKey: 'retry-key-1',
      reviewId: sampleReview.id,
      expiresAt: expect.any(Date),
    });
    expect(storedRequest.expiresAt.getTime()).toBeGreaterThanOrEqual(
      Date.now() + REVIEW_MODERATION_IDEMPOTENCY_TTL_MS - 1000,
    );
    expect(txMock.reviewModerationRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { idempotencyKey: 'retry-key-1' },
        data: {
          response: JSON.parse(JSON.stringify(firstResponse)),
        },
      }),
    );
    txMock.reviewModerationRequest.findUnique.mockResolvedValue({
      ...storedRequest,
      expiresAt: new Date(Date.now() + REVIEW_MODERATION_IDEMPOTENCY_TTL_MS),
      response: JSON.parse(JSON.stringify(firstResponse)),
    });
    txMock.workerReview.update.mockClear();
    txMock.outboxEvent.create.mockClear();

    const replay = await service.moderateReview(
      'admin-1',
      sampleReview.id,
      dto,
      'retry-key-1',
    );

    expect(replay).toEqual(JSON.parse(JSON.stringify(firstResponse)));
    expect(txMock.workerReview.update).not.toHaveBeenCalled();
    expect(txMock.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('does not replay a response after the 24-hour idempotency window expires', async () => {
    txMock.reviewModerationRequest.findUnique.mockResolvedValueOnce({
      requestHash: 'expired-hash',
      expiresAt: new Date(Date.now() - 1),
      response: { previous: true },
    });

    await service.moderateReview(
      'admin-1',
      sampleReview.id,
      { status: AdminReviewStatus.HIDDEN },
      'expired-key',
    );

    expect(txMock.reviewModerationRequest.deleteMany).toHaveBeenCalledWith({
      where: {
        idempotencyKey: 'expired-key',
        expiresAt: { lte: expect.any(Date) },
      },
    });
    expect(txMock.reviewModerationRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        idempotencyKey: 'expired-key',
        expiresAt: expect.any(Date),
      }),
    });
    expect(txMock.workerReview.update).toHaveBeenCalledTimes(1);
    expect(txMock.outboxEvent.create).toHaveBeenCalledTimes(1);
  });

  it('deletes only expired replay records during cleanup', async () => {
    dbMock.reviewModerationRequest.deleteMany.mockResolvedValueOnce({
      count: 3,
    });

    await expect(
      service.cleanupExpiredModerationRequests(
        new Date('2026-12-17T00:00:00Z'),
      ),
    ).resolves.toBe(3);

    expect(dbMock.reviewModerationRequest.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: new Date('2026-12-17T00:00:00Z') } },
    });
  });

  it('rejects reusing a key for another moderation request', async () => {
    const dto = {
      status: AdminReviewStatus.HIDDEN,
      moderationNote: 'Ẩn đánh giá',
    };
    const firstResponse = await service.moderateReview(
      'admin-1',
      sampleReview.id,
      dto,
      'retry-key-2',
    );
    const storedRequest =
      txMock.reviewModerationRequest.create.mock.calls[0][0].data;
    txMock.reviewModerationRequest.findUnique.mockResolvedValue({
      ...storedRequest,
      response: JSON.parse(JSON.stringify(firstResponse)),
    });

    await expect(
      service.moderateReview('admin-2', sampleReview.id, dto, 'retry-key-2'),
    ).rejects.toThrow(ConflictException);
  });

  it('replays the committed result when a concurrent request loses the idempotency-key race', async () => {
    const dto = {
      status: AdminReviewStatus.HIDDEN,
      moderationNote: 'Ẩn đánh giá',
    };
    const response = await service.moderateReview(
      'admin-1',
      sampleReview.id,
      dto,
      'retry-key-race',
    );
    const storedRequest =
      txMock.reviewModerationRequest.create.mock.calls[0][0].data;
    dbMock.$transaction.mockRejectedValueOnce({ code: 'P2002' });
    dbMock.reviewModerationRequest.findUnique.mockResolvedValueOnce({
      ...storedRequest,
      response,
    });

    const result = await service.moderateReview(
      'admin-1',
      sampleReview.id,
      dto,
      'retry-key-race',
    );

    expect(result).toEqual(response);
  });

  it('rejects empty or oversized idempotency keys', async () => {
    await expect(
      service.moderateReview(
        'admin-1',
        sampleReview.id,
        { status: AdminReviewStatus.HIDDEN },
        '   ',
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.moderateReview(
        'admin-1',
        sampleReview.id,
        { status: AdminReviewStatus.HIDDEN },
        'k'.repeat(129),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
