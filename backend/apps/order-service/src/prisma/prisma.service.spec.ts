import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  let service: PrismaService;

  beforeEach(() => {
    vi.stubEnv(
      'DATABASE_URL_ORDER',
      'postgresql://order_user:secret@localhost:5432/handygo_order',
    );
    service = new PrismaService();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should initialize with order_service schema', () => {
    expect(service.schema).toBe('order_service');
  });

  it('should reject missing DATABASE_URL_ORDER even if global DATABASE_URL is set', () => {
    vi.stubEnv('DATABASE_URL_ORDER', '');
    vi.stubEnv('DATABASE_URL', 'postgresql://shared:secret@localhost:5432/shared');
    expect(() => new PrismaService()).toThrow('DATABASE_URL_ORDER is required');
  });

  it('should reject foreign schema in DATABASE_URL_ORDER without leaking credentials', () => {
    vi.stubEnv(
      'DATABASE_URL_ORDER',
      'postgresql://order_user:super_secret_pw@localhost:5432/handygo_order?schema=catalog_service',
    );
    expect(() => new PrismaService()).toThrow(
      'Invalid database schema for order; expected order_service',
    );
    try {
      new PrismaService();
    } catch (error) {
      expect((error as Error).message).not.toContain('super_secret_pw');
    }
  });

  it('should disconnect on onModuleDestroy', async () => {
    const disconnectSpy = vi.spyOn(service, '$disconnect').mockResolvedValue(undefined as any);
    await service.onModuleDestroy();
    expect(disconnectSpy).toHaveBeenCalled();
  });
});
