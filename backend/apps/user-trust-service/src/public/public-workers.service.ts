import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const earthRadiusKm = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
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
    const dbSortDir = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const dbWhere: Record<string, unknown> = {
      ...this.buildEligibleWorkerWhere(serviceId),
    };
    const dbAnd: Record<string, unknown>[] = [];
    if (areaKeyword) {
      dbAnd.push({
        serviceAreas: {
          some: {
            isActive: true,
            areaLabel: { contains: areaKeyword, mode: 'insensitive' },
          },
        },
      });
    }
    if (minRating !== null) {
      dbWhere.averageRating = { gte: minRating };
    }
    if (hasLat && hasLon) {
      const targetLat = Number(query.latitude);
      const targetLon = Number(query.longitude);
      const latDelta = 500 / 111;
      const lonDelta =
        500 / (111 * Math.max(Math.cos((targetLat * Math.PI) / 180), 0.01));
      dbAnd.push({
        serviceAreas: {
          some: {
            isActive: true,
            latitude: {
              gte: targetLat - latDelta,
              lte: targetLat + latDelta,
            },
            longitude: {
              gte: targetLon - lonDelta,
              lte: targetLon + lonDelta,
            },
          },
        },
      });
    }
    if (dbAnd.length > 0) {
      dbWhere.AND = dbAnd;
    }

    const dbOrderBy: Array<Record<string, 'asc' | 'desc'>> =
      sortBy === 'completedOrders'
        ? [
            { completedOrderCount: dbSortDir },
            { averageRating: 'desc' },
            { ratingCount: 'desc' },
            { id: 'asc' },
          ]
        : sortBy === 'rating'
          ? [
              { averageRating: dbSortDir },
              { ratingCount: dbSortDir },
              { completedOrderCount: 'desc' },
              { id: 'asc' },
            ]
          : [
              { completedOrderCount: 'desc' },
              { averageRating: 'desc' },
              { ratingCount: 'desc' },
              { id: 'asc' },
            ];

    let total: number | null = null;
    if (typeof this.db.workerProfile?.count === 'function') {
      const counted = await this.db.workerProfile.count({ where: dbWhere });
      if (Number.isFinite(Number(counted))) {
        total = Number(counted);
      }
    }

    const workers = await this.db.workerProfile.findMany({
      where: dbWhere,
      ...(total !== null ? { skip, take: limit } : {}),
      ...(total !== null ? { orderBy: dbOrderBy } : {}),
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

    const workerUserIds = workers.map((w) => w.userId);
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

    for (const worker of workers) {
      const offering = worker.serviceOfferings[0];
      if (!offering) continue;

      if (areaKeyword) {
        const matchesAreaText = worker.serviceAreas.some((area) => {
          return (
            area.areaLabel?.toLowerCase().includes(areaKeyword.toLowerCase()) ??
            false
          );
        });
        if (!matchesAreaText) continue;
      }

      if (hasLat && hasLon) {
        const targetLat = Number(query.latitude);
        const targetLon = Number(query.longitude);
        const matchesGeo = worker.serviceAreas.some((area) => {
          const dist = haversineDistanceKm(
            targetLat,
            targetLon,
            Number(area.latitude),
            Number(area.longitude),
          );
          return dist <= Number(area.radiusKm);
        });
        if (!matchesGeo) continue;
      }

      const stats = computeRatingStats(
        ratingGroupsByWorker.get(worker.userId) ?? [],
      );
      if (minRating !== null && stats.averageRating < minRating) {
        continue;
      }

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

    const sortDir = query.sortOrder === 'asc' ? 1 : -1;

    filtered.sort((a, b) => {
      let primary = 0;
      if (sortBy === 'experience') {
        primary = (a.experienceYears - b.experienceYears) * sortDir;
      } else if (sortBy === 'completedOrders') {
        primary = (a.completedOrderCount - b.completedOrderCount) * sortDir;
      } else {
        primary = (a.averageRating - b.averageRating) * sortDir;
      }
      if (primary !== 0) return primary;

      const byOrders = b.completedOrderCount - a.completedOrderCount;
      if (byOrders !== 0) return byOrders;

      const byRatingCount = b.ratingCount - a.ratingCount;
      if (byRatingCount !== 0) return byRatingCount;

      return a.id.localeCompare(b.id);
    });
    if (total === null) {
      total = filtered.length;
    }
    const items =
      total === filtered.length && skip === 0 && filtered.length <= limit
        ? filtered
        : total === filtered.length
          ? filtered.slice(skip, skip + limit)
          : filtered;

    return {
      statusCode: 200,
      message: 'Lấy danh sách thợ theo dịch vụ thành công',
      data: {
        serviceId,
        total,
        items,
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
