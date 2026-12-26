import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard, StandardPermissions } from '@app/auth';
import { Prisma } from '@prisma/catalog-client';
import { CategoriesService } from '../categories/categories.service.js';
import { CreateServiceDto } from './dto/create-service.dto.js';
import { UpdateServiceDto } from './dto/update-service.dto.js';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';
import { SUGGESTION_GROUPS_SWAGGER_EXAMPLE } from '../common/dto/suggestion-group.dto.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { OutboxPublisherService } from '@app/common';
import type { RedisService } from '@app/redis';

for (const kind of ['categories', 'services'] as const) {
  describe(`${kind} list query compatibility`, () => {
    const delegate = { count: vi.fn(), findMany: vi.fn() };
    const prisma = {
      category: delegate,
      service: delegate,
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
    };
    const redis = { get: vi.fn(), set: vi.fn(), delByPattern: vi.fn() };
    const Constructor =
      kind === 'categories' ? CategoriesService : ServicesService;
    const service = new Constructor(
      prisma as unknown as PrismaService,
      {} as OutboxPublisherService,
      redis as unknown as RedisService,
    );

    beforeEach(() => {
      vi.resetAllMocks();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
      redis.get.mockResolvedValue(null);
      delegate.count.mockResolvedValue(9);
      delegate.findMany.mockResolvedValue([{ id: 'one', name: 'One' }]);
    });

    it.each([undefined, ''])(
      'retains ORM filters, order and paging without search (%s)',
      async (search) => {
        const filter =
          kind === 'categories'
            ? { parentId: ['parent'] }
            : { categoryId: ['category'] };
        const result = (await service.findAll({
          ...filter,
          isActive: false,
          search,
          page: 2,
          limit: 5,
        })) as any;
        const where =
          kind === 'categories'
            ? { parentId: 'parent', isActive: false }
            : { categoryId: 'category', isActive: false };
        expect(prisma.$queryRaw).not.toHaveBeenCalled();
        expect(delegate.count).toHaveBeenCalledWith({ where });
        expect(delegate.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where,
            skip: 5,
            take: 5,
            orderBy:
              kind === 'categories'
                ? [{ parentId: 'asc' }, { name: 'asc' }]
                : [{ name: 'asc' }],
            include:
              kind === 'categories'
                ? {
                    parent: { select: { id: true, name: true } },
                    _count: { select: { children: true, services: true } },
                  }
                : {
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
        );
        expect(result.meta).toEqual({
          total: 9,
          page: 2,
          limit: 5,
          totalPages: 2,
        });
        expect(redis.set).toHaveBeenCalledWith(
          expect.stringContaining(`catalog:${kind}:list:`),
          result,
          300,
        );
      },
    );

    it('returns warm cache without querying PostgreSQL', async () => {
      const cached = { data: [{ id: 'cached' }], meta: { total: 1 } };
      redis.get.mockResolvedValue(cached);
      expect(await service.findAll({ search: 'cat tia' })).toBe(cached);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(delegate.count).not.toHaveBeenCalled();
      expect(delegate.findMany).not.toHaveBeenCalled();
    });

    it('supports multiple filter IDs with { in } and order-independent cache key', async () => {
      const idA = '11111111-1111-4111-8111-111111111111';
      const idB = '22222222-2222-4222-8222-222222222222';
      const filterField = kind === 'categories' ? 'parentId' : 'categoryId';

      await service.findAll({ [filterField]: [idB, idA], page: 1, limit: 10 });
      expect(delegate.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { [filterField]: { in: [idB, idA] } },
        }),
      );
      const key1 = redis.set.mock.calls.at(-1)?.[0];

      await service.findAll({ [filterField]: [idA, idB], page: 1, limit: 10 });
      const key2 = redis.set.mock.calls.at(-1)?.[0];
      expect(key1).toBe(key2);
    });

    it('delegates search with multiple filter IDs to PostgreSQL raw query', async () => {
      const idA = '11111111-1111-4111-8111-111111111111';
      const idB = '22222222-2222-4222-8222-222222222222';
      const filterField = kind === 'categories' ? 'parentId' : 'categoryId';
      prisma.$queryRaw.mockResolvedValue([{ id: null, total: 0n }]);

      await service.findAll({
        search: 'don dep',
        [filterField]: [idA, idB],
        page: 1,
        limit: 10,
      });

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw.mock.calls[0][0].values).toEqual(
        expect.arrayContaining([idA, idB]),
      );
    });
  });
}

