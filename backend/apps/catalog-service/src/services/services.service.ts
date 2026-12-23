import {
  ConflictException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/catalog-client';
import { searchCatalogPage } from '../common/catalog-search.js';
import { toPrismaSuggestionGroups } from '../common/dto/suggestion-group.dto.js';
import {
  AppException,
  EVENT_PATTERNS,
  isWholeVndAmount,
  normalizeMultiSelectValues,
  OutboxPublisherService,
  toPrismaMultiFilter,
} from '@app/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '@app/redis';
import { CreateServiceDto } from './dto/create-service.dto.js';
import { UpdateServiceDto } from './dto/update-service.dto.js';
import { QueryServiceDto } from './dto/query-service.dto.js';

const CATALOG_CACHE_PATTERNS = [
  'catalog:services:*',
  'catalog:service:*',
  'catalog:categories:*',
  'catalog:category:*',
] as const;

function assertBasePriceRange(min: unknown, max: unknown): void {
  if (!isWholeVndAmount(min) || !isWholeVndAmount(max) || min >= max) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'INVALID_CATALOG_PRICE_RANGE',
      'Both base prices must be positive whole VND amounts within the supported range, and basePriceMin must be strictly less than basePriceMax',
    );
  }
}

function assertInspectionFee(fee: unknown): void {
  if (fee !== undefined && fee !== 0 && !isWholeVndAmount(fee)) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'INVALID_INSPECTION_FEE',
      'Inspection fee must be a nonnegative whole VND amount within the supported range',
    );
  }
}

function serializeService<T extends { inspectionFee: Prisma.Decimal | null }>(service: T) {
  return { ...service, inspectionFee: service.inspectionFee?.toString() ?? null };
}

