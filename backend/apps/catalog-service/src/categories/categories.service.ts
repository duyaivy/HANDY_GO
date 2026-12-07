import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/catalog-client';
import { searchCatalogPage } from '../common/catalog-search.js';
import { toPrismaSuggestionGroups } from '../common/dto/suggestion-group.dto.js';
import {
  EVENT_PATTERNS,
  normalizeMultiSelectValues,
  OutboxPublisherService,
  toPrismaMultiFilter,
} from '@app/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { QueryCategoryDto } from './dto/query-category.dto.js';

import { RedisService } from '@app/redis';

const CATALOG_CACHE_PATTERNS = [
  'catalog:categories:*',
  'catalog:category:*',
  'catalog:services:*',
  'catalog:service:*',
] as const;

@Injectable()
export class CategoriesService {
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

  async create(dto: CreateCategoryDto) {
    if (dto.parentId) {
      const parent = await this.prisma.category.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent) {
        throw new NotFoundException(
          `Parent category with ID '${dto.parentId}' not found`,
        );
      }
    }

    // Check duplicate name under the same parent
    const existing = await this.prisma.category.findFirst({
      where: {
        parentId: dto.parentId ?? null,
        name: {
          equals: dto.name,
          mode: 'insensitive',
        },
      },
    });

    if (existing) {
      throw new ConflictException(
        `Category '${dto.name}' already exists in this hierarchy level`,
      );
    }

    const suggestionGroups = toPrismaSuggestionGroups(dto.suggestionGroups);

