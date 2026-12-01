import { DynamicModule, Global, Module } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import topology from '../../../deploy/production/services.json' with { type: 'json' };
import { resolveServiceDatabaseConfig } from '../../database/src/pool.config.js';
import { ConfigService } from './config.service.js';
import { validateProductionServiceEndpoints } from './service-endpoints.js';

export interface ConfigModuleOptions {
  serviceName: string;
  defaultPort: number;
  requiredUrls?: string[];
  requiredKeys?: string[];
}

const topologyServices = topology.services as Record<string, { migration: string | null }>;

export function validateServiceDatabaseEnv(
  config: Record<string, unknown>,
  serviceName: string,
): void {
  const migrationKey = topologyServices[serviceName]?.migration;
  if (!migrationKey) return;

  const suffix = migrationKey.toUpperCase().replaceAll('-', '_');
  const raw = config[`DATABASE_URL_${suffix}`];
  resolveServiceDatabaseConfig(migrationKey, undefined, typeof raw === 'string' ? raw : '');
}

@Global()
@Module({})
export class ConfigModule {
  static forRoot(options: ConfigModuleOptions): DynamicModule {
    return {
      module: ConfigModule,
      imports: [
        NestConfigModule.forRoot({
          cache: true,
          expandVariables: true,
          envFilePath: [`apps/${options.serviceName}/.env`, '.env'],
          validate: (config: Record<string, unknown>) =>
            validateEnvironment(config, options),
        }),
      ],
      providers: [ConfigService],
      exports: [ConfigService, NestConfigModule],
    };
  }
}

export function validateEnvironment(
  input: Record<string, unknown>,
  options: ConfigModuleOptions,
): Record<string, unknown> {
  const config = Object.fromEntries(Object.entries(input).map(([key, value]) =>
    [key, typeof value === 'string' && !value.trim() ? undefined : value],
  ));
  config.SERVICE_NAME = options.serviceName;
  config.NODE_ENV ??= 'development';
  config.LOG_LEVEL ??= config.NODE_ENV === 'production' ? 'info' : 'debug';
  config.PORT ??= String(options.defaultPort);
  config.API_PREFIX ??= 'api/v1';
  config.CORS_ORIGIN ??= 'http://localhost:5173';
  config.UPSTREAM_TIMEOUT_MS ??= '15000';

  const port = Number(config.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const environments = ['development', 'test', 'production'];
  if (!environments.includes(String(config.NODE_ENV))) {
    throw new Error(`NODE_ENV must be one of: ${environments.join(', ')}`);
  }

  const logLevels = [
    'fatal',
    'error',
    'warn',
    'info',
    'debug',
    'trace',
    'silent',
  ];
  if (!logLevels.includes(String(config.LOG_LEVEL))) {
    throw new Error(`LOG_LEVEL must be one of: ${logLevels.join(', ')}`);
  }

  for (const key of options.requiredUrls ?? []) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`${key} is required`);
    }
    try {
      new URL(value);
    } catch {
      throw new Error(`${key} must be a valid URL`);
    }
  }

  validateServiceDatabaseEnv(config, options.serviceName);
  validateProductionServiceEndpoints(config, options.serviceName);

  for (const key of options.requiredKeys ?? []) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`${key} environment variable is required`);
    }
  }

  if (config.CLOUDINARY_VIDEO_CHUNK_SIZE_MB !== undefined) {
    const chunkSizeMb = Number(config.CLOUDINARY_VIDEO_CHUNK_SIZE_MB);
    if (isNaN(chunkSizeMb) || chunkSizeMb <= 5) {
      throw new Error(
        'CLOUDINARY_VIDEO_CHUNK_SIZE_MB must be a number greater than 5 MB',
      );
    }
  }

  return config;
}
