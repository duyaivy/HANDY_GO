import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/user-trust-client';
import { UserTrustPrismaService } from '@app/database';
import {
  anonymizeReviewerName,
  maskFullName,
  sanitizePublicText,
} from '../common/utils/mask.util.js';
import type { ListPublicServiceWorkersDto } from './dto/list-public-service-workers.dto.js';
import type { ListPublicWorkerReviewsDto } from './dto/list-public-worker-reviews.dto.js';
import type {
  PublicServiceWorkerItemDto,
  PublicWorkerAreaDto,
  PublicWorkerProfileDto,
  PublicWorkerReviewItemDto,
  PublicWorkerStatsDto,
} from './dto/public-worker-response.dto.js';

interface RatingGroupRow {
  workerUserId?: string;
  rating: number;
  _count?: { rating?: number };
}

function computeRatingStats(groups: RatingGroupRow[]): {
  averageRating: number;
  ratingCount: number;
  ratingDistribution: Record<number, number>;
} {
  const ratingDistribution: Record<number, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let ratingCount = 0;
  let ratingSum = 0;

  for (const row of groups) {
    if (row && row.rating >= 1 && row.rating <= 5) {
      const count = Number(row._count?.rating ?? 0);
      ratingDistribution[row.rating] =
        (ratingDistribution[row.rating] ?? 0) + count;
      ratingCount += count;
      ratingSum += row.rating * count;
    }
  }

  const averageRating =
    ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : 0;

  return {
    averageRating,
    ratingCount,
    ratingDistribution,
  };
}

function mapPublicAreas(
  areas: Array<{ areaLabel?: string | null; radiusKm: unknown }>,
): PublicWorkerAreaDto[] {
  return areas.map((area) => ({
    areaLabel: area.areaLabel?.trim() || null,
    radiusKm: Number(area.radiusKm),
  }));
}

@Injectable()
export class PublicWorkersService {
  constructor(private readonly db: UserTrustPrismaService) {}

  private buildEligibleWorkerWhere(serviceId?: string) {
    return {
      status: 'verified' as const,
      user: {
        status: 'active' as const,
      },
      kycCases: {
        some: {
          status: 'approved' as const,
        },
      },
      serviceRegistrations: {
        some: {
          status: 'approved' as const,
        },
      },
      serviceOfferings: {
        some: serviceId ? { serviceId, isActive: true } : { isActive: true },
      },
    };
  }

  async getPublicServiceWorkerCounts(serviceIds: string[]) {
    const uniqueServiceIds = [...new Set(serviceIds)];
    const countsMap: Record<string, number> = {};
    for (const id of uniqueServiceIds) {
      countsMap[id] = 0;
    }

    const eligibleWorkerWhere = {
      status: 'verified' as const,
      user: { status: 'active' as const },
      kycCases: { some: { status: 'approved' as const } },
      serviceRegistrations: { some: { status: 'approved' as const } },
    };

    if (typeof this.db.workerServiceOffering?.groupBy === 'function') {
      const grouped = await this.db.workerServiceOffering.groupBy({
        by: ['serviceId'],
        where: {
          serviceId: { in: uniqueServiceIds },
          isActive: true,
          workerProfile: eligibleWorkerWhere,
        },
        _count: {
          workerProfileId: true,
        },
      });
      for (const row of grouped) {
        countsMap[row.serviceId] = Number(row._count?.workerProfileId ?? 0);
      }
    } else {
      const offerings = await this.db.workerServiceOffering.findMany({
        where: {
          serviceId: { in: uniqueServiceIds },
          isActive: true,
          workerProfile: eligibleWorkerWhere,
        },
        select: {
          serviceId: true,
          workerProfileId: true,
        },
      });
      const seenByService = new Map<string, Set<string>>();
      for (const row of offerings) {
        let set = seenByService.get(row.serviceId);
        if (!set) {
          set = new Set<string>();
          seenByService.set(row.serviceId, set);
        }
        set.add(row.workerProfileId);
      }
      for (const [serviceId, set] of seenByService.entries()) {
        countsMap[serviceId] = set.size;
      }
    }

    return {
      statusCode: 200,
      message: 'Lấy thống kê số lượng thợ theo dịch vụ thành công',
      data: {
        counts: countsMap,
        items: uniqueServiceIds.map((serviceId) => ({
          serviceId,
          workerCount: countsMap[serviceId] ?? 0,
        })),
      },
    };
  }

