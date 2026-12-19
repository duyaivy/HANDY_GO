export interface PublicRouteRule {
  path: string;
  methods?: readonly string[];
  match: 'exact' | 'prefix' | 'regex';
  pattern?: RegExp;
}

export const PUBLIC_ROUTE_RULES: readonly PublicRouteRule[] = [
  { path: '/api/v1/payments/topups/vnpay/ipn', methods: ['GET'], match: 'exact' },
  { path: '/api/v1/payments/topups/vnpay/return', methods: ['GET'], match: 'exact' },
  // Auth endpoints (exact match, POST only)
  { path: '/api/v1/auth/login', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/register', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/verify-email', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/resend-otp', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/refresh', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/logout', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/forgot-password', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/verify-reset-otp', methods: ['POST'], match: 'exact' },
  { path: '/api/v1/auth/reset-password', methods: ['POST'], match: 'exact' },

  // Catalog & categories & services (prefix match, GET/HEAD only)
  { path: '/api/v1/catalog', methods: ['GET', 'HEAD'], match: 'prefix' },
  { path: '/api/v1/categories', methods: ['GET', 'HEAD'], match: 'prefix' },
  { path: '/api/v1/services', methods: ['GET', 'HEAD'], match: 'prefix' },

  // Public Guest Worker Discovery & Profiles (exact/regex match, GET/HEAD only)
  {
    path: '/api/v1/public/services/worker-counts',
    methods: ['GET', 'HEAD'],
    match: 'exact',
  },
  {
    path: '/api/v1/public/services/:serviceId/workers',
    methods: ['GET', 'HEAD'],
    match: 'regex',
    pattern: /^\/api\/v1\/public\/services\/[^/]+\/workers$/,
  },
  {
    path: '/api/v1/public/services/:serviceId/reviews',
    methods: ['GET', 'HEAD'],
    match: 'regex',
    pattern: /^\/api\/v1\/public\/services\/[^/]+\/reviews$/,
  },
  {
    path: '/api/v1/public/workers/:id',
    methods: ['GET', 'HEAD'],
    match: 'regex',
    pattern: /^\/api\/v1\/public\/workers\/[^/]+$/,
  },
  {
    path: '/api/v1/public/workers/:id/reviews',
    methods: ['GET', 'HEAD'],
    match: 'regex',
    pattern: /^\/api\/v1\/public\/workers\/[^/]+\/reviews$/,
  },

  // Infrastructure & Dev Tooling
  // Only the exact GET/HEAD /health liveness probe is public; subroutes like /health/ai require auth.
  { path: '/health', methods: ['GET', 'HEAD'], match: 'exact' },
  { path: '/docs', match: 'prefix' },
  { path: '/docs-json', match: 'prefix' },
  { path: '/favicon.ico', match: 'prefix' },
  { path: '/dev', match: 'prefix' },
];

export function isPublicRoute(pathname: string, method: string): boolean {
  const normalizedPath = pathname.split('?')[0] ?? '';
  const normalizedMethod = method.toUpperCase();

  for (const rule of PUBLIC_ROUTE_RULES) {
    const matchesPath =
      rule.match === 'exact'
        ? normalizedPath === rule.path
        : rule.match === 'regex'
          ? Boolean(rule.pattern?.test(normalizedPath))
          : normalizedPath === rule.path ||
            normalizedPath.startsWith(`${rule.path}/`);

    if (!matchesPath) {
      continue;
    }

    if (!rule.methods || rule.methods.length === 0) {
      return true;
    }

    if (rule.methods.some((m) => m.toUpperCase() === normalizedMethod)) {
      return true;
    }
  }

  return false;
}
