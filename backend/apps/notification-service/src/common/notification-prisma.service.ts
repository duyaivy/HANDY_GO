import {
  databasePoolConfig,
  databasePoolError,
  sanitizeDatabaseErrorMessage,
} from '@app/database';
import {
  Injectable,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/notification-client';
import { resolveNotificationDatabaseUrl } from './notification-database.config.js';

@Injectable()
export class NotificationPrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  readonly schema = 'notification_service';

  constructor(config: ConfigService) {
    const connectionString = resolveNotificationDatabaseUrl(
      config.get<string>('DATABASE_URL_NOTIFICATION'),
    );
    const adapter = new PrismaPg(
      databasePoolConfig(connectionString, 'notification'),
      {
        schema: 'notification_service',
        onPoolError: databasePoolError('notification'),
      },
    );
    super({ adapter });
  }

  async onModuleInit() {
    try {
      await this.$connect();
    } catch (error) {
      throw new Error(
        `Notification database connection failed: ${sanitizeDatabaseErrorMessage(error)}`,
      );
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
