import crypto from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Module,
  type INestApplication,
  type MiddlewareConsumer,
  type NestModule,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const keyPair = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

vi.hoisted(() => {
  process.env.AUTH_SERVICE_URL ??= 'http://127.0.0.1:3001';
  process.env.USER_TRUST_SERVICE_URL ??= 'http://127.0.0.1:3002';
  process.env.AI_SERVICE_URL ??= 'http://127.0.0.1:8000';
  process.env.CATALOG_SERVICE_URL ??= 'http://127.0.0.1:3003';
  process.env.ORDER_SERVICE_URL ??= 'http://127.0.0.1:3004';
  process.env.BIDDING_SERVICE_URL ??= 'http://127.0.0.1:3005';
  process.env.MATCHING_SERVICE_URL ??= 'http://127.0.0.1:3006';
  process.env.PAYMENT_SERVICE_URL ??= 'http://127.0.0.1:3007';
  process.env.WALLET_SERVICE_URL ??= 'http://127.0.0.1:3008';
  process.env.TRACKING_SERVICE_URL ??= 'http://127.0.0.1:3009';
  process.env.NOTIFICATION_SERVICE_URL ??= 'http://127.0.0.1:3010';
  process.env.CLOUDINARY_CLOUD_NAME ??= 'mock_cloud';
  process.env.CLOUDINARY_API_KEY ??= 'mock_key';
  process.env.CLOUDINARY_API_SECRET ??= 'mock_secret';
  process.env.PUBLIC_RATE_LIMIT_PER_MIN = '40';
});

import { AuthModule, JwtAuthGuard, PermissionsGuard } from '@app/auth';
import { ConfigService } from '@app/config';
import { UserTrustPrismaService } from '@app/database';
import { GatewayAuthMiddleware } from './auth/gateway-auth.middleware.js';
import { ProxyMiddleware } from './proxy/index.js';
import { RateLimitMiddleware } from './rate-limit/index.js';
import { CatalogClient } from '../../user-trust-service/src/clients/catalog.client.js';
import { PublicWorkersController } from '../../user-trust-service/src/public/public-workers.controller.js';
import { PublicWorkersService } from '../../user-trust-service/src/public/public-workers.service.js';

const SERVICE_ID = '00000000-0000-4000-8000-000000000001';
const SERVICE_ID_2 = '00000000-0000-4000-8000-000000000002';
const INACTIVE_CATEGORY_SERVICE_ID = '00000000-0000-4000-8000-000000000003';
const UNKNOWN_SERVICE_ID = '00000000-0000-4000-8000-000000000004';
const INCOMPLETE_CATALOG_SERVICE_ID = '00000000-0000-4000-8000-000000000005';
const SERVICE_REVIEWS = `/api/v1/public/services/${SERVICE_ID}/reviews`;
const WORKER_PROFILE_ID = '10000000-0000-4000-8000-000000000011';
const WORKER_USER_ID = '20000000-0000-4000-8000-000000000012';
const CUSTOMER_USER_ID = '30000000-0000-4000-8000-000000000033';

const RAW_WORKER_NAME = 'Trần Văn Thợ';
const RAW_CUSTOMER_NAME = 'Lê Thị Khách';
const RAW_PHONE = '0912345678';
const RAW_EMAIL = 'thodien.secret@gmail.com';
const RAW_STREET = '123 Nguyễn Trãi';

