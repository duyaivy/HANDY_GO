import type { ConfigService } from '@app/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogPricingClient } from './catalog-pricing.client.js';

const client = new CatalogPricingClient({
  get: () => 'http://catalog-service:3003',
  internalServiceSecret: 'test-internal-secret',
} as unknown as ConfigService);
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('Catalog pricing authority', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['0', '250000'])('reads the authoritative fee %s for an enabled request', async (fee) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      data: { id, isActive: true, basePriceMin: 150000, basePriceMax: 450000, inspectionFee: fee },
    })));
    await expect(client.getServicePricing(id)).resolves.toMatchObject({ inspectionFee: Number(fee) });
  });


  it('reads the minimum through the internal service contract', async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        data: { isActive: true, basePriceMin: 150000, basePriceMax: 450000 },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(client.getMinimumPrice(id)).resolves.toBe(150000);
    expect(fetch).toHaveBeenCalledWith(
      new URL(
        `http://catalog-service:3003/api/v1/internal/services/${id}/pricing`,
      ),
      expect.objectContaining({
        headers: { 'x-internal-secret': 'test-internal-secret' },
      }),
    );
  });

  it.each([
    { isActive: true, basePriceMin: null, basePriceMax: 450000 },
    { isActive: true, basePriceMin: 150000.01, basePriceMax: 450000 },
    { isActive: true, basePriceMin: 150000, basePriceMax: 150000 },
    { isActive: false, basePriceMin: 150000, basePriceMax: 450000 },
  ])('rejects invalid or inactive pricing (%j)', async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data })));
    await expect(client.getMinimumPrice(id)).rejects.toMatchObject({
      status: 400,
      response: { code: 'CATALOG_PRICE_UNAVAILABLE' },
    });
  });

  it('fetches full pricing and service name via getServicePricing and returns null on 404', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            id,
            name: 'Sửa máy lạnh',
            isActive: true,
            basePriceMin: 150000,
            basePriceMax: 450000,
          },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(client.getServicePricing(id)).resolves.toEqual({
      id,
      name: 'Sửa máy lạnh',
      isActive: true,
      basePriceMin: 150000,
      basePriceMax: 450000,
    });
    await expect(client.getServicePricing(id)).resolves.toBeNull();
  });

  it('distinguishes missing services and Catalog outages', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockRejectedValueOnce(new Error('connection failed')),
    );
    await expect(client.getMinimumPrice(id)).rejects.toMatchObject({
      status: 400,
    });
    await expect(client.getMinimumPrice(id)).rejects.toMatchObject({
      status: 503,
    });
  });
});
