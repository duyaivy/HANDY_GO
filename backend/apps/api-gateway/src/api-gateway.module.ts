import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ApiGatewayController } from './api-gateway.controller.js';
import { ApiGatewayService } from './api-gateway.service.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from '@app/logger';
import { ConfigModule } from '@app/config';
import { ProxyMiddleware, UPSTREAM_SERVICE_URLS } from './proxy/index.js';
import { RateLimitMiddleware } from './rate-limit/index.js';
import { GatewayExceptionFilter } from './filters/index.js';
import { FallbackController } from './fallback/index.js';
import { GatewayAuthMiddleware } from './auth/gateway-auth.middleware.js';
import {
  createOptionalHttpSessionStatusAuthority,
  SessionRevocationModule,
  TokenVerifierService,
} from '@app/auth';
import { ConfigService } from '@app/config';
import { RedisModule, RedisService } from '@app/redis';
import { CloudinaryModule } from '@app/cloudinary';
import { UploadsController, UploadsModule } from './uploads/index.js';
import { ChatMediaController } from './uploads/chat-media.controller.js';
import { SwaggerSpecsController } from './swagger/index.js';
import { DevVideoUploadController } from './dev/dev-video-upload.controller.js';
import { CandidatesController, CandidatesModule } from './candidates/index.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      serviceName: 'api-gateway',
      defaultPort: 3000,
      requiredUrls: [...UPSTREAM_SERVICE_URLS],
      requiredKeys: [
        'CLOUDINARY_CLOUD_NAME',
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ],
    }),
    LoggerModule.forRoot('api-gateway'),
    JwtModule.register({}),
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
    HealthModule,
    CloudinaryModule,
    UploadsModule,
    CandidatesModule,
  ],
  controllers: [
    ApiGatewayController,
    UploadsController,
    ChatMediaController,
    CandidatesController,
    SwaggerSpecsController,
    DevVideoUploadController,
    FallbackController,
  ],
  providers: [
    ApiGatewayService,
    ProxyMiddleware,
    RateLimitMiddleware,
    TokenVerifierService,
    GatewayAuthMiddleware,
    {
      provide: APP_FILTER,
      useClass: GatewayExceptionFilter,
    },
  ],
})
export class ApiGatewayModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RateLimitMiddleware)
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
    consumer
      .apply(GatewayAuthMiddleware)
      .exclude({
        path: 'internal/media/chat/verify',
        method: RequestMethod.POST,
      })
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
    consumer
      .apply(ProxyMiddleware)
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
