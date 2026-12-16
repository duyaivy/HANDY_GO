import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  InternalServerErrorException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/user-trust-client';
import { UserTrustPrismaService } from '@app/database';
import { AnalyzeReviewDto } from './dto/analyze-review.dto.js';
import { ListAdminReviewsDto } from './dto/list-admin-reviews.dto.js';
import { ModerateReviewDto } from './dto/moderate-review.dto.js';
import { ReviewSentimentAnalyzerService } from './sentiment/review-sentiment-analyzer.service.js';
import {
  ADMIN_REVIEWS_DEFAULT_LIMIT,
  ADMIN_REVIEWS_DEFAULT_PAGE,
  ADMIN_REVIEWS_MAX_LIMIT,
  AdminReviewSortBy,
  AdminReviewStatus,
  MAX_RATING_STAR,
  MIN_RATING_STAR,
  NEGATIVE_MAX_RATING,
  NEUTRAL_RATING,
  POSITIVE_MIN_RATING,
  REVIEW_MODERATION_IDEMPOTENCY_CLEANUP_INTERVAL_MS,
  REVIEW_MODERATION_IDEMPOTENCY_TTL_MS,
  REVIEW_MODERATED_EVENT_TYPE,
  ReviewSentiment,
} from './reviews.constants.js';

