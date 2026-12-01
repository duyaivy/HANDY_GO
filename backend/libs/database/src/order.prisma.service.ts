import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
  sanitizeDatabaseErrorMessage,
} from './pool.config.js';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/order-client';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class OrderPrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  public readonly schema: string;

  constructor() {
    const { connectionString, schema } = resolveServiceDatabaseConfig('order', 'order_service');
    const adapter = new PrismaPg(databasePoolConfig(connectionString, 'order'), {
      schema,
      onPoolError: databasePoolError('order'),
    });
    super({ adapter });

    this.schema = schema;
  }

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      try {
        await this.$connect();
      } catch (error) {
        throw new Error(
          `OrderPrismaService failed to connect to database: ${sanitizeDatabaseErrorMessage(error)}`,
        );
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
