import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
  sanitizeDatabaseErrorMessage,
} from '@app/database';
import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/tracking-client';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  public readonly schema: string;

  constructor() {
    const { connectionString, schema } = resolveServiceDatabaseConfig(
      'tracking',
      'tracking_service',
    );
    const adapter = new PrismaPg(databasePoolConfig(connectionString, 'tracking'), {
      schema,
      onPoolError: databasePoolError('tracking'),
    });
    super({ adapter });
    this.schema = schema;
  }

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      try {
        await this.$connect();
        this.logger.log('Connected to PostgreSQL (tracking_service) successfully');
      } catch (error) {
        const message = sanitizeDatabaseErrorMessage(error);
        this.logger.error(`Could not connect to PostgreSQL on startup: ${message}`);
        throw new Error(`Tracking PrismaService failed to connect to database: ${message}`);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Disconnected from PostgreSQL (tracking_service)');
  }
}
