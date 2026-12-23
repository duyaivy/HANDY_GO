import { describe, expect, it, vi } from 'vitest';
import { CreateServiceDto } from '../src/services/dto/create-service.dto.js';
import { UpdateServiceDto } from '../src/services/dto/update-service.dto.js';
import { ServiceResponseDto } from '../src/services/dto/service-response.dto.js';
import { ServicesService } from '../src/services/services.service.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PermissionsGuard } from '@app/auth';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ServicesController } from '../src/services/services.controller.js';

describe('Catalog Service Base Prices', () => {
  it('validates CreateServiceDto with basePriceMin and basePriceMax', async () => {
    const validDto = plainToInstance(CreateServiceDto, {
      categoryId: '123e4567-e89b-42d3-a456-426614174000',
      name: 'Sửa máy lạnh',
      basePriceMin: 150000,
      basePriceMax: 400000,
    });
    const errors = await validate(validDto);
    expect(errors.length).toBe(0);
    expect(validDto.basePriceMin).toBe(150000);
    expect(validDto.basePriceMax).toBe(400000);
  });

  it('validates UpdateServiceDto with basePriceMin and basePriceMax', async () => {
    const updateDto = plainToInstance(UpdateServiceDto, {
      basePriceMin: 200000,
      basePriceMax: 500000,
    });
    const errors = await validate(updateDto);
    expect(errors.length).toBe(0);
    expect(updateDto.basePriceMin).toBe(200000);
    expect(updateDto.basePriceMax).toBe(500000);
    expect(updateDto.isActive).toBeUndefined();
  });

  it('exposes basePriceMin and basePriceMax on ServiceResponseDto', () => {
    const response = plainToInstance(ServiceResponseDto, {
      id: '987e6543-e21b-12d3-a456-426614174000',
      categoryId: '123e4567-e89b-12d3-a456-426614174000',
      name: 'Sửa máy lạnh',
      basePriceMin: '150000',
      basePriceMax: '400000',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(response.basePriceMin).toBe('150000');
    expect(response.basePriceMax).toBe('400000');
  });

  it.each([
    { isActive: true, basePriceMin: 150000, basePriceMax: 400000 },
    { isActive: false },
  ])('ServicesService.create persists valid pricing for $isActive', async (pricing) => {
    const mockPrisma = {
      category: {
        findUnique: vi.fn().mockResolvedValue({ id: 'cat-1', name: 'Điện lạnh' }),
      },
      service: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      $transaction: vi.fn().mockImplementation(async (cb) => {
        return cb({
          service: {
            create: vi.fn().mockImplementation(({ data }) => Promise.resolve({
              id: 'svc-1',
              ...data,
              createdAt: new Date(),
              updatedAt: new Date(),
            })),
          },
          outboxEvent: {
            create: vi.fn().mockResolvedValue({}),
          },
        });
      }),
    };

    const mockOutbox = {
      publish: vi.fn().mockResolvedValue(undefined),
      triggerPublish: vi.fn().mockResolvedValue(undefined),
    };
    const mockRedis = {
      delByPattern: vi.fn().mockResolvedValue(undefined),
    };

    const service = new ServicesService(
      mockPrisma as any,
      mockOutbox as any,
      mockRedis as any,
    );

    const result = await service.create({
      categoryId: '123e4567-e89b-12d3-a456-426614174000',
      name: 'Sửa máy lạnh',
      ...pricing,
    } as any);

    expect(result).toBeDefined();
    expect(result).toMatchObject(pricing);
    if (!pricing.isActive) {
      expect(result.basePriceMin).toBeUndefined();
      expect(result.basePriceMax).toBeUndefined();
    }
  });

  it('rejects CreateServiceDto when min > max', async () => {
    const invalidDto = plainToInstance(CreateServiceDto, {
      categoryId: '123e4567-e89b-42d3-a456-426614174000',
      name: 'Sửa máy lạnh',
      basePriceMin: 500000,
      basePriceMax: 300000,
    });
    const errors = await validate(invalidDto);
    expect(errors.length).toBeGreaterThan(0);
    const messages = errors.flatMap((e) => Object.values(e.constraints || {}));
    expect(
      messages.some((m) => m.includes('basePriceMin must be strictly less than basePriceMax')),
    ).toBe(true);
  });

  it('rejects CreateServiceDto when min == max', async () => {
    const invalidDto = plainToInstance(CreateServiceDto, {
      categoryId: '123e4567-e89b-42d3-a456-426614174000',
      name: 'Sửa máy lạnh',
      basePriceMin: 300000,
      basePriceMax: 300000,
    });
    const errors = await validate(invalidDto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it.each([0, -1, 0.5, null, Infinity, 10_000_000_000, '150000'])('rejects an invalid PATCH bound (%s)', async (price) => {
    const errors = await validate(plainToInstance(UpdateServiceDto, { basePriceMax: price }));
    expect(errors.map(error => error.property)).toContain('basePriceMax');
  });

  it.each(['customer', 'worker'])('forbids a %s from modifying pricing', (role) => {
    const guard = new PermissionsGuard(new Reflector());
    const context = {
      getType: () => 'http',
      getHandler: () => ServicesController.prototype.update,
      getClass: () => ServicesController,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles: [role], permissions: ['catalog:read'] } }) }),
    } as unknown as ExecutionContext;
    expect(() => guard.canActivate(context)).toThrow();
  });

  it('ServicesService.create rejects min >= max with BadRequestException', async () => {
    const mockPrisma = {
      category: {
        findUnique: vi.fn().mockResolvedValue({ id: 'cat-1', name: 'Điện lạnh' }),
      },
      service: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const service = new ServicesService(
      mockPrisma as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.create({
        categoryId: '123e4567-e89b-12d3-a456-426614174000',
        name: 'Sửa máy lạnh',
        basePriceMin: 400000,
        basePriceMax: 200000,
      } as any),
    ).rejects.toThrow('basePriceMin must be strictly less than basePriceMax');
  });

  it('ServicesService.update validates single field PATCH against existing database prices', async () => {
    const mockPrisma = {
      service: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'svc-1',
          categoryId: 'cat-1',
          name: 'Sửa máy lạnh',
          basePriceMin: 150000,
          basePriceMax: 400000,
        }),
        update: vi.fn(),
      },
      category: {
        findUnique: vi.fn(),
      },
    };
    const service = new ServicesService(
      mockPrisma as any,
      {} as any,
      {} as any,
    );

    // Try to update basePriceMin to 500000 when DB basePriceMax is 400000
    await expect(
      service.update('svc-1', {
        basePriceMin: 500000,
      }),
    ).rejects.toThrow('basePriceMin must be strictly less than basePriceMax');

    // Try to update basePriceMax to 100000 when DB basePriceMin is 150000
    await expect(
      service.update('svc-1', {
        basePriceMax: 100000,
      }),
    ).rejects.toThrow('basePriceMin must be strictly less than basePriceMax');
  });

  it('writes a valid partial update, records the range, and invalidates Catalog caches', async () => {
    const previous = { id: 'svc-1', basePriceMin: 150000, basePriceMax: 450000 };
    const updated = { ...previous, basePriceMin: 160000, updatedAt: new Date() };
    const update = vi.fn().mockResolvedValue(updated);
    const create = vi.fn();
    const delByPattern = vi.fn();
    const service = new ServicesService({
      service: { findUnique: vi.fn().mockResolvedValue(previous) },
      $transaction: (callback: any) => callback({ service: { update }, outboxEvent: { create } }),
    } as any, { triggerPublish: vi.fn() } as any, { delByPattern } as any);

    await expect(service.update(previous.id, { basePriceMin: 160000 })).resolves.toEqual({
      ...updated,
      inspectionFee: null,
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: previous }));
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      payload: expect.objectContaining({ basePriceMin: '160000', basePriceMax: '450000' }),
    }) });
    expect(delByPattern.mock.calls.flat()).toEqual([
      'catalog:services:*', 'catalog:service:*', 'catalog:categories:*', 'catalog:category:*',
    ]);
  });

  it('edits an unpriced legacy service and permits activation once the range is saved', async () => {
    let row = {
      id: 'legacy-service',
      description: 'Old description',
      isActive: false,
      basePriceMin: null as number | null,
      basePriceMax: null as number | null,
      updatedAt: new Date(),
    };
    const update = vi.fn(async ({ data }) => (row = { ...row, ...data }));
    const service = new ServicesService({
      service: { findUnique: vi.fn(async () => row) },
      $transaction: (callback: any) => callback({ service: { update }, outboxEvent: { create: vi.fn() } }),
    } as any, { triggerPublish: vi.fn() } as any, { delByPattern: vi.fn() } as any);

    await expect(service.update(row.id, { description: 'New description' })).resolves.toMatchObject({
      description: 'New description', isActive: false, basePriceMin: null, basePriceMax: null,
    });
    await expect(service.toggleStatus(row.id, true)).rejects.toThrow('basePriceMin must be strictly less than basePriceMax');
    await expect(service.update(row.id, { basePriceMin: 150000, basePriceMax: 400000 })).resolves.toMatchObject({
      isActive: false, basePriceMin: 150000, basePriceMax: 400000,
    });
    await expect(service.toggleStatus(row.id, true)).resolves.toMatchObject({
      isActive: true, basePriceMin: 150000, basePriceMax: 400000,
    });
  });
});
