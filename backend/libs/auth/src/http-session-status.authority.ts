import {
  DEFAULT_SESSION_STATUS_TIMEOUT_MS,
  type SessionStatusAuthority,
  type SessionStatusAuthorityInput,
  type SessionStatusAuthorityResponse,
} from './session-revocation.types.js';

export interface HttpSessionStatusAuthorityOptions {
  authServiceUrl: string;
  internalSecret: string;
  timeoutMs?: number;
  apiPrefix?: string;
  fetchImpl?: typeof fetch;
}

/**
 * HTTP adapter for querying Auth Service's internal session status endpoint:
 * `POST /api/v1/internal/auth/session-status`.
 *
 * Throws on any transport, timeout, HTTP error, or malformed response so that
 * `SessionRevocationService` fails closed.
 */
export class HttpSessionStatusAuthority implements SessionStatusAuthority {
  private readonly endpointUrl: string;
  private readonly internalSecret: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpSessionStatusAuthorityOptions) {
    const base = options.authServiceUrl.replace(/\/+$/, '');
    const prefix = (options.apiPrefix ?? 'api/v1').replace(/^\/+|\/+$/g, '');
    this.endpointUrl = `${base}/${prefix}/internal/auth/session-status`;
    this.internalSecret = options.internalSecret;
    this.timeoutMs =
      options.timeoutMs && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_SESSION_STATUS_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async inspectSession(
    input: SessionStatusAuthorityInput,
  ): Promise<SessionStatusAuthorityResponse> {
    if (!this.internalSecret) {
      throw new Error('INTERNAL_SERVICE_SECRET is not configured');
    }

    const response = await this.fetchImpl(this.endpointUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-secret': this.internalSecret,
      },
      body: JSON.stringify({
        accountId: input.accountId,
        userId: input.userId,
        sid: input.sid,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new Error(
        `Auth session-status endpoint returned HTTP ${response.status}`,
      );
    }

    const envelope = (await response.json()) as {
      data?: Partial<SessionStatusAuthorityResponse>;
    };

    if (!envelope?.data || typeof envelope.data.active !== 'boolean') {
      throw new Error('Invalid session-status response envelope');
    }

    return {
      active: envelope.data.active,
      createdAtMs:
        typeof envelope.data.createdAtMs === 'number'
          ? envelope.data.createdAtMs
          : undefined,
      expiresAtMs:
        typeof envelope.data.expiresAtMs === 'number'
          ? envelope.data.expiresAtMs
          : undefined,
    };
  }
}

export interface OptionalHttpSessionStatusAuthorityOptions {
  authServiceUrl?: string;
  internalSecret?: string;
  timeoutMs?: number;
  apiPrefix?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Safely creates an `HttpSessionStatusAuthority` when both `authServiceUrl` and
 * `internalSecret` are configured. Returns `undefined` otherwise so services do not
 * crash at startup in minimal test environments while still failing closed on requests.
 */
export function createOptionalHttpSessionStatusAuthority(
  options: OptionalHttpSessionStatusAuthorityOptions,
): SessionStatusAuthority | undefined {
  const authServiceUrl = options.authServiceUrl?.trim();
  const internalSecret = options.internalSecret?.trim();
  if (!authServiceUrl || !internalSecret) {
    return undefined;
  }
  return new HttpSessionStatusAuthority({
    authServiceUrl,
    internalSecret,
    timeoutMs: options.timeoutMs,
    apiPrefix: options.apiPrefix,
    fetchImpl: options.fetchImpl,
  });
}
