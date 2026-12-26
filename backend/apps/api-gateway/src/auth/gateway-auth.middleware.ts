import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type NestMiddleware,
} from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import {
  SESSION_STATUS_CHECKER,
  TokenVerifierService,
  type SessionStatusChecker,
} from '@app/auth';
import { ConfigService } from '@app/config';
import crypto from 'node:crypto';
import { validateHeaderValue } from 'node:http';
import { buildErrorResponse, ERROR_CODES } from '@app/common';

import { isPublicRoute } from './gateway-auth-route.policy.js';

function resolveRequestId(req: Request): string {
  const existingRequestId = req.headers['x-request-id'];
  return (
    (Array.isArray(existingRequestId)
      ? existingRequestId[0]
      : existingRequestId) || crypto.randomUUID()
  );
}

function buildUnauthorizedResponse(
  res: Response,
  req: Request,
  message: string,
): void {
  const requestId = resolveRequestId(req);

  res.status(401).json(
    buildErrorResponse(401, ERROR_CODES.UNAUTHORIZED, message, {
      timestamp: new Date().toISOString(),
      path: req.originalUrl || req.url,
      requestId,
    }),
  );
}

function buildSessionCheckUnavailableResponse(
  res: Response,
  req: Request,
  message: string,
): void {
  const requestId = resolveRequestId(req);

  res.status(503).json(
    buildErrorResponse(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, message, {
      timestamp: new Date().toISOString(),
      path: req.originalUrl || req.url,
      requestId,
    }),
  );
}

@Injectable()
export class GatewayAuthMiddleware implements NestMiddleware {
  private readonly logger = new Logger(GatewayAuthMiddleware.name);

  constructor(
    private readonly tokenVerifier: TokenVerifierService,
    private readonly config: ConfigService,
    @Optional()
    @Inject(SESSION_STATUS_CHECKER)
    private readonly sessionChecker?: SessionStatusChecker,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const pathname = (req.originalUrl || req.url).split('?')[0];
    const method = req.method;
    const clientIp = req.ip ?? req.socket?.remoteAddress ?? '127.0.0.1';

    // Remove client identity headers on public routes as well as protected routes.
    for (const header of Object.keys(req.headers)) {
      if (header.startsWith('x-user-') || header === 'x-internal-secret') {
        delete req.headers[header];
      }
    }

    // 1. Bỏ qua xác thực cho public routes
    if (isPublicRoute(pathname, method)) {
      this.injectGatewayHeaders(req);
      return next();
    }

    const suppliedRequestId = req.headers['x-request-id'];
    const requestId = typeof suppliedRequestId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(suppliedRequestId)
      ? suppliedRequestId
      : crypto.randomUUID();
    req.headers['x-request-id'] = requestId;

    // 2. Kiểm tra Authorization header
    const authHeader = req.headers['authorization'];
    if (!authHeader || typeof authHeader !== 'string') {
      this.logger.warn(
        `[401] MISSING_AUTH_HEADER requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`,
      );
      return buildUnauthorizedResponse(
        res,
        req,
        'Thiếu mã truy cập. Vui lòng đăng nhập.',
      );
    }

    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
      this.logger.warn(
        `[401] INVALID_BEARER requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`,
      );
      return buildUnauthorizedResponse(
        res,
        req,
        'Mã truy cập không đúng định dạng Bearer <token>.',
      );
    }

    // 3. Xác thực RS256 JWT Access Token
    let payload;
    try {
      payload = await this.tokenVerifier.verifyAccessToken(token);
    } catch (error: any) {
      const isExpired
        = error?.name === 'TokenExpiredError'
        || (error?.cause as any)?.name === 'TokenExpiredError'
        || /jwt expired|token expired/i.test(error?.message || '')
        || /jwt expired|token expired/i.test((error?.cause as any)?.message || '');
      const reason = isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';

      this.logger.warn(
        `[401] ${reason} requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`,
      );
      return buildUnauthorizedResponse(
        res,
        req,
        error instanceof Error && error.message
          ? error.message
          : 'Mã truy cập không hợp lệ hoặc đã hết hạn.',
      );
    }

    // 3.5. Kiểm tra trạng thái session (HG-100: chống dùng lại access token sau logout/đổi mật khẩu)
    if (this.sessionChecker) {
      const sessionStatus = await this.sessionChecker.isSessionActive({
        accountId: payload.sub,
        userId: payload.userId,
        sid: payload.sid,
        tokenExp: payload.exp,
      });

      if (!sessionStatus.active) {
        if (sessionStatus.reason === 'SESSION_CHECK_UNAVAILABLE') {
          this.logger.warn(
            `[503] SESSION_CHECK_UNAVAILABLE requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`,
          );
          return buildSessionCheckUnavailableResponse(
            res,
            req,
            'Không thể xác minh trạng thái phiên đăng nhập. Vui lòng thử lại sau.',
          );
        }

        const reasonCode = sessionStatus.reason ?? 'SESSION_REVOKED';
        this.logger.warn(
          `[401] ${reasonCode} requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`,
        );
        return buildUnauthorizedResponse(
          res,
          req,
          'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi. Vui lòng đăng nhập lại.',
        );
      }
    }

    // 4. Strip mọi header x-user-* do client cung cấp (chống injection)
    delete req.headers['x-user-id'];
    delete req.headers['x-user-account-id'];
    delete req.headers['x-user-session-id'];
    delete req.headers['x-user-roles'];
    delete req.headers['x-user-permissions'];

    // Old tokens may contain localized role names that cannot be sent as HTTP headers.
    // Return 401 so clients can refresh their session instead of failing in the proxy.
    try {
      const identityHeaders: Record<string, string> = {
        'x-user-id': payload.userId,
        'x-user-account-id': payload.sub,
        'x-user-roles': (payload.roles ?? []).join(','),
        'x-user-permissions': (payload.permissions ?? []).join(','),
      };
      if (payload.sid) {
        identityHeaders['x-user-session-id'] = payload.sid;
      }
      for (const [name, value] of Object.entries(identityHeaders)) {
        validateHeaderValue(name, value);
      }
      Object.assign(req.headers, identityHeaders);
    } catch {
      this.logger.warn(`[401] INVALID_TOKEN_CLAIMS requestId=${requestId} ip=${clientIp} method=${method} path=${pathname}`);
      return buildUnauthorizedResponse(res, req, 'Mã truy cập không hợp lệ. Vui lòng làm mới phiên đăng nhập.');
    }

    (req as any).user = {
      userId: payload.userId,
      accountId: payload.sub,
      sessionId: payload.sid,
      roles: payload.roles ?? [],
      permissions: payload.permissions ?? [],
    };

    // 6. Inject internal gateway secret
    this.injectGatewayHeaders(req);

    return next();
  }

  private injectGatewayHeaders(req: Request): void {
    const internalSecret = this.config.internalServiceSecret;
    if (internalSecret) {
      req.headers['x-internal-secret'] = internalSecret;
    }

    // Express resolves req.ip using the explicitly trusted reverse proxies.
    const clientIp = req.ip ?? req.socket?.remoteAddress ?? '127.0.0.1';
    req.headers['x-forwarded-for'] = clientIp;
  }
}
