import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
  sanitizeDatabaseErrorMessage,
} from './pool.config.js';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/matching-client';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class MatchingPrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  public readonly schema: string;

  constructor() {
    const { connectionString, schema } = resolveServiceDatabaseConfig(
      'matching',
      'matching_service',
    );
    const adapter = new PrismaPg(databasePoolConfig(connectionString, 'matching'), {
      schema,
      onPoolError: databasePoolError('matching'),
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
          `MatchingPrismaService failed to connect to database: ${sanitizeDatabaseErrorMessage(error)}`,
        );
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
