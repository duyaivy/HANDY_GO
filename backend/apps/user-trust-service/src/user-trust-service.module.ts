import { Module } from '@nestjs/common';
import { UserTrustServiceController } from './user-trust-service.controller.js';
import { UserTrustServiceService } from './user-trust-service.service.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from '@app/logger';
import { ConfigModule } from '@app/config';
import { RabbitMQModule } from '@app/rabbitmq';
import { UserTrustDatabaseModule } from '@app/database';
import { AuthModule } from '@app/auth';
import { CloudinaryModule } from '@app/cloudinary';
import { KycModule } from './kyc/kyc.module.js';
import { WorkersModule } from './workers/index.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { PublicWorkersController } from './public/public-workers.controller.js';
import { PublicWorkersService } from './public/public-workers.service.js';

import { InternalServiceGuard } from './common/guards/internal-service.guard.js';
import { CatalogClient } from './clients/catalog.client.js';
import { OrderClient } from './clients/order.client.js';
import { AuthClient } from './clients/auth.client.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      serviceName: 'user-trust-service',
      defaultPort: 3002,
    }),
    LoggerModule.forRoot('user-trust-service'),
    HealthModule,
    RabbitMQModule,
    UserTrustDatabaseModule,
    AuthModule,
    CloudinaryModule,
    KycModule,
    WorkersModule,
    ReviewsModule,
  ],
  controllers: [UserTrustServiceController, PublicWorkersController],
  providers: [UserTrustServiceService, PublicWorkersService, InternalServiceGuard, CatalogClient, OrderClient, AuthClient],
  exports: [UserTrustServiceService, InternalServiceGuard, CatalogClient, OrderClient],
})
export class UserTrustServiceModule {}
