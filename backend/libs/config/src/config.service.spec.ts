import { Test, TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigModule, validateEnvironment } from './config.module.js';
import { ConfigService } from './config.service.js';

describe('ConfigService', () => {
  let service: ConfigService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          serviceName: 'test-service',
          defaultPort: 3999,
        }),
      ],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('requires service-specific database URL without falling back to DATABASE_URL', () => {
    expect(() =>
      validateEnvironment(
        { DATABASE_URL: 'postgresql://shared:pw@db:5432/shared' },
        { serviceName: 'order-service', defaultPort: 3004 },
      ),
    ).toThrow('DATABASE_URL_ORDER is required');

    expect(() =>
      validateEnvironment(
        {
          DATABASE_URL_ORDER:
            'postgresql://order:secret_pw@db:5432/order_db?schema=catalog_service',
        },
        { serviceName: 'order-service', defaultPort: 3004 },
      ),
    ).toThrow('Invalid database schema for order; expected order_service');

    expect(() =>
      validateEnvironment(
        {
          DATABASE_URL_ORDER:
            'postgresql://order:secret_pw@db:5432/order_db?schema=order_service',
        },
        { serviceName: 'order-service', defaultPort: 3004 },
      ),
    ).not.toThrow();
  });

  it('does not require database credentials for api-gateway', () => {
    expect(() =>
      validateEnvironment({}, { serviceName: 'api-gateway', defaultPort: 3000 }),
    ).not.toThrow();
  });
});