describe('ServicesService writes and reads', () => {
  let servicesService: ServicesService;
  let prisma: any;
  let outboxPublisher: any;
  let redis: any;

  const mockCategory = {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Điện lạnh',
    imageUrl: null,
    suggestionGroups: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
  };

  const mockServiceRow = {
    id: '34ec7df5-20db-401e-804a-6feee5b48184',
    categoryId: mockCategory.id,
    name: 'Sửa máy lạnh',
    description: 'Kiểm tra và sửa chữa máy lạnh',
    iconUrl: null,
    suggestionGroups: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
    isActive: true,
    inspectionFee: null,
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    category: mockCategory,
  };

  beforeEach(() => {
    prisma = {
      category: {
        findUnique: vi.fn().mockResolvedValue(mockCategory),
      },
      service: {
        findUnique: vi.fn().mockResolvedValue(mockServiceRow),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([mockServiceRow]),
        create: vi.fn().mockResolvedValue(mockServiceRow),
        update: vi.fn().mockResolvedValue(mockServiceRow),
        delete: vi.fn().mockResolvedValue(mockServiceRow),
      },
      outboxEvent: {
        create: vi.fn().mockResolvedValue({}),
      },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };

    outboxPublisher = {
      triggerPublish: vi.fn().mockResolvedValue(undefined),
    };

    redis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
      delByPattern: vi.fn().mockResolvedValue(true),
    };

    servicesService = new ServicesService(
      prisma as unknown as PrismaService,
      outboxPublisher as unknown as OutboxPublisherService,
      redis as unknown as RedisService,
    );
  });

  const createInput = {
    categoryId: mockCategory.id,
    name: 'Sửa máy lạnh',
    basePriceMin: 150000,
    basePriceMax: 400000,
  };

  it.each([0, 50_000, 9_999_999_999])('persists and returns the fee %s on create and update', async (fee) => {
    const row = { ...mockServiceRow, inspectionFee: new Prisma.Decimal(fee) };
    prisma.service.create.mockResolvedValue(row);
    prisma.service.update.mockResolvedValue(row);

    expect(await servicesService.create({ ...createInput, inspectionFee: fee }))
      .toMatchObject({ inspectionFee: String(fee) });
    expect(prisma.service.create.mock.calls[0][0].data.inspectionFee).toBe(fee);

    redis.delByPattern.mockClear();
    expect(await servicesService.update(mockServiceRow.id, { inspectionFee: fee }))
      .toMatchObject({ inspectionFee: String(fee) });
    expect(prisma.service.update.mock.calls[0][0].data.inspectionFee).toBe(fee);
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:service:*');
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:services:*');
  });

  it('leaves the configured fee intact when an unrelated patch omits it', async () => {
    const row = { ...mockServiceRow, inspectionFee: new Prisma.Decimal(50000) };
    prisma.service.findUnique.mockResolvedValue(row);
    prisma.service.update.mockResolvedValue(row);

    expect(await servicesService.update(row.id, { description: 'New description' }))
      .toMatchObject({ inspectionFee: '50000' });
    expect(prisma.service.update.mock.calls[0][0].data).not.toHaveProperty('inspectionFee');
  });

  it.each([null, new Prisma.Decimal(0)])('rejects a fee update when the previous value %s has changed', async (previousFee) => {
    const row = { ...mockServiceRow, inspectionFee: previousFee };
    prisma.service.findUnique.mockResolvedValue(row);
    prisma.service.update.mockRejectedValue(new Prisma.PrismaClientKnownRequestError(
      'Record to update not found',
      { code: 'P2025', clientVersion: 'test' },
    ));

    await expect(servicesService.update(row.id, { inspectionFee: 50000 }))
      .rejects.toMatchObject({ status: 409 });
    expect(prisma.service.update.mock.calls[0][0].where).toEqual({ id: row.id, inspectionFee: previousFee });
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    expect(redis.delByPattern).not.toHaveBeenCalled();
  });

  it.each([null, 0, 50000])('returns the same fee format for detail, list and uncached pricing (%s)', async (fee) => {
    const row = { ...mockServiceRow, inspectionFee: fee === null ? null : new Prisma.Decimal(fee) };
    const expectedFee = fee === null ? null : String(fee);
    prisma.service.findUnique.mockResolvedValue(row);
    prisma.service.findMany.mockResolvedValue([row]);
    prisma.service.count = vi.fn().mockResolvedValue(1);

    expect(await servicesService.findOne(row.id)).toMatchObject({ inspectionFee: expectedFee });
    expect(await servicesService.findAll({})).toMatchObject({ data: [{ inspectionFee: expectedFee }] });
    redis.get.mockClear();
    expect(await servicesService.getServicePricing(row.id)).toMatchObject({ inspectionFee: expectedFee });
    expect(redis.get).not.toHaveBeenCalled();
    expect(prisma.service.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({
      select: expect.objectContaining({ inspectionFee: true }),
    }));
  });

  it.each([-1, 0.001, 50000.5, 10_000_000_000, '50000', true, null])(
    'rejects invalid fees at the HTTP and service boundaries (%s)',
    async (fee) => {
      const pipe = new ValidationPipe({ transform: true, whitelist: true });
      const create = { ...createInput, inspectionFee: fee as number };
      const patch = { inspectionFee: fee as number };
      await expect(pipe.transform(create, { type: 'body', metatype: CreateServiceDto })).rejects.toMatchObject({ status: 400 });
      await expect(pipe.transform(patch, { type: 'body', metatype: UpdateServiceDto })).rejects.toMatchObject({ status: 400 });
      await expect(servicesService.create(create)).rejects.toMatchObject({ status: 400 });
      await expect(servicesService.update(mockServiceRow.id, patch)).rejects.toMatchObject({ status: 400 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['create', CreateServiceDto, StandardPermissions.CATALOG_CREATE, StandardPermissions.CATALOG_UPDATE],
    ['update', UpdateServiceDto, StandardPermissions.CATALOG_UPDATE, StandardPermissions.CATALOG_CREATE],
  ] as const)('%s requires the existing permission and accepts a zero fee', async (route, dto, required, other) => {
    const guard = new PermissionsGuard(new Reflector());
    const context = (permissions: string[]) => ({
      getType: () => 'http',
      getHandler: () => ServicesController.prototype[route],
      getClass: () => ServicesController,
      switchToHttp: () => ({ getRequest: () => ({ user: { permissions } }) }),
    }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(context([other]))).toThrow();
    expect(guard.canActivate(context([required]))).toBe(true);

    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const data = route === 'create' ? { ...createInput, inspectionFee: 0 } : { inspectionFee: 0 };
    await expect(pipe.transform(data, { type: 'body', metatype: dto })).resolves.toMatchObject({ inspectionFee: 0 });
  });

  it('persists suggestionGroups on create, includes category.suggestionGroups, and invalidates caches', async () => {
    const created = await servicesService.create({
      categoryId: mockCategory.id,
      name: 'Sửa máy lạnh',
      basePriceMin: 150000,
      basePriceMax: 400000,
      suggestionGroups: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
    });

    expect(created).toEqual(mockServiceRow);
    expect(prisma.service.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        categoryId: mockCategory.id,
        name: 'Sửa máy lạnh',
        suggestionGroups: SUGGESTION_GROUPS_SWAGGER_EXAMPLE,
      }),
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
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:services:*');
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:service:*');
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:categories:*');
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:category:*');
  });

  it('includes category.suggestionGroups on findOne and caches the response', async () => {
    const found = await servicesService.findOne(mockServiceRow.id);

    expect(found).toEqual(mockServiceRow);
    expect(prisma.service.findUnique).toHaveBeenCalledWith({
      where: { id: mockServiceRow.id },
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
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^catalog:service:v\\d+:${mockServiceRow.id}$`)),
      mockServiceRow,
      3600,
    );
  });

  it('clears suggestionGroups with Prisma.DbNull when updating with null and includes category.suggestionGroups', async () => {
    await servicesService.update(mockServiceRow.id, {
      suggestionGroups: null,
    });

    expect(prisma.service.update).toHaveBeenCalledWith({
      where: { id: mockServiceRow.id },
      data: {
        suggestionGroups: Prisma.DbNull,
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
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:service:*');
  });

  it('includes category.suggestionGroups on toggleStatus and invalidates caches', async () => {
    await servicesService.toggleStatus(mockServiceRow.id, false);

    expect(prisma.service.update).toHaveBeenCalledWith({
      where: { id: mockServiceRow.id },
      data: { isActive: false },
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
    expect(redis.delByPattern).toHaveBeenCalledWith('catalog:service:*');
  });
});
