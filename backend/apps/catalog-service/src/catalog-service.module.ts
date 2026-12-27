import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from '@app/logger';
import { ConfigModule, ConfigService } from '@app/config';
import { RabbitMQModule } from '@app/rabbitmq';
import { PrismaModule } from './prisma/prisma.module.js';
import { CatalogCommonModule } from './common/catalog-common.module.js';
import {
  AuthModule,
  createOptionalHttpSessionStatusAuthority,
  SessionRevocationModule,
} from '@app/auth';
import { RedisModule, RedisService } from '@app/redis';
import { CategoriesModule } from './categories/categories.module.js';
import { ServicesModule } from './services/services.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ serviceName: 'catalog-service', defaultPort: 3003 }),
    LoggerModule.forRoot('catalog-service'),
    HealthModule,
    RabbitMQModule,
    PrismaModule,
    CatalogCommonModule,
    CategoriesModule,
    ServicesModule,
    AuthModule,
    RedisModule,
    SessionRevocationModule.forRootAsync({
      imports: [RedisModule],
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService, redis: RedisService) => ({
        cache: redis,
        authority: createOptionalHttpSessionStatusAuthority({
          authServiceUrl: config.get('AUTH_SERVICE_URL'),
          internalSecret: config.internalServiceSecret,
          apiPrefix: config.get('API_PREFIX'),
        }),
      }),
    }),
  ],
  controllers: [],
  providers: [],
})
export class CatalogServiceModule {}
