import {
  HttpStatus,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/payment-client';
import { AppException, ERROR_CODES } from '@app/common';
import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
  sanitizeDatabaseErrorMessage,
} from '@app/database';

@Injectable()
export class PaymentPrismaService implements OnModuleInit, OnModuleDestroy {
  private instance?: PrismaClient;
  public readonly schema = 'payment_service';
  private readonly connectionString: string;

  constructor() {
    try {
      const { connectionString } = resolveServiceDatabaseConfig(
        'payment',
        'payment_service',
      );
      this.connectionString = connectionString;
    } catch (error) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        sanitizeDatabaseErrorMessage(error),
      );
    }
  }

  get client(): PrismaClient {
    if (!this.instance) {
      this.instance = new PrismaClient({
        adapter: new PrismaPg(databasePoolConfig(this.connectionString, 'payment'), {
          schema: this.schema,
          onPoolError: databasePoolError('payment'),
        }),
      });
    }
    return this.instance;
  }

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      try {
        await this.client.$connect();
      } catch (error) {
        throw new Error(
          `PaymentPrismaService failed to connect to database: ${sanitizeDatabaseErrorMessage(error)}`,
        );
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.instance) await this.instance.$disconnect();
  }
}