    const category = await this.prisma.$transaction(async (tx) => {
      const created = await tx.category.create({
        data: {
          name: dto.name,
          description: dto.description,
          imageUrl: dto.imageUrl,
          parentId: dto.parentId ?? null,
          isActive: dto.isActive ?? true,
          ...(suggestionGroups !== undefined && { suggestionGroups }),
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.CATEGORY_CREATED,
          payload: {
            id: created.id,
            name: created.name,
            description: created.description,
            imageUrl: created.imageUrl,
            parentId: created.parentId,
            isActive: created.isActive,
            createdAt: created.createdAt.toISOString(),
          },
        },
      });

      return created;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return category;
  }

  async findAll(query: QueryCategoryDto) {
    const parentIds = normalizeMultiSelectValues(query.parentId);
    const cacheKey = `catalog:categories:list:v3:${JSON.stringify([
      query.isActive ?? null,
      query.search ?? '',
      parentIds.length > 0 ? [...parentIds].sort() : null,
      query.page ?? 1,
      query.limit ?? 20,
    ])}`;

    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) return cached;

    const where: Prisma.CategoryWhereInput = {};

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const parentFilter = toPrismaMultiFilter(parentIds);
    if (parentFilter !== undefined) {
      where.parentId = parentFilter;
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const load = async (db: Prisma.TransactionClient) => {
      const matched = query.search
        ? await searchCatalogPage(db, 'categories', {
            ...query,
            parentId: parentIds,
            search: query.search,
            page,
            limit,
          })
        : undefined;
      const [total, hydrated] = await Promise.all([
        matched ? Promise.resolve(matched.total) : db.category.count({ where }),
        db.category.findMany({
          where: matched ? { id: { in: matched.ids } } : where,
          ...(matched ? {} : { skip, take: limit }),
          orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
          include: {
            parent: {
              select: { id: true, name: true },
            },
            _count: {
              select: { children: true, services: true },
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
      data: items,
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
    const cacheKey = `catalog:category:v2:${id}`;
    const cached = await this.redis.get<unknown>(cacheKey);
    if (cached) {
      return cached;
    }

    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        parent: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            suggestionGroups: true,
          },
        },
        children: {
          orderBy: { name: 'asc' },
          include: {
            _count: {
              select: { services: true },
            },
          },
        },
        services: {
          where: { isActive: true },
          orderBy: { name: 'asc' },
          take: 50,
        },
        _count: {
          select: { services: true, children: true },
        },
      },
    });

    if (!category) {
      throw new NotFoundException(`Service category with ID '${id}' not found`);
    }

    await this.redis.set(cacheKey, category, 3600);
    return category;
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const category = await this.prisma.category.findUnique({
      where: { id },
    });
    if (!category) {
      throw new NotFoundException(`Service category with ID '${id}' not found`);
    }

    const targetParentId =
      dto.parentId !== undefined ? dto.parentId : category.parentId;

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) {
        throw new BadRequestException('A category cannot be its own parent');
      }

      // Check parent exists
      const parent = await this.prisma.category.findUnique({
        where: { id: dto.parentId },
      });
      if (!parent) {
        throw new NotFoundException(
          `Parent category with ID '${dto.parentId}' not found`,
        );
      }

      // Prevent cyclic reference (cannot set parent to one of its descendants)
      const isDescendant = await this.checkIsDescendant(id, dto.parentId);
      if (isDescendant) {
        throw new BadRequestException(
          'Cannot set parent to a descendant category (circular reference)',
        );
      }
    }

    // Check duplicate name if name or parent changed
    const targetName = dto.name ?? category.name;
    if (dto.name || dto.parentId !== undefined) {
      const duplicate = await this.prisma.category.findFirst({
        where: {
          id: { not: id },
          parentId: targetParentId ?? null,
          name: { equals: targetName, mode: 'insensitive' },
        },
      });

      if (duplicate) {
        throw new ConflictException(
          `Category '${targetName}' already exists under this parent level`,
        );
      }
    }

    const suggestionGroups = toPrismaSuggestionGroups(dto.suggestionGroups);

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.category.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl }),
          ...(dto.parentId !== undefined && { parentId: dto.parentId }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          ...(suggestionGroups !== undefined && { suggestionGroups }),
        },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.CATEGORY_UPDATED,
          payload: {
            id: result.id,
            name: result.name,
            description: result.description,
            imageUrl: result.imageUrl,
            parentId: result.parentId,
            isActive: result.isActive,
            updatedAt: result.updatedAt.toISOString(),
          },
        },
      });

      return result;
    });

    void this.outboxPublisher.triggerPublish();
    await this.invalidateCatalogCache();
    return updated;
  }

  async remove(id: string, hard = false) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        _count: {
          select: { children: true, services: true },
        },
      },
    });

    if (!category) {
      throw new NotFoundException(`Service category with ID '${id}' not found`);
    }

    if (hard) {
      if (category._count.children > 0) {
        throw new BadRequestException(
          `Cannot delete category having ${category._count.children} subcategories. Please reassign or delete them first.`,
        );
      }
      if (category._count.services > 0) {
        throw new BadRequestException(
          `Cannot delete category having ${category._count.services} associated services.`,
        );
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.category.delete({ where: { id } });
        await tx.outboxEvent.create({
          data: {
            eventType: EVENT_PATTERNS.CATEGORY_DELETED,
            payload: {
              id,
              name: category.name,
              hard: true,
              deletedAt: new Date().toISOString(),
            },
          },
        });
      });

      void this.outboxPublisher.triggerPublish();
      await this.invalidateCatalogCache();
      return { message: `Category '${category.name}' deleted successfully` };
    }

    // Soft delete / disable
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.category.update({
        where: { id },
        data: { isActive: false },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.CATEGORY_STATUS_CHANGED,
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
      message: `Category '${category.name}' deactivated successfully`,
      data: updated,
    };
  }

  async toggleStatus(id: string, isActive?: boolean) {
    const category = await this.prisma.category.findUnique({
      where: { id },
    });
    if (!category) {
      throw new NotFoundException(`Service category with ID '${id}' not found`);
    }

    const nextStatus = isActive !== undefined ? isActive : !category.isActive;

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.category.update({
        where: { id },
        data: { isActive: nextStatus },
      });

      await tx.outboxEvent.create({
        data: {
          eventType: EVENT_PATTERNS.CATEGORY_STATUS_CHANGED,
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
    return updated;
  }

  private async checkIsDescendant(
    ancestorId: string,
    candidateId: string,
  ): Promise<boolean> {
    let currentId: string | null = candidateId;
    const visited = new Set<string>();

    while (currentId) {
      if (currentId === ancestorId) {
        return true;
      }
      if (visited.has(currentId)) {
        break;
      }
      visited.add(currentId);

      const node: { parentId: string | null } | null =
        await this.prisma.category.findUnique({
          where: { id: currentId },
          select: { parentId: true },
        });

      currentId = node?.parentId ?? null;
    }

    return false;
  }
}