@Injectable()
export class ReviewsAdminService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReviewsAdminService.name);
  private cleanupTimer: NodeJS.Timeout | null = null;
  private isCleaningExpiredRequests = false;

  constructor(
    private readonly db: UserTrustPrismaService,
    private readonly sentimentAnalyzer: ReviewSentimentAnalyzerService,
  ) {}

  onModuleInit(): void {
    void this.cleanupExpiredModerationRequests().catch((error: unknown) => {
      this.logger.error(
        'Initial cleanup of expired review moderation requests failed',
        error instanceof Error ? error.stack : undefined,
      );
    });
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpiredModerationRequests().catch((error: unknown) => {
        this.logger.error(
          'Cleanup of expired review moderation requests failed',
          error instanceof Error ? error.stack : undefined,
        );
      });
    }, REVIEW_MODERATION_IDEMPOTENCY_CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  async cleanupExpiredModerationRequests(now = new Date()): Promise<number> {
    if (this.isCleaningExpiredRequests) return 0;
    this.isCleaningExpiredRequests = true;
    try {
      const result = await this.db.reviewModerationRequest.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      if (result.count > 0) {
        this.logger.log(
          `Deleted ${result.count} expired review moderation idempotency records`,
        );
      }
      return result.count;
    } finally {
      this.isCleaningExpiredRequests = false;
    }
  }

  /**
   * Phân tích cảm xúc câu chữ (rule-based) cho một cặp rating + comment bất kỳ.
   */
  analyzeReviewText(dto: AnalyzeReviewDto) {
    return {
      statusCode: HttpStatus.OK,
      data: this.sentimentAnalyzer.analyzeReview({
        rating: dto.rating,
        comment: dto.comment,
      }),
    };
  }

  /**
   * Lấy danh sách đánh giá dành cho Admin với bộ lọc cảm xúc (tiêu cực/tích cực), trạng thái và tìm kiếm.
   */
  async listReviews(query: ListAdminReviewsDto) {
    if (
      query.minRating !== undefined &&
      query.maxRating !== undefined &&
      query.minRating > query.maxRating
    ) {
      throw new BadRequestException('minRating không được lớn hơn maxRating');
    }

    const page = Math.max(
      ADMIN_REVIEWS_DEFAULT_PAGE,
      Number(query.page) || ADMIN_REVIEWS_DEFAULT_PAGE,
    );
    const limit = Math.max(
      1,
      Math.min(
        ADMIN_REVIEWS_MAX_LIMIT,
        Number(query.limit) || ADMIN_REVIEWS_DEFAULT_LIMIT,
      ),
    );
    const skip = (page - 1) * limit;

    const where = this.buildWhereClause(query);
    const orderBy = this.buildOrderBy(query.sortBy);

    const [reviews, total] = await Promise.all([
      this.db.workerReview.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          media: { orderBy: { createdAt: 'asc' } },
          customer: {
            select: { id: true, fullName: true, avatarUrl: true },
          },
          worker: {
            select: { id: true, fullName: true, avatarUrl: true },
          },
          moderator: {
            select: { id: true, fullName: true, avatarUrl: true },
          },
        },
      }),
      this.db.workerReview.count({ where }),
    ]);

    return {
      statusCode: HttpStatus.OK,
      data: reviews.map((review) => this.mapReviewItem(review)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Thống kê tổng quan đánh giá cho dashboard Admin (theo trạng thái, nhóm cảm xúc, số sao).
   */
  async getReviewStats() {
    const [
      statusGroups,
      ratingGroups,
      editedCount,
      withMediaCount,
      moderatedCount,
    ] = await Promise.all([
      this.db.workerReview.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      this.db.workerReview.groupBy({
        by: ['rating'],
        _count: { id: true },
      }),
      this.db.workerReview.count({ where: { isEdited: true } }),
      this.db.workerReview.count({ where: { media: { some: {} } } }),
      this.db.workerReview.count({
        where: { moderatedByUserId: { not: null } },
      }),
    ]);

    const byStatus: Record<AdminReviewStatus, number> = {
      [AdminReviewStatus.PUBLISHED]: 0,
      [AdminReviewStatus.HIDDEN]: 0,
      [AdminReviewStatus.FLAGGED]: 0,
      [AdminReviewStatus.REMOVED]: 0,
    };

    let total = 0;
    for (const group of statusGroups) {
      const count = group._count?.id ?? 0;
      if (group.status in byStatus) {
        byStatus[group.status as AdminReviewStatus] = count;
      }
      total += count;
    }

    const ratingDistribution: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    const bySentiment: Record<ReviewSentiment, number> = {
      [ReviewSentiment.NEGATIVE]: 0,
      [ReviewSentiment.NEUTRAL]: 0,
      [ReviewSentiment.POSITIVE]: 0,
    };

    for (const group of ratingGroups) {
      const count = group._count?.id ?? 0;
      if (group.rating >= MIN_RATING_STAR && group.rating <= MAX_RATING_STAR) {
        ratingDistribution[group.rating] = count;
      }
      const sentiment = this.resolveSentiment(group.rating);
      bySentiment[sentiment] += count;
    }

    return {
      statusCode: HttpStatus.OK,
      data: {
        total,
        byStatus,
        bySentiment,
        ratingDistribution,
        editedCount,
        withMediaCount,
        moderatedCount,
      },
    };
  }

  /**
   * Lấy chi tiết một đánh giá (bao gồm mọi trạng thái) để Admin kiểm duyệt.
   */
  async getReviewDetail(reviewId: string) {
    const review = await this.db.workerReview.findUnique({
      where: { id: reviewId },
      include: {
        media: { orderBy: { createdAt: 'asc' } },
        customer: {
          select: { id: true, fullName: true, avatarUrl: true, status: true },
        },
        worker: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
            status: true,
            workerProfile: {
              select: {
                id: true,
                status: true,
                averageRating: true,
                ratingCount: true,
              },
            },
          },
        },
        moderator: {
          select: { id: true, fullName: true, avatarUrl: true },
        },
      },
    });

    if (!review) {
      throw new NotFoundException('Không tìm thấy đánh giá');
    }

    return {
      statusCode: HttpStatus.OK,
      data: {
        ...this.mapReviewItem(review),
        workerProfile: review.worker?.workerProfile
          ? {
              id: review.worker.workerProfile.id,
              status: review.worker.workerProfile.status,
              averageRating: Number(review.worker.workerProfile.averageRating),
              ratingCount: review.worker.workerProfile.ratingCount,
            }
          : null,
      },
    };
  }

  /**
   * Admin kiểm duyệt đánh giá (ẩn/cắm cờ/gỡ bỏ đánh giá tiêu cực hoặc tích cực sai sự thật, hoặc khôi phục published)
   * và tự động tính lại điểm đánh giá trung bình của thợ.
   */
  async moderateReview(
    adminUserId: string,
    reviewId: string,
    dto: ModerateReviewDto,
    idempotencyKeyHeader?: string,
  ) {
    const now = new Date();
    const formattedNote = this.formatModerationNote(dto);
    const idempotencyKey = this.normalizeIdempotencyKey(idempotencyKeyHeader);
    const requestHash = idempotencyKey
      ? createHash('sha256')
          .update(
            JSON.stringify([
              adminUserId,
              reviewId,
              dto.status,
              dto.reasonType ?? null,
              formattedNote,
            ]),
          )
          .digest('hex')
      : null;

    try {
      return await this.db.$transaction(async (tx) => {
        if (idempotencyKey && requestHash) {
          const previousRequest = await tx.reviewModerationRequest.findUnique({
            where: { idempotencyKey },
          });
          if (previousRequest && previousRequest.expiresAt > now) {
            return this.replayModerationRequest(previousRequest, requestHash);
          }
          if (previousRequest) {
            await tx.reviewModerationRequest.deleteMany({
              where: {
                idempotencyKey,
                expiresAt: { lte: now },
              },
            });
          }
        }

        const initialReview = await tx.workerReview.findUnique({
          where: { id: reviewId },
          select: { id: true, workerUserId: true },
        });

        if (!initialReview) {
          throw new NotFoundException('Không tìm thấy đánh giá');
        }

        if (idempotencyKey && requestHash) {
          await tx.reviewModerationRequest.create({
            data: {
              idempotencyKey,
              reviewId,
              requestHash,
              expiresAt: new Date(
                now.getTime() + REVIEW_MODERATION_IDEMPOTENCY_TTL_MS,
              ),
            },
          });
        }

        // P1-01: Khóa worker_profiles trước khi sửa review và tính lại aggregate,
        // cùng thứ tự lock với createReview/updateReview (P1-HG-68).
        await this.lockWorkerProfileForUpdate(tx, initialReview.workerUserId);

        // Đọc lại trạng thái mới nhất sau khi có khóa để previousStatus chính xác
        const existing = await tx.workerReview.findUnique({
          where: { id: reviewId },
        });

        if (!existing) {
          throw new NotFoundException('Không tìm thấy đánh giá');
        }

        const updatedReview = await tx.workerReview.update({
          where: { id: reviewId },
          data: {
            status: dto.status,
            moderatedByUserId: adminUserId,
            moderationNote: formattedNote,
          },
          include: {
            media: { orderBy: { createdAt: 'asc' } },
            customer: {
              select: { id: true, fullName: true, avatarUrl: true },
            },
            worker: {
              select: { id: true, fullName: true, avatarUrl: true },
            },
            moderator: {
              select: { id: true, fullName: true, avatarUrl: true },
            },
          },
        });

        const agg = await tx.workerReview.aggregate({
          where: {
            workerUserId: existing.workerUserId,
            status: AdminReviewStatus.PUBLISHED,
          },
          _avg: { rating: true },
          _count: { rating: true },
        });

        const ratingCount = agg._count.rating;
        const averageRatingNum =
          ratingCount > 0 ? Number(Number(agg._avg.rating || 0).toFixed(2)) : 0;

        await tx.workerProfile.updateMany({
          where: { userId: existing.workerUserId },
          data: {
            ratingCount,
            averageRating: new Prisma.Decimal(averageRatingNum.toFixed(2)),
          },
        });

        await tx.outboxEvent.create({
          data: {
            eventType: REVIEW_MODERATED_EVENT_TYPE,
            payload: {
              reviewId: updatedReview.id,
              orderId: updatedReview.orderId,
              customerUserId: updatedReview.customerUserId,
              workerUserId: updatedReview.workerUserId,
              previousStatus: existing.status,
              newStatus: updatedReview.status,
              reasonType: dto.reasonType ?? null,
              moderationNote: updatedReview.moderationNote,
              moderatedByUserId: adminUserId,
              moderatedAt: now.toISOString(),
              workerAverageRating: averageRatingNum,
              workerRatingCount: ratingCount,
            },
          },
        });

        const response = {
          statusCode: HttpStatus.OK,
          message: 'Cập nhật trạng thái kiểm duyệt đánh giá thành công',
          data: this.mapReviewItem(updatedReview),
          workerStats: {
            averageRating: averageRatingNum,
            ratingCount,
          },
        };

        if (idempotencyKey) {
          await tx.reviewModerationRequest.update({
            where: { idempotencyKey },
            data: {
              response: JSON.parse(
                JSON.stringify(response),
              ) as Prisma.InputJsonValue,
            },
          });
        }

        return response;
      });
    } catch (error) {
      if (idempotencyKey && this.hasPrismaErrorCode(error, 'P2003')) {
        throw new NotFoundException('Không tìm thấy đánh giá');
      }
      if (idempotencyKey && this.hasPrismaErrorCode(error, 'P2002')) {
        const previousRequest =
          await this.db.reviewModerationRequest.findUnique({
            where: { idempotencyKey },
          });
        if (previousRequest && previousRequest.expiresAt > now && requestHash) {
          return this.replayModerationRequest(previousRequest, requestHash);
        }
      }
      throw error;
    }
  }

  private normalizeIdempotencyKey(key?: string): string | null {
    if (key === undefined) return null;
    const normalized = key.trim();
    if (normalized.length === 0 || normalized.length > 128) {
      throw new BadRequestException(
        'Idempotency-Key phải có độ dài từ 1 đến 128 ký tự',
      );
    }
    return normalized;
  }

  private replayModerationRequest(
    previousRequest: {
      requestHash: string;
      response: Prisma.JsonValue | null;
    },
    requestHash: string,
  ) {
    if (previousRequest.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency-Key đã được sử dụng với admin hoặc nội dung yêu cầu khác',
      );
    }
    if (
      !previousRequest.response ||
      typeof previousRequest.response !== 'object' ||
      Array.isArray(previousRequest.response)
    ) {
      throw new InternalServerErrorException(
        'Không thể phát lại kết quả kiểm duyệt đã lưu',
      );
    }
    return previousRequest.response;
  }

  private hasPrismaErrorCode(error: unknown, code: string): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === code
    );
  }

  private buildWhereClause(
    query: ListAdminReviewsDto,
  ): Prisma.WorkerReviewWhereInput {
    const where: Prisma.WorkerReviewWhereInput = {};

    const statuses = query.status ?? [];
    if (statuses.length === 1) {
      where.status = statuses[0];
    } else if (statuses.length > 1) {
      where.status = { in: statuses };
    }

    const serviceIds = query.serviceId ?? [];
    if (serviceIds.length === 1) {
      where.serviceId = serviceIds[0];
    } else if (serviceIds.length > 1) {
      where.serviceId = { in: serviceIds };
    }

    const ratingFilter = this.buildRatingFilter(query);
    if (ratingFilter !== undefined) {
      where.rating = ratingFilter;
    }

    if (query.workerUserId) {
      where.workerUserId = query.workerUserId;
    }
    if (query.customerUserId) {
      where.customerUserId = query.customerUserId;
    }
    if (query.orderId) {
      where.orderId = query.orderId;
    }

    if (query.hasMedia === true) {
      where.media = { some: {} };
    } else if (query.hasMedia === false) {
      where.media = { none: {} };
    }

    if (query.isEdited !== undefined) {
      where.isEdited = query.isEdited;
    }

    if (query.isModerated === true) {
      where.moderatedByUserId = { not: null };
    } else if (query.isModerated === false) {
      where.moderatedByUserId = null;
    }

    const keyword = query.search?.trim();
    if (keyword) {
      where.OR = [
        { comment: { contains: keyword, mode: 'insensitive' } },
        { moderationNote: { contains: keyword, mode: 'insensitive' } },
        { customer: { fullName: { contains: keyword, mode: 'insensitive' } } },
        { worker: { fullName: { contains: keyword, mode: 'insensitive' } } },
      ];
    }

    return where;
  }

  private buildRatingFilter(
    query: ListAdminReviewsDto,
  ): number | Prisma.IntFilter | undefined {
    const selectedRatings = query.rating ?? [];
    const selectedSentiments = query.sentiment ?? [];
    const hasFilter =
      selectedRatings.length > 0 ||
      selectedSentiments.length > 0 ||
      query.minRating !== undefined ||
      query.maxRating !== undefined;
    if (!hasFilter) {
      return undefined;
    }

    const min = query.minRating ?? MIN_RATING_STAR;
    const max = query.maxRating ?? MAX_RATING_STAR;
    const sentiments = new Set(selectedSentiments);
    const matchingRatings = Array.from(
      { length: MAX_RATING_STAR - MIN_RATING_STAR + 1 },
      (_, index) => index + MIN_RATING_STAR,
    ).filter((rating) => {
      if (selectedRatings.length > 0 && !selectedRatings.includes(rating)) {
        return false;
      }
      if (rating < min || rating > max) {
        return false;
      }
      if (sentiments.size === 0) {
        return true;
      }
      return (
        (sentiments.has(ReviewSentiment.NEGATIVE) &&
          rating <= NEGATIVE_MAX_RATING) ||
        (sentiments.has(ReviewSentiment.NEUTRAL) &&
          rating === NEUTRAL_RATING) ||
        (sentiments.has(ReviewSentiment.POSITIVE) &&
          rating >= POSITIVE_MIN_RATING)
      );
    });

    if (matchingRatings.length === 0) {
      throw new BadRequestException(
        'Bộ lọc số sao và cảm xúc mâu thuẫn nhau (không có giá trị rating hợp lệ)',
      );
    }

    if (matchingRatings.length === 1) {
      return matchingRatings[0];
    }

    return { in: matchingRatings };
  }

  private async lockWorkerProfileForUpdate(
    tx: Prisma.TransactionClient,
    workerUserId: string,
  ): Promise<void> {
    if (typeof tx.$queryRaw !== 'function') {
      return;
    }
    try {
      await tx.$queryRaw`SELECT id FROM user_trust_service.worker_profiles WHERE user_id = ${workerUserId}::uuid FOR UPDATE`;
    } catch (err: any) {
      if (
        err?.code === '42P01' ||
        (typeof err?.message === 'string' &&
          err.message.includes('user_trust_service'))
      ) {
        await tx.$queryRaw`SELECT id FROM worker_profiles WHERE user_id = ${workerUserId}::uuid FOR UPDATE`;
      } else {
        throw err;
      }
    }
  }

  private buildOrderBy(
    sortBy?: AdminReviewSortBy,
  ): Prisma.WorkerReviewOrderByWithRelationInput[] {
    if (sortBy === AdminReviewSortBy.OLDEST) {
      return [{ createdAt: 'asc' }, { id: 'asc' }];
    }
    if (sortBy === AdminReviewSortBy.HIGHEST_RATING) {
      return [{ rating: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }];
    }
    if (sortBy === AdminReviewSortBy.LOWEST_RATING) {
      return [{ rating: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }];
    }
    return [{ createdAt: 'desc' }, { id: 'desc' }];
  }

  private resolveSentiment(rating: number): ReviewSentiment {
    if (rating <= NEGATIVE_MAX_RATING) {
      return ReviewSentiment.NEGATIVE;
    }
    if (rating >= POSITIVE_MIN_RATING) {
      return ReviewSentiment.POSITIVE;
    }
    return ReviewSentiment.NEUTRAL;
  }

  private formatModerationNote(dto: ModerateReviewDto): string | null {
    const trimmed = dto.moderationNote?.trim();
    if (!trimmed && !dto.reasonType) {
      return null;
    }
    if (!dto.reasonType) {
      return trimmed ?? null;
    }
    const prefix = `[${dto.reasonType}]`;
    if (!trimmed) {
      return prefix;
    }
    return trimmed.startsWith(prefix) ? trimmed : `${prefix} ${trimmed}`;
  }

  private mapReviewItem(review: any) {
    return {
      id: review.id,
      orderId: review.orderId,
      serviceId: review.serviceId ?? null,
      serviceName: review.serviceName ?? null,
      customerUserId: review.customerUserId,
      workerUserId: review.workerUserId,
      rating: review.rating,
      sentiment: this.resolveSentiment(review.rating),
      analysis: this.sentimentAnalyzer.analyzeReview({
        rating: review.rating,
        comment: review.comment,
      }),
      attitudeRating: review.attitudeRating,
      qualityRating: review.qualityRating,
      speedRating: review.speedRating,
      comment: review.comment,
      status: review.status,
      isEdited: review.isEdited,
      editedAt: review.editedAt,
      moderatedByUserId: review.moderatedByUserId,
      moderationNote: review.moderationNote,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      customer: review.customer
        ? {
            id: review.customer.id,
            fullName: review.customer.fullName,
            avatarUrl: review.customer.avatarUrl,
          }
        : null,
      worker: review.worker
        ? {
            id: review.worker.id,
            fullName: review.worker.fullName,
            avatarUrl: review.worker.avatarUrl,
          }
        : null,
      moderator: review.moderator ?? null,
      media: (review.media || []).map((m: any) => ({
        id: m.id,
        mediaType: m.mediaType,
        mediaUrl: m.mediaUrl,
        thumbnailUrl: m.thumbnailUrl,
        createdAt: m.createdAt,
      })),
    };
  }
}
