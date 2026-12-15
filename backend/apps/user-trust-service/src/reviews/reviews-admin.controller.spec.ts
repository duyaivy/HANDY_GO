import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewsAdminController } from './reviews-admin.controller.js';
import {
  AdminReviewStatus,
  ModerationReasonType,
  ReviewSentiment,
} from './reviews.constants.js';

describe('ReviewsAdminController', () => {
  let controller: ReviewsAdminController;
  let serviceMock: {
    listReviews: ReturnType<typeof vi.fn>;
    getReviewStats: ReturnType<typeof vi.fn>;
    analyzeReviewText: ReturnType<typeof vi.fn>;
    getReviewDetail: ReturnType<typeof vi.fn>;
    moderateReview: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    serviceMock = {
      listReviews: vi.fn().mockResolvedValue({
        statusCode: 200,
        data: [{ id: 'rev-1', sentiment: ReviewSentiment.NEGATIVE }],
        meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
      }),
      getReviewStats: vi.fn().mockResolvedValue({
        statusCode: 200,
        data: { total: 5 },
      }),
      analyzeReviewText: vi.fn().mockResolvedValue({
        statusCode: 200,
        data: { textSentiment: 'negative', isSuspicious: true },
      }),
      getReviewDetail: vi.fn().mockResolvedValue({
        statusCode: 200,
        data: { id: 'rev-1', status: AdminReviewStatus.PUBLISHED },
      }),
      moderateReview: vi.fn().mockResolvedValue({
        statusCode: 200,
        message: 'Cập nhật trạng thái kiểm duyệt đánh giá thành công',
      }),
    };

    controller = new ReviewsAdminController(serviceMock as any);
  });

  it('listReviews delegates query to service', async () => {
    const query = {
      sentiment: [ReviewSentiment.NEGATIVE],
      page: 1,
      limit: 10,
    };
    const res = await controller.listReviews(query);
    expect(res).toEqual(expect.objectContaining({ statusCode: 200 }));
    expect(serviceMock.listReviews).toHaveBeenCalledWith(query);
  });

  it('getReviewStats delegates to service', async () => {
    const res = await controller.getReviewStats();
    expect(res).toEqual(expect.objectContaining({ statusCode: 200 }));
    expect(serviceMock.getReviewStats).toHaveBeenCalledTimes(1);
  });

  it('analyzeReviewText delegates dto to service', async () => {
    const dto = { rating: 5, comment: 'Làm ẩu quá' };
    const res = await controller.analyzeReviewText(dto);
    expect(res).toEqual(expect.objectContaining({ statusCode: 200 }));
    expect(serviceMock.analyzeReviewText).toHaveBeenCalledWith(dto);
  });

  it('getReviewDetail delegates id to service', async () => {
    const res = await controller.getReviewDetail('rev-1');
    expect(res).toEqual(expect.objectContaining({ statusCode: 200 }));
    expect(serviceMock.getReviewDetail).toHaveBeenCalledWith('rev-1');
  });

  it('moderateReview delegates adminUserId, reviewId, dto, and idempotency key to service', async () => {
    const adminUser = { userId: 'admin-1' } as any;
    const dto = {
      status: AdminReviewStatus.HIDDEN,
      reasonType: ModerationReasonType.FALSE_POSITIVE,
      moderationNote: 'Đánh giá 5 sao sai sự thật (seeding)',
    };

    const res = await controller.moderateReview(
      adminUser,
      'rev-1',
      dto,
      'moderate-review-1',
    );
    expect(res).toEqual(expect.objectContaining({ statusCode: 200 }));
    expect(serviceMock.moderateReview).toHaveBeenCalledWith(
      'admin-1',
      'rev-1',
      dto,
      'moderate-review-1',
    );
  });
});
