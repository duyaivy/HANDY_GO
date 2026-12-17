import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import {
  rewriteIdentityVerifyPath,
  SERVICE_ROUTES,
} from './proxy.constants.js';

describe('AI identity proxy route', () => {
  const route = SERVICE_ROUTES.find((serviceRoute) => serviceRoute.upstreamName === 'ai-service');

  it('configures direct 1:1 passthrough without path rewriting', () => {
    expect(route).toBeDefined();
    expect(route?.pathRewrite).toBeUndefined();
  });

  it('includes OCR prefixes for AI service and excludes identity prefixes', () => {
    expect(route?.prefixes).toContain('/api/v1/ocr');
    expect(route?.prefixes).toContain('/ocr');
    expect(route?.prefixes).not.toContain('/api/v1/identity');
    expect(route?.prefixes).not.toContain('/api/identity');
  });

  it('routes /api/v1/admin/kyc-cases to user-trust-service', () => {
    const userTrustRoute = SERVICE_ROUTES.find(
      (r) => r.upstreamName === 'user-trust-service',
    );
    expect(userTrustRoute?.prefixes).toContain('/api/v1/admin/kyc-cases');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/admin/worker-registrations');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/admin/reviews');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/workers');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/reviews');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/public/services');
    expect(userTrustRoute?.prefixes).toContain('/api/v1/public/workers');
    expect(
      userTrustRoute?.customMatch?.('/api/v1/orders/a0000000-0000-4000-8000-000000000001/reviews'),
    ).toBe(true);
    expect(
      userTrustRoute?.customMatch?.('/api/v1/orders/a0000000-0000-4000-8000-000000000001/review'),
    ).toBe(true);
  });

  it('correctly isolates bidding subroutes and general request CRUD routes', () => {
    const biddingRoute = SERVICE_ROUTES.find(
      (r) => r.upstreamName === 'bidding-service',
    );
    const orderRoute = SERVICE_ROUTES.find(
      (r) => r.upstreamName === 'order-service',
    );

    expect(biddingRoute).toBeDefined();
    expect(orderRoute).toBeDefined();
    expect(orderRoute?.prefixes).toContain('/api/v1/requests');
    expect(biddingRoute?.prefixes).toContain('/api/v1/bids');
    expect(biddingRoute?.prefixes).not.toContain('/api/v1/requests');

    // customMatch tests for bidding
    expect(biddingRoute?.customMatch?.('/api/v1/bids')).toBe(true);
    expect(biddingRoute?.customMatch?.('/api/v1/bids/123')).toBe(true);
    expect(
      biddingRoute?.customMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/bids',
      ),
    ).toBe(true);
    expect(
      biddingRoute?.customMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/bidding-status',
      ),
    ).toBe(true);

    // General request CRUD routes should NOT match bidding
    expect(biddingRoute?.customMatch?.('/api/v1/requests')).toBe(false);
    expect(
      biddingRoute?.customMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b',
      ),
    ).toBe(false);

    // Candidates aggregation route should be excluded from order-service proxy
    expect(
      orderRoute?.excludeMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/candidates',
      ),
    ).toBe(true);
    expect(
      orderRoute?.excludeMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/candidates?page=1&limit=20',
      ),
    ).toBe(true);
    expect(
      orderRoute?.excludeMatch?.(
        '/api/v1/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b',
      ),
    ).toBe(false);
    expect(orderRoute?.excludeMatch?.('/api/v1/requests')).toBe(false);
  });

  it('routes the admin dispute queue to order-service without excluding it', () => {
    const orderRoute = SERVICE_ROUTES.find(
      (route) => route.upstreamName === 'order-service',
    );
    const path = '/api/v1/admin/orders/disputes';

    expect(orderRoute?.prefixes).toContain('/api/v1/admin/orders');
    expect(path.startsWith('/api/v1/admin/orders/')).toBe(true);
    expect(orderRoute?.excludeMatch?.(path)).toBe(false);
    expect(orderRoute?.pathRewrite).toBeUndefined();
  });

  it('correctly configures tracking-service and real-time SSE streaming route with no timeout', () => {
    const trackingRoute = SERVICE_ROUTES.find(
      (r) => r.upstreamName === 'tracking-service',
    );
    const trackingSseRoute = SERVICE_ROUTES.find(
      (r) => r.upstreamName === 'tracking-service-sse',
    );

    expect(trackingRoute).toBeDefined();
    expect(trackingRoute?.prefixes).toContain('/api/v1/tracking');

    expect(trackingSseRoute).toBeDefined();
    expect(trackingSseRoute?.timeoutMs).toBe(0);
    expect(
      trackingSseRoute?.customMatch?.(
        '/api/v1/tracking/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/live',
      ),
    ).toBe(true);
    expect(
      trackingSseRoute?.customMatch?.(
        '/api/v1/tracking/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/live?lastEventId=abc-123',
      ),
    ).toBe(true);

    // REST endpoints should not match SSE route
    expect(
      trackingSseRoute?.customMatch?.(
        '/api/v1/tracking/requests/69b2d3c0-21a4-4a25-83c9-9486c9da391b/summary',
      ),
    ).toBe(false);
    expect(
      rewriteIdentityVerifyPath('/api/v1/identity/verify?source=mobile', {
        headers: { 'x-user-id': 'user/id' },
      } as Request),
    ).toBe('/api/identity/user%2Fid/verify?source=mobile');
  });
});