describe('API Gateway -> user-trust-service Public Guest HTTP flow & PII protection', () => {
  let userTrustApp: INestApplication;
  let gatewayApp: INestApplication;
  let gatewayOrigin: string;
  let catalogServer: Server;

  beforeAll(async () => {
    process.env.JWT_PUBLIC_KEY = keyPair.publicKey;
    process.env.JWT_PRIVATE_KEY = keyPair.privateKey;

    catalogServer = createServer((req, res) => {
      const id = req.url?.split('/').at(-1);
      if (id === UNKNOWN_SERVICE_ID) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' }).end(JSON.stringify({
        data: {
          id,
          name: 'Sửa điện dân dụng',
          isActive: id !== SERVICE_ID_2,
          category: {
            isActive: id === INCOMPLETE_CATALOG_SERVICE_ID ? undefined : id !== INACTIVE_CATEGORY_SERVICE_ID,
          },
        },
      }));
    });
    catalogServer.listen(0, '127.0.0.1');
    await once(catalogServer, 'listening');
    const catalogOrigin = `http://127.0.0.1:${(catalogServer.address() as AddressInfo).port}`;

    const dbMock = {
      $transaction: vi.fn((run) => run(dbMock)),
      workerServiceOffering: {
        groupBy: vi.fn().mockResolvedValue([
          { serviceId: SERVICE_ID, _count: { workerProfileId: 3 } },
        ]),
      },
      workerProfile: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: WORKER_PROFILE_ID,
            userId: WORKER_USER_ID,
            status: 'verified',
            completedOrderCount: 18,
            user: {
              fullName: RAW_WORKER_NAME,
              avatarUrl: null,
            },
            serviceOfferings: [
              {
                title: `Thợ sửa điện ${RAW_PHONE}`,
                experienceYears: 6,
              },
            ],
            serviceAreas: [
              {
                areaLabel: null,
                address: `${RAW_STREET}, Quận 1, TP. Hồ Chí Minh`,
                latitude: 10.7769,
                longitude: 106.7009,
                radiusKm: 10,
              },
            ],
          },
        ]),
        findFirst: vi.fn().mockResolvedValue({
          id: WORKER_PROFILE_ID,
          userId: WORKER_USER_ID,
          status: 'verified',
          completedOrderCount: 18,
          verifiedAt: new Date('2026-01-01T00:00:00Z'),
          createdAt: new Date('2025-12-01T00:00:00Z'),
          user: {
            fullName: RAW_WORKER_NAME,
            avatarUrl: null,
            customerProfile: {
              bio: `Kinh nghiệm 6 năm, email ${RAW_EMAIL} hoặc ${RAW_PHONE}`,
            },
          },
          serviceOfferings: [
            {
              id: 'off-1',
              serviceId: SERVICE_ID,
              title: 'Sửa điện dân dụng',
              description: `Gọi ngay ${RAW_PHONE}`,
              experienceYears: 6,
              isActive: true,
            },
          ],
          serviceAreas: [
            {
              areaLabel: null,
              address: `${RAW_STREET}, Quận 1, TP. Hồ Chí Minh`,
              radiusKm: 10,
            },
          ],
        }),
      },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: WORKER_PROFILE_ID }]),
      workerReview: {
        groupBy: vi.fn(async ({ where }) => [
          { workerUserId: WORKER_USER_ID, rating: 5, _count: { rating: where.serviceId ? 1 : 2 } },
        ]),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'rev-1',
            serviceId: SERVICE_ID,
            serviceName: 'Sửa điện dân dụng',
            rating: 5,
            attitudeRating: 'good',
            qualityRating: 'good',
            speedRating: 'fast',
            comment: `Thợ làm rất tốt, liên hệ ${RAW_EMAIL}`,
            isEdited: false,
            editedAt: null,
            createdAt: new Date('2026-05-01T00:00:00Z'),
            media: [],
            worker: { fullName: RAW_WORKER_NAME, workerProfile: { id: WORKER_PROFILE_ID } },
          },
        ]),
        count: vi.fn(async ({ where }) => where.comment ? 0 : 1),
      },
    };

    @Module({
      imports: [AuthModule],
      controllers: [PublicWorkersController],
      providers: [
        PublicWorkersService,
        CatalogClient,
        {
          provide: ConfigService,
          useValue: {
            internalServiceSecret: 'unit-secret',
            upstreamTimeoutMs: 5000,
            get: (key: string) => key === 'CATALOG_SERVICE_URL' ? catalogOrigin : undefined,
          },
        },
        { provide: UserTrustPrismaService, useValue: dbMock },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
      ],
    })
    class TestUserTrustModule {}

    const userTrustModuleRef = await Test.createTestingModule({
      imports: [TestUserTrustModule],
    }).compile();

    userTrustApp = userTrustModuleRef.createNestApplication();
    userTrustApp.setGlobalPrefix('api/v1');
    userTrustApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await userTrustApp.init();
    await userTrustApp.listen(0, '127.0.0.1');
    const userTrustPort = (userTrustApp.getHttpServer().address() as AddressInfo).port;
    const userTrustOrigin = `http://127.0.0.1:${userTrustPort}`;

    @Module({
      imports: [AuthModule],
      providers: [
        {
          provide: ConfigService,
          useValue: {
            internalServiceSecret: 'unit-secret',
            upstreamTimeoutMs: 5000,
            get: (key: string) =>
              key === 'PUBLIC_RATE_LIMIT_PER_MIN' ? '40' : undefined,
            getUrl: (key: string) =>
              key === 'USER_TRUST_SERVICE_URL'
                ? userTrustOrigin
                : 'http://127.0.0.1:1',
          },
        },
        RateLimitMiddleware,
        GatewayAuthMiddleware,
        ProxyMiddleware,
      ],
    })
    class TestGatewayModule implements NestModule {
      configure(consumer: MiddlewareConsumer): void {
        consumer
          .apply(RateLimitMiddleware, GatewayAuthMiddleware, ProxyMiddleware)
          .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
      }
    }

    const gatewayModuleRef = await Test.createTestingModule({
      imports: [TestGatewayModule],
    }).compile();

    gatewayApp = gatewayModuleRef.createNestApplication();
    await gatewayApp.init();
    await gatewayApp.listen(0, '127.0.0.1');
    const gatewayPort = (gatewayApp.getHttpServer().address() as AddressInfo).port;
    gatewayOrigin = `http://127.0.0.1:${gatewayPort}`;
  });

  afterAll(async () => {
    await gatewayApp?.close();
    await userTrustApp?.close();
    if (catalogServer?.listening) {
      await new Promise<void>((resolve, reject) => catalogServer.close((error) => error ? reject(error) : resolve()));
    }
  });

  function assertNoPiiLeaked(payload: unknown) {
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain(RAW_WORKER_NAME);
    expect(serialized).not.toContain(RAW_CUSTOMER_NAME);
    expect(serialized).not.toContain(CUSTOMER_USER_ID);
    expect(serialized).not.toContain(RAW_PHONE);
    expect(serialized).not.toContain(RAW_EMAIL);
    expect(serialized).not.toContain(RAW_STREET);
    expect(serialized).not.toContain('10.7769');
    expect(serialized).not.toContain('106.7009');
  }

  it('allows guest access without JWT to all 4 public endpoints and masks all PII', async () => {
    const countsRes = await fetch(
      `${gatewayOrigin}/api/v1/public/services/worker-counts?serviceIds=${SERVICE_ID},${SERVICE_ID_2}`,
    );
    expect(countsRes.status).toBe(200);
    const countsJson = (await countsRes.json()) as any;
    expect(countsJson.data.counts[SERVICE_ID]).toBe(3);
    expect(countsJson.data.counts[SERVICE_ID_2]).toBe(0);
    assertNoPiiLeaked(countsJson);

    const listRes = await fetch(
      `${gatewayOrigin}/api/v1/public/services/${SERVICE_ID}/workers?latitude=10.7769&longitude=106.7009&sortBy=rating&page=1&limit=10`,
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as any;
    expect(listJson.data.total).toBe(1);
    expect(listJson.data.items[0].displayName).toBe('T*** V*** T***');
    expect(listJson.data.items[0].serviceAreas).toEqual([
      { areaLabel: null, radiusKm: 10 },
    ]);
    assertNoPiiLeaked(listJson);

    const areaFilterRes = await fetch(
      `${gatewayOrigin}/api/v1/public/services/${SERVICE_ID}/workers?area=Qu%E1%BA%ADn%201`,
    );
    expect(areaFilterRes.status).toBe(400);

    const profileRes = await fetch(
      `${gatewayOrigin}/api/v1/public/workers/${WORKER_PROFILE_ID}`,
    );
    expect(profileRes.status).toBe(200);
    const profileJson = (await profileRes.json()) as any;
    expect(profileJson.data.displayName).toBe('T*** V*** T***');
    expect(profileJson.data.stats.averageRating).toBe(5);
    expect(profileJson.data.stats.ratingCount).toBe(2);
    assertNoPiiLeaked(profileJson);

    const reviewsRes = await fetch(
      `${gatewayOrigin}/api/v1/public/workers/${WORKER_PROFILE_ID}/reviews?rating=5&serviceId=${SERVICE_ID}`,
    );
    expect(reviewsRes.status).toBe(200);
    const reviewsJson = (await reviewsRes.json()) as any;
    expect(reviewsJson.data).toHaveLength(1);
    expect(reviewsJson.data[0].reviewer.displayName).toBe('Khách hàng ẩn danh');
    expect(reviewsJson.data[0].serviceName).toBe('Sửa điện dân dụng');
    assertNoPiiLeaked(reviewsJson);
  });

  it('serves public service reviews through the gateway without JWT', async () => {
    const res = await fetch(`${gatewayOrigin}${SERVICE_REVIEWS}?rating=5&hasComment=false&hasMedia=false`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      data: [{
        id: 'rev-1',
        serviceId: SERVICE_ID,
        serviceName: 'Sửa điện dân dụng',
        comment: null,
        worker: { id: WORKER_PROFILE_ID, displayName: 'T*** V*** T***', isVerified: true },
        reviewer: { displayName: 'Khách hàng ẩn danh' },
        media: [],
      }],
      stats: { ratingCount: 1, commentCount: 0, mediaCount: 0 },
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    assertNoPiiLeaked(body);
    expect(JSON.stringify(body)).not.toContain(WORKER_USER_ID);

    const head = await fetch(`${gatewayOrigin}${SERVICE_REVIEWS}`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it.each([
    '/api/v1/public/services/invalid/reviews',
    `${SERVICE_REVIEWS}?rating=6`,
    `${SERVICE_REVIEWS}?page=0`,
    `${SERVICE_REVIEWS}?page=1.5`,
    `${SERVICE_REVIEWS}?limit=51`,
    `${SERVICE_REVIEWS}?sortBy=invalid`,
    `${SERVICE_REVIEWS}?hasComment=yes`,
    `${SERVICE_REVIEWS}?hasMedia=`,
    `${SERVICE_REVIEWS}?hasMedia=true&hasMedia=false`,
  ])('returns 400 for %s', async (path) => {
    expect((await fetch(`${gatewayOrigin}${path}`)).status).toBe(400);
  });

  it.each([SERVICE_ID_2, INACTIVE_CATEGORY_SERVICE_ID, UNKNOWN_SERVICE_ID, INCOMPLETE_CATALOG_SERVICE_ID])(
    'returns 404 when catalog service %s is unavailable to the public',
    async (id) => {
      expect((await fetch(`${gatewayOrigin}/api/v1/public/services/${id}/reviews`)).status).toBe(404);
    },
  );

  it('documents service review parameters, response and error codes in Swagger', () => {
    const document = SwaggerModule.createDocument(userTrustApp, new DocumentBuilder().build());
    const operation = document.paths['/api/v1/public/services/{serviceId}/reviews'].get;
    expect(operation?.parameters).toEqual(expect.arrayContaining(
      ['serviceId', 'page', 'limit', 'rating', 'hasComment', 'hasMedia', 'sortBy'].map((name) => expect.objectContaining({ name })),
    ));
    expect(Object.keys(operation?.responses ?? {})).toEqual(['200', '400', '404', '429', '500']);
    expect(document.components?.schemas?.PublicServiceReviewsResponseDto).toMatchObject({
      properties: { data: { type: 'array' }, pagination: {}, stats: {} },
    });
  });

  it('rejects guest access without JWT to private, admin, internal routes and non-GET public methods', async () => {
    const blockedRequests = [
      { method: 'GET', path: `/api/v1/workers/${WORKER_PROFILE_ID}` },
      { method: 'GET', path: '/api/v1/workers/me/profile' },
      { method: 'GET', path: '/api/v1/users/me' },
      { method: 'GET', path: '/api/v1/admin/users' },
      { method: 'GET', path: '/api/v1/internal/workers/batch-summary' },
      { method: 'POST', path: `/api/v1/public/workers/${WORKER_PROFILE_ID}/reviews` },
      { method: 'GET', path: `/api/v1/public/workers/${WORKER_PROFILE_ID}/private` },
      ...['POST', 'PUT', 'PATCH', 'DELETE'].map((method) => ({ method, path: SERVICE_REVIEWS })),
    ];

    for (const req of blockedRequests) {
      const res = await fetch(`${gatewayOrigin}${req.path}`, {
        method: req.method,
      });
      expect(res.status).toBe(401);
    }
  });

  it('enforces rate limiting on /api/v1/public/* and returns 429 when limit is exceeded', async () => {
    let hit429 = false;
    for (let i = 0; i <= 40; i++) {
      const res = await fetch(
        `${gatewayOrigin}${SERVICE_REVIEWS}`,
        { headers: { connection: 'close' } },
      );
      if (res.status === 429) {
        hit429 = true;
        const body = (await res.json()) as any;
        expect(body.statusCode).toBe(429);
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
