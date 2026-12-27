import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { UnauthorizedException } from '@nestjs/common';
import { GatewayAuthMiddleware } from './gateway-auth.middleware.js';
import type {
  TokenVerifierService,
  JwtPayload,
  SessionStatusChecker,
} from '@app/auth';
import type { ConfigService } from '@app/config';

const mockPayload: JwtPayload = {
  sub: 'account-uuid',
  userId: 'user-uuid',
  sid: 'session-uuid',
  roles: ['Customer'],
  permissions: ['profile:read'],
  iss: 'handy-go-auth',
  aud: 'handy-go',
  jti: 'token-uuid',
};

function buildReq(overrides: Partial<Request> = {}): Request {
  return {
    method: 'GET',
    headers: {},
    originalUrl: '/api/v1/orders',
    url: '/api/v1/orders',
    socket: { remoteAddress: '127.0.0.1' },
    ip: '127.0.0.1',
    ...overrides,
  } as unknown as Request;
}

function buildRes(): {
  res: Response;
  json: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn().mockReturnThis();
  const status = vi.fn().mockReturnValue({ json });
  return {
    res: { status, headersSent: false } as unknown as Response,
    json,
    status,
  };
}

describe('GatewayAuthMiddleware (Unit)', () => {
  let middleware: GatewayAuthMiddleware;
  let tokenVerifier: { verifyAccessToken: ReturnType<typeof vi.fn> };
  let configService: { internalServiceSecret: string };
  let next: NextFunction;

  beforeEach(() => {
    tokenVerifier = { verifyAccessToken: vi.fn() };
    configService = { internalServiceSecret: 'super-secret-internal-key' };
    middleware = new GatewayAuthMiddleware(
      tokenVerifier as unknown as TokenVerifierService,
      configService as unknown as ConfigService,
    );
    next = vi.fn();
  });

  it('does not log query parameters or token verifier errors', async () => {
    const warn = vi.spyOn((middleware as any).logger, 'warn').mockImplementation(() => {});
    const req = buildReq({ originalUrl: '/api/v1/orders?token=secret', headers: { authorization: 'Bearer token' } });
    tokenVerifier.verifyAccessToken.mockRejectedValue(new Error('sensitive error'));
    const { res, json } = buildRes();
    await middleware.use(req, res, next);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('INVALID_TOKEN'));
    expect(warn.mock.calls[0][0]).not.toContain('secret');
    expect(warn.mock.calls[0][0]).not.toContain('sensitive error');
    expect(warn.mock.calls[0][0]).toContain(json.mock.calls[0][0].data.requestId);
    warn.mockRestore();
  });

  it('logs TOKEN_EXPIRED when token has expired', async () => {
    const warn = vi.spyOn((middleware as any).logger, 'warn').mockImplementation(() => {});
    const req = buildReq({ originalUrl: '/api/v1/orders?param=1', headers: { authorization: 'Bearer expired.token' } });
    const expiredError = Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' });
    tokenVerifier.verifyAccessToken.mockRejectedValue(expiredError);
    const { res } = buildRes();
    await middleware.use(req, res, next);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TOKEN_EXPIRED'));
    expect(warn.mock.calls[0][0]).not.toContain('param=1');
    warn.mockRestore();
  });

  it('returns 401 for an old token whose role cannot be forwarded in an HTTP header', async () => {
    tokenVerifier.verifyAccessToken.mockResolvedValue({ ...mockPayload, roles: ['Thợ đối tác HandyGo'] });
    const req = buildReq({ headers: { authorization: 'Bearer old-token' } });
    const { res, status } = buildRes();
    await middleware.use(req, res, next);
    expect(status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
    expect(req.headers['x-user-roles']).toBeUndefined();
  });

  describe('public route', () => {
    it('bypasses verifier và inject internal headers cho public route', async () => {
      const req = buildReq({ originalUrl: '/api/v1/catalog', method: 'GET' });
      const { res } = buildRes();

      await middleware.use(req, res, next);

      expect(next).toHaveBeenCalledOnce();
      expect(tokenVerifier.verifyAccessToken).not.toHaveBeenCalled();
      expect(req.headers['x-internal-secret']).toBe(
        'super-secret-internal-key',
      );
      expect(req.headers['x-forwarded-for']).toBe('127.0.0.1');
    });

    it('bỏ qua Authorization header dù token đã hết hạn đối với logout public route', async () => {
      const req = buildReq({
        originalUrl: '/api/v1/auth/logout',
        method: 'POST',
        headers: { authorization: 'Bearer expired.access.token' },
      });
      const { res } = buildRes();

      await middleware.use(req, res, next);

      expect(next).toHaveBeenCalledOnce();
      expect(tokenVerifier.verifyAccessToken).not.toHaveBeenCalled();
      expect(req.headers['x-internal-secret']).toBe(
        'super-secret-internal-key',
      );
      expect(req.headers['x-forwarded-for']).toBe('127.0.0.1');
    });
  });

  it('removes all spoofed identity headers on a public route', async () => {
    const req = buildReq({
      originalUrl: '/api/v1/catalog',
      headers: {
        'x-user-id': 'attacker',
        'x-user-roles': 'Admin',
        'x-user-future-claim': 'spoofed',
        'x-internal-secret': 'attacker-secret',
      },
    });
    const { res } = buildRes();
    await middleware.use(req, res, next);
    expect(Object.keys(req.headers).some((key) => key.startsWith('x-user-'))).toBe(false);
    expect(req.headers['x-internal-secret']).toBe('super-secret-internal-key');
  });

  it('forwards the client IP resolved by Express behind a trusted proxy', async () => {
    const req = buildReq({
      originalUrl: '/api/v1/catalog',
      ip: '203.0.113.25',
      socket: { remoteAddress: '172.30.1.1' } as Request['socket'],
      headers: { 'x-forwarded-for': 'attacker-supplied-value' },
    });
    const { res } = buildRes();
    await middleware.use(req, res, next);
    expect(req.headers['x-forwarded-for']).toBe('203.0.113.25');
  });

  describe('authorization header', () => {
    it('trả 401 khi thiếu Authorization header', async () => {
      const req = buildReq({ originalUrl: '/api/v1/orders', method: 'GET' });
      const { res, status, json } = buildRes();

      await middleware.use(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(401);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Thiếu mã truy cập. Vui lòng đăng nhập.',
          data: expect.objectContaining({
            path: '/api/v1/orders',
            requestId: expect.any(String),
          }),
        }),
      );
    });

    it('trả 401 khi invalid scheme (không phải Bearer <token>)', async () => {
      const req = buildReq({
        originalUrl: '/api/v1/orders',
        method: 'GET',
        headers: { authorization: 'Basic credentials' },
      });
      const { res, status, json } = buildRes();

      await middleware.use(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(401);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Mã truy cập không đúng định dạng Bearer <token>.',
        }),
      );
    });

    it('trả 401 khi tokenVerifier reject (token không hợp lệ hoặc đã hết hạn)', async () => {
      tokenVerifier.verifyAccessToken.mockRejectedValue(
        new Error('token expired'),
      );
      const req = buildReq({
        originalUrl: '/api/v1/orders',
        method: 'GET',
        headers: { authorization: 'Bearer invalid.token.here' },
      });
      const { res, status, json } = buildRes();

      await middleware.use(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(401);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'token expired',
        }),
      );
    });

    it('trả 401 khi tokenVerifier reject Refresh Token', async () => {
      tokenVerifier.verifyAccessToken.mockRejectedValue(
        new UnauthorizedException(
          'Refresh token không được phép sử dụng làm mã truy cập',
        ),
      );
      const req = buildReq({
        originalUrl: '/api/v1/orders',
        method: 'GET',
        headers: { authorization: 'Bearer refresh.token' },
      });
      const { res, status, json } = buildRes();

      await middleware.use(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(401);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Refresh token không được phép sử dụng làm mã truy cập',
        }),
      );
    });
  });

  describe('authenticated request', () => {
    it('gọi verifier với Bearer token và inject identity headers', async () => {
      tokenVerifier.verifyAccessToken.mockResolvedValue(mockPayload);
      const req = buildReq({
        originalUrl: '/api/v1/orders',
        method: 'GET',
        headers: { authorization: 'Bearer valid.jwt.token' },
      });
      const { res } = buildRes();

      await middleware.use(req, res, next);

      expect(tokenVerifier.verifyAccessToken).toHaveBeenCalledWith(
        'valid.jwt.token',
      );
      expect(next).toHaveBeenCalledOnce();
      expect(req.headers['x-user-id']).toBe('user-uuid');
      expect(req.headers['x-user-account-id']).toBe('account-uuid');
      expect(req.headers['x-user-roles']).toBe('Customer');
      expect(req.headers['x-user-permissions']).toBe('profile:read');
      expect(req.headers['x-internal-secret']).toBe(
        'super-secret-internal-key',
      );
      expect(req.headers['x-forwarded-for']).toBe('127.0.0.1');
    });

    it('ghi đè (overwrite) các header x-user-* giả mạo từ client và truyền x-user-session-id', async () => {
      tokenVerifier.verifyAccessToken.mockResolvedValue(mockPayload);
      const req = buildReq({
        originalUrl: '/api/v1/orders',
        method: 'GET',
        headers: {
          authorization: 'Bearer valid.jwt.token',
          'x-user-id': 'hacker-id',
          'x-user-account-id': 'hacker-acc',
          'x-user-session-id': 'hacker-sid',
          'x-user-roles': 'Admin',
          'x-user-permissions': 'all:super',
        },
      });
      const { res } = buildRes();

      await middleware.use(req, res, next);

      expect(next).toHaveBeenCalledOnce();
      expect(req.headers['x-user-id']).toBe('user-uuid');
      expect(req.headers['x-user-account-id']).toBe('account-uuid');
      expect(req.headers['x-user-session-id']).toBe('session-uuid');
      expect(req.headers['x-user-roles']).toBe('Customer');
      expect(req.headers['x-user-permissions']).toBe('profile:read');
    });
  });

  describe('session revocation enforcement (HG-100 Task 3)', () => {
    it.each([
      ['/api/v1/admin/kyc-cases', 'GET', 'SESSION_REVOKED'],
      ['/api/v1/users/me/kyc', 'POST', 'SESSION_REVOKED'],
      ['/api/v1/payments/me', 'GET', 'ACCOUNT_REVOKED'],
      ['/api/v1/wallets/me', 'GET', 'MISSING_SESSION_CLAIMS'],
    ] as const)(
      'trả 401 và không gắn x-user-* khi session bị từ chối (%s %s -> %s)',
      async (path, method, reason) => {
        const sessionChecker: SessionStatusChecker = {
          isSessionActive: vi.fn().mockResolvedValue({
            active: false,
            reason,
            source: 'redis_revoked',
          }),
        };
        const guardedMiddleware = new GatewayAuthMiddleware(
          tokenVerifier as unknown as TokenVerifierService,
          configService as unknown as ConfigService,
          sessionChecker,
        );
        const warn = vi
          .spyOn((guardedMiddleware as any).logger, 'warn')
          .mockImplementation(() => {});

        tokenVerifier.verifyAccessToken.mockResolvedValue(mockPayload);
        const req = buildReq({
          originalUrl: path,
          method,
          headers: { authorization: 'Bearer revoked.jwt.token' },
        });
        const { res, status, json } = buildRes();

        await guardedMiddleware.use(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(status).toHaveBeenCalledWith(401);
        expect(json).toHaveBeenCalledWith(
          expect.objectContaining({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message:
              'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi. Vui lòng đăng nhập lại.',
            data: expect.objectContaining({
              path,
              requestId: expect.any(String),
            }),
          }),
        );
        expect(req.headers['x-user-id']).toBeUndefined();
        expect(req.headers['x-user-account-id']).toBeUndefined();
        expect(req.headers['x-user-session-id']).toBeUndefined();
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining(`[401] ${reason}`),
        );
        warn.mockRestore();
      },
    );

    it('fail-closed trả 503 khi không thể xác minh trạng thái phiên (SESSION_CHECK_UNAVAILABLE)', async () => {
      const sessionChecker: SessionStatusChecker = {
        isSessionActive: vi.fn().mockResolvedValue({
          active: false,
          reason: 'SESSION_CHECK_UNAVAILABLE',
          source: 'fallback_error',
        }),
      };
      const guardedMiddleware = new GatewayAuthMiddleware(
        tokenVerifier as unknown as TokenVerifierService,
        configService as unknown as ConfigService,
        sessionChecker,
      );
      const warn = vi
        .spyOn((guardedMiddleware as any).logger, 'warn')
        .mockImplementation(() => {});

      tokenVerifier.verifyAccessToken.mockResolvedValue(mockPayload);
      const req = buildReq({
        originalUrl: '/api/v1/wallets/me/withdrawals',
        method: 'POST',
        headers: { authorization: 'Bearer valid.jwt.token' },
      });
      const { res, status, json } = buildRes();

      await guardedMiddleware.use(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(503);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 503,
          code: 'DEPENDENCY_UNAVAILABLE',
        }),
      );
      expect(req.headers['x-user-id']).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('[503] SESSION_CHECK_UNAVAILABLE'),
      );
      warn.mockRestore();
    });
  });
});
