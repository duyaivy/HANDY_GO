import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
  sanitizeDatabaseErrorMessage,
} from '@app/database';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/wallet-client';

@Injectable()
export class WalletPrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WalletPrismaService.name);
  public readonly schema: string;

  constructor() {
    const { connectionString, schema } = resolveServiceDatabaseConfig(
      'wallet',
      'wallet_service',
    );
    super({
      adapter: new PrismaPg(databasePoolConfig(connectionString, 'wallet'), {
        schema,
        onPoolError: databasePoolError('wallet'),
      }),
    });
    this.schema = schema;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log('Connected to wallet PostgreSQL');
    } catch (error) {
      const message = sanitizeDatabaseErrorMessage(error);
      this.logger.error(`Wallet database connection failed: ${message}`);
      throw new Error(`Wallet database connection failed: ${message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