  async listPublicWorkersByService(
    serviceId: string,
    query: ListPublicServiceWorkersDto,
  ) {
    const hasLat = query.latitude !== undefined && query.latitude !== null;
    const hasLon = query.longitude !== undefined && query.longitude !== null;
    if (hasLat !== hasLon) {
      throw new BadRequestException(
        'Cần truyền cả latitude và longitude khi lọc theo tọa độ',
      );
    }
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(query.limit) || 10));
    const skip = (page - 1) * limit;
    const areaKeyword = query.area?.trim() || null;
    const minRating =
      query.minRating !== undefined && query.minRating !== null
        ? Number(query.minRating)
        : null;
    const sortBy = query.sortBy ?? 'rating';
    const sortDir =
      query.sortOrder === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const conditions: Prisma.Sql[] = [
      Prisma.sql`wp.status = 'verified'`,
      Prisma.sql`u.status = 'active'`,
      Prisma.sql`wso.service_id = ${serviceId}::uuid`,
      Prisma.sql`wso.is_active = TRUE`,
      Prisma.sql`EXISTS (
        SELECT 1
        FROM user_trust_service.kyc_cases kc
        WHERE kc.worker_profile_id = wp.id
          AND kc.status = 'approved'
      )`,
      Prisma.sql`EXISTS (
        SELECT 1
        FROM user_trust_service.worker_service_registrations wsr
        WHERE wsr.worker_profile_id = wp.id
          AND wsr.status = 'approved'
      )`,
    ];
    if (areaKeyword) {
      conditions.push(Prisma.sql`EXISTS (
        SELECT 1
        FROM user_trust_service.worker_service_areas wsa
        WHERE wsa.worker_profile_id = wp.id
          AND wsa.is_active = TRUE
          AND wsa.area_label ILIKE ${`%${areaKeyword}%`}
      )`);
    }
    if (hasLat && hasLon) {
      const targetLat = Number(query.latitude);
      const targetLon = Number(query.longitude);
      const latDelta = 500 / 111;
      const lonDelta =
        500 / (111 * Math.max(Math.cos((targetLat * Math.PI) / 180), 0.01));
      conditions.push(Prisma.sql`EXISTS (
        SELECT 1
        FROM user_trust_service.worker_service_areas wsa
        WHERE wsa.worker_profile_id = wp.id
          AND wsa.is_active = TRUE
          AND wsa.latitude BETWEEN ${targetLat - latDelta} AND ${targetLat + latDelta}
          AND wsa.longitude BETWEEN ${targetLon - lonDelta} AND ${targetLon + lonDelta}
          AND 2 * 6371 * ASIN(SQRT(LEAST(1::double precision, GREATEST(
            0::double precision,
            POWER(SIN(RADIANS(wsa.latitude::double precision - ${targetLat}) / 2), 2)
            + COS(RADIANS(${targetLat}))
            * COS(RADIANS(wsa.latitude::double precision))
            * POWER(SIN(RADIANS(wsa.longitude::double precision - ${targetLon}) / 2), 2)
          )))) <= wsa.radius_km::double precision
      )`);
    }
    if (minRating !== null) {
      conditions.push(
        Prisma.sql`COALESCE(review_stats.average_rating, 0) >= ${minRating}`,
      );
    }

    const eligibleWorkers = Prisma.sql`
      WITH review_stats AS (
        SELECT worker_user_id,
          AVG(rating)::double precision AS average_rating,
          COUNT(*)::integer AS rating_count
        FROM user_trust_service.worker_reviews
        WHERE status = 'published'
        GROUP BY worker_user_id
      )
      SELECT wp.id, wp.user_id,
        COALESCE(wso.experience_years, 0) AS experience_years,
        wp.completed_order_count,
        COALESCE(review_stats.average_rating, 0) AS average_rating,
        COALESCE(review_stats.rating_count, 0) AS rating_count
      FROM user_trust_service.worker_profiles wp
      JOIN user_trust_service.users u ON u.id = wp.user_id
      JOIN user_trust_service.worker_service_offerings wso
        ON wso.worker_profile_id = wp.id
      LEFT JOIN review_stats ON review_stats.worker_user_id = wp.user_id
      WHERE ${Prisma.join(conditions, ' AND ')}
    `;
    const orderBy =
      sortBy === 'experience'
        ? Prisma.sql`experience_years`
        : sortBy === 'completedOrders'
          ? Prisma.sql`completed_order_count`
          : Prisma.sql`average_rating`;
    const orderSql = Prisma.sql`
      ORDER BY ${orderBy} ${sortDir},
        completed_order_count DESC,
        rating_count DESC,
        id ASC
    `;
    const [countRows, pageRows] = await Promise.all([
      this.db.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total FROM (${eligibleWorkers}) eligible
      `),
      this.db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id FROM (${eligibleWorkers}) eligible
        ${orderSql}
        LIMIT ${limit} OFFSET ${skip}
      `),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    const pageIds = pageRows.map((row) => row.id);

    const workers = await this.db.workerProfile.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true,
        userId: true,
        status: true,
        completedOrderCount: true,
        user: {
          select: {
            fullName: true,
            avatarUrl: true,
          },
        },
        serviceOfferings: {
          where: { serviceId, isActive: true },
          select: {
            title: true,
            experienceYears: true,
          },
        },
        serviceAreas: {
          where: { isActive: true },
          select: {
            areaLabel: true,
            latitude: true,
            longitude: true,
            radiusKm: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const workerById = new Map(workers.map((worker) => [worker.id, worker]));
    const orderedWorkers = pageIds
      .map((id) => workerById.get(id))
      .filter((worker): worker is NonNullable<typeof worker> => !!worker);
    const workerUserIds = orderedWorkers.map((w) => w.userId);
    const ratingGroupsByWorker = new Map<string, RatingGroupRow[]>();

    if (
      workerUserIds.length > 0 &&
      typeof this.db.workerReview?.groupBy === 'function'
    ) {
      const allRatingGroups = await this.db.workerReview.groupBy({
        by: ['workerUserId', 'rating'],
        where: {
          workerUserId: { in: workerUserIds },
          status: 'published',
        },
        _count: {
          rating: true,
        },
      });

      for (const row of allRatingGroups) {
        if (!row.workerUserId) continue;
        const list = ratingGroupsByWorker.get(row.workerUserId) ?? [];
        list.push(row);
        ratingGroupsByWorker.set(row.workerUserId, list);
      }
    }

    const filtered: PublicServiceWorkerItemDto[] = [];

    for (const worker of orderedWorkers) {
      const offering = worker.serviceOfferings[0];
      if (!offering) continue;

      const stats = computeRatingStats(
        ratingGroupsByWorker.get(worker.userId) ?? [],
      );

      const rawHeadline = offering.title || 'Thợ kỹ thuật chuyên nghiệp';
      const headline =
        sanitizePublicText(rawHeadline) ?? 'Thợ kỹ thuật chuyên nghiệp';

      filtered.push({
        id: worker.id,
        userId: worker.userId,
        displayName: maskFullName(worker.user.fullName),
        avatarUrl: worker.user.avatarUrl,
        headline,
        isVerified: true,
        experienceYears: offering.experienceYears ?? 0,
        completedOrderCount: worker.completedOrderCount ?? 0,
        averageRating: stats.averageRating,
        ratingCount: stats.ratingCount,
        serviceAreas: mapPublicAreas(worker.serviceAreas),
      });
    }

    return {
      statusCode: 200,
      message: 'Lấy danh sách thợ theo dịch vụ thành công',
      data: {
        serviceId,
        total,
        items: filtered,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    };
  }

  async getGuestPublicWorkerProfile(workerIdentifier: string): Promise<{
    statusCode: number;
    message: string;
    data: PublicWorkerProfileDto;
  }> {
    const worker = await this.db.workerProfile.findFirst({
      where: {
        OR: [{ id: workerIdentifier }, { userId: workerIdentifier }],
        ...this.buildEligibleWorkerWhere(),
      },
      select: {
        id: true,
        userId: true,
        status: true,
        completedOrderCount: true,
        verifiedAt: true,
        createdAt: true,
        user: {
          select: {
            fullName: true,
            avatarUrl: true,
            customerProfile: {
              select: {
                bio: true,
              },
            },
          },
        },
        serviceOfferings: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            serviceId: true,
            title: true,
            description: true,
            experienceYears: true,
            isActive: true,
          },
        },
        serviceAreas: {
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            areaLabel: true,
            radiusKm: true,
          },
        },
      },
    });

    if (!worker) {
      throw new NotFoundException(
        'Không tìm thấy hồ sơ thợ công khai đủ điều kiện',
      );
    }

    const ratingGroups =
      typeof this.db.workerReview?.groupBy === 'function'
        ? await this.db.workerReview.groupBy({
            by: ['rating'],
            where: {
              workerUserId: worker.userId,
              status: 'published',
            },
            _count: {
              rating: true,
            },
          })
        : [];

    const ratingStats = computeRatingStats(ratingGroups);
    const rawHeadline =
      worker.serviceOfferings[0]?.title || 'Thợ kỹ thuật chuyên nghiệp';

    const stats: PublicWorkerStatsDto = {
      averageRating: ratingStats.averageRating,
      ratingCount: ratingStats.ratingCount,
      completedOrderCount: worker.completedOrderCount ?? 0,
      ratingDistribution: ratingStats.ratingDistribution,
    };

    const profile: PublicWorkerProfileDto = {
      id: worker.id,
      userId: worker.userId,
      displayName: maskFullName(worker.user.fullName),
      avatarUrl: worker.user.avatarUrl,
      headline: sanitizePublicText(rawHeadline) ?? 'Thợ kỹ thuật chuyên nghiệp',
      bio: sanitizePublicText(worker.user.customerProfile?.bio ?? null),
      isVerified: true,
      verifiedAt: worker.verifiedAt,
      memberSince: worker.createdAt,
      stats,
      services: worker.serviceOfferings.map((s) => ({
        id: s.id,
        serviceId: s.serviceId,
        title: sanitizePublicText(s.title),
        description: sanitizePublicText(s.description),
        experienceYears: s.experienceYears ?? 0,
        isActive: s.isActive,
      })),
      serviceAreas: mapPublicAreas(worker.serviceAreas),
    };

    return {
      statusCode: 200,
      message: 'Lấy hồ sơ thợ công khai thành công',
      data: profile,
    };
  }

  async getGuestPublicWorkerReviews(
    workerIdentifier: string,
    query: ListPublicWorkerReviewsDto,
  ) {
    const worker = await this.db.workerProfile.findFirst({
      where: {
        OR: [{ id: workerIdentifier }, { userId: workerIdentifier }],
        ...this.buildEligibleWorkerWhere(),
      },
      select: {
        id: true,
        userId: true,
        completedOrderCount: true,
        user: {
          select: {
            fullName: true,
            avatarUrl: true,
          },
        },
        serviceOfferings: {
          select: {
            serviceId: true,
            title: true,
          },
        },
      },
    });

    if (!worker) {
      throw new NotFoundException(
        'Không tìm thấy hồ sơ thợ công khai đủ điều kiện',
      );
    }

    const serviceNameById = new Map<string, string>();
    for (const offering of worker.serviceOfferings) {
      if (offering.serviceId && offering.title) {
        serviceNameById.set(
          offering.serviceId,
          sanitizePublicText(offering.title) ?? offering.title,
        );
      }
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {
      workerUserId: worker.userId,
      status: 'published',
    };

    if (query.rating !== undefined && query.rating !== null) {
      where.rating = Number(query.rating);
    }

    if (query.serviceId) {
      where.serviceId = query.serviceId;
    }

    if (query.hasMedia === true) {
      where.media = { some: {} };
    } else if (query.hasMedia === false) {
      where.media = { none: {} };
    }

    let orderBy: Array<Record<string, 'asc' | 'desc'>>;
    if (query.sortBy === 'highest_rating') {
      orderBy = [{ rating: 'desc' }, { createdAt: 'desc' }];
    } else if (query.sortBy === 'lowest_rating') {
      orderBy = [{ rating: 'asc' }, { createdAt: 'desc' }];
    } else if (query.sortBy === 'oldest') {
      orderBy = [{ createdAt: 'asc' }];
    } else {
      orderBy = [{ createdAt: 'desc' }];
    }

    const ratingGroupsPromise =
      typeof this.db.workerReview?.groupBy === 'function'
        ? this.db.workerReview.groupBy({
            by: ['rating'],
            where: {
              workerUserId: worker.userId,
              status: 'published',
            },
            _count: {
              rating: true,
            },
          })
        : Promise.resolve([] as RatingGroupRow[]);

    const [ratingGroups, reviews, total] = await Promise.all([
      ratingGroupsPromise,
      this.db.workerReview.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        select: {
          id: true,
          serviceId: true,
          serviceName: true,
          rating: true,
          attitudeRating: true,
          qualityRating: true,
          speedRating: true,
          comment: true,
          isEdited: true,
          editedAt: true,
          createdAt: true,
          media: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              mediaType: true,
              mediaUrl: true,
              thumbnailUrl: true,
              createdAt: true,
            },
          },
        },
      }),
      this.db.workerReview.count({ where }),
    ]);

    const ratingStats = computeRatingStats(ratingGroups);

    const items: PublicWorkerReviewItemDto[] = reviews.map((r) => {
      const resolvedServiceName =
        sanitizePublicText(r.serviceName) ??
        (r.serviceId ? (serviceNameById.get(r.serviceId) ?? null) : null);

      return {
        id: r.id,
        serviceId: r.serviceId ?? null,
        serviceName: resolvedServiceName,
        rating: r.rating,
        attitudeRating: r.attitudeRating,
        qualityRating: r.qualityRating,
        speedRating: r.speedRating,
        comment: sanitizePublicText(r.comment),
        isEdited: r.isEdited,
        editedAt: r.editedAt,
        createdAt: r.createdAt,
        reviewer: {
          displayName: anonymizeReviewerName(),
        },
        media: (r.media || []).map((m) => ({
          id: m.id,
          mediaType: m.mediaType,
          mediaUrl: m.mediaUrl,
          thumbnailUrl: m.thumbnailUrl,
          createdAt: m.createdAt,
        })),
      };
    });

    return {
      statusCode: 200,
      message: 'Lấy danh sách đánh giá công khai thành công',
      worker: {
        id: worker.id,
        userId: worker.userId,
        displayName: maskFullName(worker.user.fullName),
        avatarUrl: worker.user.avatarUrl,
      },
      stats: {
        averageRating: ratingStats.averageRating,
        ratingCount: ratingStats.ratingCount,
        completedOrderCount: worker.completedOrderCount ?? 0,
        ratingDistribution: ratingStats.ratingDistribution,
      },
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
