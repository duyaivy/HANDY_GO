import type { Request } from 'express';

export interface ServiceRouteConfig {
  upstreamName: string;
  envKey: string;
  prefixes: readonly string[];
  pathRewrite?: (path: string, req: Request) => string;
  timeoutEnvKey?: string;
  timeoutMs?: number;
  customMatch?: (pathname: string) => boolean;
  excludeMatch?: (pathname: string) => boolean;
}

export function rewriteIdentityVerifyPath(
  path: string,
  req: Request,
): string {
  const userId = req.headers['x-user-id'];
  const queryIndex = path.indexOf('?');
  const query = queryIndex >= 0 ? path.slice(queryIndex) : '';
  return typeof userId === 'string' && userId
    ? `/api/identity/${encodeURIComponent(userId)}/verify${query}`
    : `/api/identity/verify${query}`;
}

export const SERVICE_ROUTES: readonly ServiceRouteConfig[] = [
  {
    upstreamName: 'auth-service',
    envKey: 'AUTH_SERVICE_URL',
    prefixes: ['/api/v1/auth'],
  },
  {
    upstreamName: 'user-trust-service',
    envKey: 'USER_TRUST_SERVICE_URL',
    prefixes: [
      '/api/v1/users',
      '/api/v1/admin/users',
      '/api/v1/admin/kyc-cases',
      '/api/v1/admin/worker-registrations',
      '/api/v1/admin/reviews',
      '/api/v1/workers',
      '/api/v1/reviews',
      '/api/v1/public/services',
      '/api/v1/public/workers',
    ],
    customMatch: (pathname: string) =>
      /^\/api\/v1\/orders\/[^/?#]+\/reviews?(\/.*)?(\?.*)?$/.test(pathname),
  },
  {
    upstreamName: 'ai-service-identity',
    envKey: 'AI_SERVICE_URL',
    prefixes: ['/api/v1/identity/verify'],
    timeoutEnvKey: 'AI_SERVICE_TIMEOUT_MS',
    pathRewrite: rewriteIdentityVerifyPath,
  },
  {
    upstreamName: 'ai-service',
    envKey: 'AI_SERVICE_URL',
    prefixes: ['/api/v1/ocr', '/ocr'],
    timeoutEnvKey: 'AI_SERVICE_TIMEOUT_MS',
  },
  {
    upstreamName: 'catalog-service',
    envKey: 'CATALOG_SERVICE_URL',
    prefixes: ['/api/v1/catalog', '/api/v1/categories', '/api/v1/services'],
  },
  {
    upstreamName: 'bidding-service-sse',
    envKey: 'BIDDING_SERVICE_URL',
    prefixes: [],
    timeoutMs: 0,
    customMatch: (pathname: string) =>
      /^\/api\/v1\/bids\/requests\/[^/?#]+\/events(\/.*)?(\?.*)?$/.test(
        pathname,
      ),
  },
  {
    upstreamName: 'bidding-service',
    envKey: 'BIDDING_SERVICE_URL',
    prefixes: ['/api/v1/bids'],
    customMatch: (pathname: string) =>
      pathname === '/api/v1/bids' ||
      pathname.startsWith('/api/v1/bids/') ||
      pathname.startsWith('/api/v1/bids?') ||
      /^\/api\/v1\/requests\/[^/?#]+\/(bids|bidding-status)(\/.*)?(\?.*)?$/.test(
        pathname,
      ),
  },
  {
    upstreamName: 'order-service',
    envKey: 'ORDER_SERVICE_URL',
    prefixes: [
      '/api/v1/orders',
      '/api/v1/service-requests',
      '/api/v1/booking-proposals',
      '/api/v1/admin/orders',
      '/api/v1/admin/dashboard',
      '/api/v1/requests',
    ],
    excludeMatch: (pathname: string) =>
      /^\/api\/v1\/requests\/[^/?#]+\/candidates(\/.*)?(\?.*)?$/.test(
        pathname,
      ) ||
      /^\/api\/v1\/orders\/[^/?#]+\/reviews?(\/.*)?(\?.*)?$/.test(pathname),
  },
  {
    upstreamName: 'matching-service',
    envKey: 'MATCHING_SERVICE_URL',
    prefixes: ['/api/v1/matching'],
  },
  {
    upstreamName: 'payment-service',
    envKey: 'PAYMENT_SERVICE_URL',
    prefixes: ['/api/v1/payments'],
  },
  {
    upstreamName: 'notification-service',
    envKey: 'NOTIFICATION_SERVICE_URL',
    prefixes: ['/api/v1/notifications'],
  },
  {
    upstreamName: 'wallet-service',
    envKey: 'WALLET_SERVICE_URL',
    prefixes: ['/api/v1/wallets'],
  },
  {
    upstreamName: 'tracking-service-sse',
    envKey: 'TRACKING_SERVICE_URL',
    prefixes: [],
    timeoutMs: 0,
    customMatch: (pathname: string) =>
      /^\/api\/v1\/tracking\/requests\/[^/?#]+\/live(\/.*)?(\?.*)?$/.test(
        pathname,
      ),
  },
  {
    upstreamName: 'tracking-service',
    envKey: 'TRACKING_SERVICE_URL',
    prefixes: ['/api/v1/tracking'],
  },
] as const;

export const UPSTREAM_SERVICE_URLS = SERVICE_ROUTES.map(
  (route) => route.envKey,
);
