import {
  Global,
  Module,
  type DynamicModule,
  type InjectionToken,
  type ModuleMetadata,
  type OptionalFactoryDependency,
  type Provider,
} from '@nestjs/common';
import { SessionRevocationService } from './session-revocation.service.js';
import {
  SESSION_STATUS_CHECKER,
  type SessionCacheStore,
  type SessionRevocationOptions,
  type SessionStatusAuthority,
} from './session-revocation.types.js';

export interface SessionRevocationModuleFactoryResult {
  cache?: SessionCacheStore;
  authority?: SessionStatusAuthority;
  options?: SessionRevocationOptions;
}

export interface SessionRevocationModuleAsyncOptions {
  imports?: ModuleMetadata['imports'];
  inject?: Array<InjectionToken | OptionalFactoryDependency>;
  useFactory: (
    ...args: any[]
  ) =>
    | SessionRevocationModuleFactoryResult
    | Promise<SessionRevocationModuleFactoryResult>;
}

/**
 * Global NestJS module registering `SESSION_STATUS_CHECKER` (`SessionRevocationService`)
 * across an entire microservice or API Gateway so `GatewayAuthMiddleware` and `JwtAuthGuard`
 * automatically enforce session revocation without duplicating providers in every feature module.
 */
@Global()
@Module({})
export class SessionRevocationModule {
  static forRootAsync(
    options: SessionRevocationModuleAsyncOptions,
  ): DynamicModule {
    const checkerProvider: Provider = {
      provide: SESSION_STATUS_CHECKER,
      inject: options.inject ?? [],
      useFactory: async (...args: any[]) => {
        const resolved = await options.useFactory(...args);
        return new SessionRevocationService(
          resolved.cache,
          resolved.authority,
          resolved.options,
        );
      },
    };

    return {
      module: SessionRevocationModule,
      imports: options.imports ?? [],
      providers: [checkerProvider],
      exports: [SESSION_STATUS_CHECKER],
    };
  }
}
