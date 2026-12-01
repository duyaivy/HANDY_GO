import { PrismaClient } from '@prisma/message-client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  databasePoolConfig,
  databasePoolError,
  resolveServiceDatabaseConfig,
} from '../../../libs/database/src/pool.config.js';

export class MessagePrisma extends PrismaClient {
  public readonly schema: string;

  constructor(url = process.env.DATABASE_URL_MESSAGE?.trim()) {
    const { connectionString, schema } = resolveServiceDatabaseConfig(
      'message',
      'message',
      url,
    );
    super({
      adapter: new PrismaPg(databasePoolConfig(connectionString, 'message'), {
        schema,
        onPoolError: databasePoolError('message'),
      }),
    });
    this.schema = schema;
  }
}