@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxPublisher: OutboxPublisherService,
    private readonly redis: RedisService,
  ) {}

  private async invalidateCatalogCache(): Promise<void> {
    await Promise.all(
      CATALOG_CACHE_PATTERNS.map((pattern) =>
        this.redis.delByPattern(pattern),
      ),
    );
  }

  async getDashboardSummaries(ids: string[]) {
    return this.prisma.service.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, iconUrl: true },
    });
  }

  async getServicePricing(id: string) {
    const service = await this.prisma.service.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        isActive: true,
        basePriceMin: true,
        basePriceMax: true,
        inspectionFee: true,
      },
    });
    if (!service) throw new NotFoundException(`Service with ID '${id}' not found`);
    return {
      id: service.id,
      name: service.name,
      isActive: service.isActive,
      basePriceMin: service.basePriceMin == null ? null : Number(service.basePriceMin),
      basePriceMax: service.basePriceMax == null ? null : Number(service.basePriceMax),
      inspectionFee: service.inspectionFee?.toString() ?? null,
    };
  }

  async create(dto: CreateServiceDto) {
    assertInspectionFee(dto.inspectionFee);
    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) {
      throw new NotFoundException(
        `Category with ID '${dto.categoryId}' not found`,
      );
    }

    const existing = await this.prisma.service.findFirst({
      where: {
        categoryId: dto.categoryId,
        name: { equals: dto.name, mode: 'insensitive' },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Service '${dto.name}' already exists in this category`,
      );
    }

    const suggestionGroups = toPrismaSuggestionGroups(dto.suggestionGroups);

    if (dto.isActive !== false || dto.basePriceMin !== undefined || dto.basePriceMax !== undefined) {
      assertBasePriceRange(dto.basePriceMin, dto.basePriceMax);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.service.create({
        data: {
          categoryId: dto.categoryId,
          name: dto.name,
          description: dto.description,
          iconUrl: dto.iconUrl,
          isActive: dto.isActive ?? true,
          ...(suggestionGroups !== undefined && { suggestionGroups }),
          ...(dto.basePriceMin !== undefined && { basePriceMin: dto.basePriceMin }),
          ...(dto.basePriceMax !== undefined && { basePriceMax: dto.basePriceMax }),
          ...(dto.inspectionFee !== undefined && { inspectionFee: dto.inspectionFee }),
        },
        include: {
          category: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              suggestionGroups: true,
            },
          },
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.SERVICE_CREATED,
          payload: {
            id: created.id,
            categoryId: created.categoryId,
            name: created.name,
            description: created.description,
            iconUrl: created.iconUrl,
            isActive: created.isActive,
            basePriceMin: created.basePriceMin?.toString() ?? null,
            basePriceMax: created.basePriceMax?.toString() ?? null,
            createdAt: created.createdAt.toISOString(),
          },
        },
      });

      return created;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return serializeService(result);
  }

  async findAll(query: QueryServiceDto) {
    const categoryIds = normalizeMultiSelectValues(query.categoryId);
    const cacheKey = `catalog:services:list:v4:${JSON.stringify([
      query.isActive ?? null,
      query.search ?? '',
      categoryIds.length > 0 ? [...categoryIds].sort() : null,
      query.page ?? 1,
      query.limit ?? 20,
    ])}`;

    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const where: Prisma.ServiceWhereInput = {};

    const categoryFilter = toPrismaMultiFilter(categoryIds);
    if (categoryFilter !== undefined) {
      where.categoryId = categoryFilter;
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const load = async (db: Prisma.TransactionClient) => {
      const matched = query.search
        ? await searchCatalogPage(db, 'services', {
            ...query,
            categoryId: categoryIds,
            search: query.search,
            page,
            limit,
          })
        : undefined;
      const [total, hydrated] = await Promise.all([
        matched ? Promise.resolve(matched.total) : db.service.count({ where }),
        db.service.findMany({
          where: matched ? { id: { in: matched.ids } } : where,
          ...(matched ? {} : { skip, take: limit }),
          orderBy: [{ name: 'asc' }],
          include: {
            category: {
              select: {
                id: true,
                name: true,
                imageUrl: true,
                suggestionGroups: true,
              },
            },
          },
        }),
      ]);

      const byId = new Map(hydrated.map((item) => [item.id, item]));
      const items = matched
        ? matched.ids.flatMap((id) => {
            const item = byId.get(id);
            return item ? [item] : [];
          })
        : hydrated;
      return { total, items };
    };
    // Search selection and relation hydration must see the same row versions.
    const { total, items } = query.search
      ? await this.prisma.$transaction(load, {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        })
      : await load(this.prisma);

    const result = {
      data: items.map(serializeService),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };

    await this.redis.set(cacheKey, result, 300);
    return result;
  }

  async findOne(id: string) {
    const cacheKey = `catalog:service:v3:${id}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) {
      return cached;
    }

    const service = await this.prisma.service.findUnique({
      where: { id },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            parentId: true,
            isActive: true,
            suggestionGroups: true,
          },
        },
      },
    });

    if (!service) {
      throw new NotFoundException(`Service with ID '${id}' not found`);
    }

    const result = serializeService(service);
    await this.redis.set(cacheKey, result, 3600);
    return result;
  }

  async update(id: string, dto: UpdateServiceDto) {
    assertInspectionFee(dto.inspectionFee);
    const service = await this.prisma.service.findUnique({
      where: { id },
    });
    if (!service) {
      throw new NotFoundException(`Service with ID '${id}' not found`);
    }

    const targetCategoryId = dto.categoryId ?? service.categoryId;

    if (dto.categoryId && dto.categoryId !== service.categoryId) {
      const category = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new NotFoundException(
          `Category with ID '${dto.categoryId}' not found`,
        );
      }
    }

    const targetName = dto.name ?? service.name;
    if (dto.name || dto.categoryId) {
      const duplicate = await this.prisma.service.findFirst({
        where: {
          id: { not: id },
          categoryId: targetCategoryId,
          name: { equals: targetName, mode: 'insensitive' },
        },
      });

      if (duplicate) {
        throw new ConflictException(
          `Service '${targetName}' already exists in this category`,
        );
      }
    }

    const suggestionGroups = toPrismaSuggestionGroups(dto.suggestionGroups);

    const validatePricing = dto.basePriceMin !== undefined || dto.basePriceMax !== undefined || dto.isActive === true;
    const updateInspectionFee = dto.inspectionFee !== undefined;
    if (validatePricing) {
      assertBasePriceRange(
        dto.basePriceMin === undefined ? Number(service.basePriceMin) : dto.basePriceMin,
        dto.basePriceMax === undefined ? Number(service.basePriceMax) : dto.basePriceMax,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.service.update({
        where: {
          id,
          ...(validatePricing && {
            basePriceMin: service.basePriceMin,
            basePriceMax: service.basePriceMax,
          }),
          ...(updateInspectionFee && { inspectionFee: service.inspectionFee }),
        },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.iconUrl !== undefined && { iconUrl: dto.iconUrl }),
          ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          ...(suggestionGroups !== undefined && { suggestionGroups }),
          ...(dto.basePriceMin !== undefined && { basePriceMin: dto.basePriceMin }),
          ...(dto.basePriceMax !== undefined && { basePriceMax: dto.basePriceMax }),
          ...(updateInspectionFee && { inspectionFee: dto.inspectionFee }),
        },
        include: {
          category: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              suggestionGroups: true,
            },
          },
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.SERVICE_UPDATED,
          payload: {
            id: res.id,
            categoryId: res.categoryId,
            name: res.name,
            description: res.description,
            iconUrl: res.iconUrl,
            isActive: res.isActive,
            basePriceMin: res.basePriceMin?.toString() ?? null,
            basePriceMax: res.basePriceMax?.toString() ?? null,
            updatedAt: res.updatedAt.toISOString(),
          },
        },
      });

      return res;
    }).catch((error: unknown) => {
      if ((validatePricing || updateInspectionFee) && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('Catalog pricing changed concurrently. Reload the service and retry.');
      }
      throw error;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return serializeService(updated);
  }

  async remove(id: string, hard = false) {
    const service = await this.prisma.service.findUnique({
      where: { id },
    });

    if (!service) {
      throw new NotFoundException(`Service with ID '${id}' not found`);
    }

    if (hard) {
      await this.prisma.$transaction(async (tx) => {
        await tx.service.delete({ where: { id } });
        await tx.outboxEvent.create({
          data: {
            eventType: EVENT_PATTERNS.SERVICE_DELETED,
            payload: {
              id,
              name: service.name,
              hard: true,
              deletedAt: new Date().toISOString(),
            },
          },
        });
      });

      void this.outboxPublisher.triggerPublish();
      await this.invalidateCatalogCache();
      return { message: `Service '${service.name}' deleted successfully` };
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.service.update({
        where: { id },
        data: { isActive: false },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.SERVICE_STATUS_CHANGED,
          payload: {
            id: res.id,
            name: res.name,
            isActive: false,
            updatedAt: res.updatedAt.toISOString(),
          },
        },
      });

      return res;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return {
      message: `Service '${service.name}' deactivated successfully`,
      data: serializeService(updated),
    };
  }

  async toggleStatus(id: string, isActive?: boolean) {
    const service = await this.prisma.service.findUnique({
      where: { id },
    });
    if (!service) {
      throw new NotFoundException(`Service with ID '${id}' not found`);
    }

    const nextStatus = isActive !== undefined ? isActive : !service.isActive;
    if (nextStatus) {
      assertBasePriceRange(Number(service.basePriceMin), Number(service.basePriceMax));
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.service.update({
        where: { id },
        data: { isActive: nextStatus },
        include: {
          category: {
            select: {
              id: true,
              name: true,
              imageUrl: true,
              suggestionGroups: true,
            },
          },
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.SERVICE_STATUS_CHANGED,
          payload: {
            id: res.id,
            name: res.name,
            isActive: res.isActive,
            updatedAt: res.updatedAt.toISOString(),
          },
        },
      });

      return res;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return serializeService(updated);
  }
}
