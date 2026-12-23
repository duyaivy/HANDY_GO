import { Global, Module, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { RabbitMQModule } from '@app/rabbitmq';
import { AuthDatabaseModule, AuthPrismaService } from '@app/database';
import {
  AuthModule,
  AuthSignerModule,
  SESSION_CACHE_STORE,
  SESSION_STATUS_AUTHORITY,
  SESSION_STATUS_CHECKER,
  SessionRevocationService,
  type SessionStatusAuthority,
} from '@app/auth';
import { RedisModule, RedisService } from '@app/redis';
import { OutboxPublisherService, OutboxRepository } from '@app/common';
import { RateLimiterService } from './rate-limit/rate-limiter.service.js';
import { PostgresThrottlerStorage } from './rate-limit/postgres-throttler-storage.js';
import { LoginLockoutService } from './security/login-lockout.service.js';
import { SessionService } from './session/session.service.js';
import { UserTrustClient } from './rpc/user-trust.client.js';
import { AuthSeedService } from './seed/auth-seed.service.js';
import { AuthOutboxRepository } from './outbox/auth-outbox.repository.js';
import {
  BcryptPasswordHasher,
  PASSWORD_HASHER,
} from './security/password-hasher.js';

@Global()
@Module({
  imports: [
    RabbitMQModule,
    // RPC client riêng để giao tiếp với user-trust-service
    // Tách biệt với global RABBITMQ_CLIENT (chỉ dùng để emit events)
    ClientsModule.register([
      {
        name: 'USER_TRUST_RPC_CLIENT',
        transport: Transport.RMQ,
        options: {
          urls: [
            process.env.RABBITMQ_URL ?? 'amqp://handygo:handygo@localhost:5672',
          ],
          queue: 'user-trust-service',
          queueOptions: { durable: true },
        },
      },
    ]),
    AuthDatabaseModule,
    RedisModule,
    AuthModule,
    AuthSignerModule,
    ThrottlerModule.forRootAsync({
      imports: [AuthDatabaseModule],
      inject: [AuthPrismaService],
      useFactory: (db: AuthPrismaService) => ({
        throttlers: [
          {
            name: 'default',
            ttl: 60000,
            limit: 30,
          },
        ],
        storage: new PostgresThrottlerStorage(db),
      }),
    }),
  ],
  providers: [
    {
      provide: SESSION_CACHE_STORE,
      useExisting: RedisService,
    },
    {
      provide: SESSION_STATUS_AUTHORITY,
      inject: [ModuleRef],
      useFactory: (moduleRef: ModuleRef): SessionStatusAuthority => ({
        inspectSession: (input) =>
          moduleRef
            .get(SessionService, { strict: false })
            .inspectAccessSession(input),
      }),
    },
    SessionRevocationService,
    SessionService,
    {
      provide: SESSION_STATUS_CHECKER,
      useExisting: SessionRevocationService,
    },
    UserTrustClient,
    AuthSeedService,
    AuthOutboxRepository,
    {
      provide: OutboxRepository,
      useClass: AuthOutboxRepository,
    },
    OutboxPublisherService,
    RateLimiterService,
    LoginLockoutService,
    BcryptPasswordHasher,
    {
      provide: PASSWORD_HASHER,
      useClass: BcryptPasswordHasher,
    },
  ],
  exports: [
    RabbitMQModule,
    AuthDatabaseModule,
    RedisModule,
    AuthModule,
    AuthSignerModule,
    SessionRevocationService,
    SESSION_STATUS_CHECKER,
    SessionService,
    UserTrustClient,
    AuthSeedService,
    AuthOutboxRepository,
    OutboxRepository,
    OutboxPublisherService,
    RateLimiterService,
    LoginLockoutService,
    BcryptPasswordHasher,
    PASSWORD_HASHER,
  ],
})
export class AuthCommonModule implements OnModuleInit {
  constructor(private readonly sessionRevocation: SessionRevocationService) {}

  onModuleInit(): void {
    // Publish a sync barrier on auth-service startup (retried automatically on Redis ready)
    // so pre-restart cached active sessions cannot mask revocations lost across a crash/restart.
    void this.sessionRevocation.markCacheSyncBarrier();
  }
}
