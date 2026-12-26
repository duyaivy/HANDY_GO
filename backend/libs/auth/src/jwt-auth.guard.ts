import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from './auth.constants.js';
import { TokenVerifierService } from './token-verifier.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import {
  SESSION_STATUS_CHECKER,
  type SessionStatusChecker,
} from './session-revocation.types.js';

const JWT_VERIFIED_TOKEN_SYMBOL = Symbol('jwtAuthGuardVerifiedToken');

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenVerifier: TokenVerifierService,
    @Optional()
    @Inject(SESSION_STATUS_CHECKER)
    private readonly sessionChecker?: SessionStatusChecker,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || typeof authHeader !== 'string') {
      throw new UnauthorizedException('Thiếu mã truy cập Authorization');
    }

    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Mã truy cập không đúng định dạng Bearer');
    }

    // Avoid redundant JWT/session verification when both global APP_GUARD and
    // controller-level @UseGuards(JwtAuthGuard) execute on the same request.
    if (request[JWT_VERIFIED_TOKEN_SYMBOL] === token && request.user) {
      return true;
    }

    const payload = await this.tokenVerifier.verifyAccessToken(token);

    if (this.sessionChecker) {
      const sessionCheck = await this.sessionChecker.isSessionActive({
        accountId: payload.sub,
        userId: payload.userId,
        sid: payload.sid,
        tokenExp: payload.exp,
      });

      if (!sessionCheck.active) {
        if (sessionCheck.reason === 'SESSION_CHECK_UNAVAILABLE') {
          throw new ServiceUnavailableException(
            'Không thể xác minh trạng thái phiên đăng nhập. Vui lòng thử lại sau.',
          );
        }
        throw new UnauthorizedException(
          'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi',
        );
      }
    }

    const authenticatedUser: AuthenticatedUser = {
      accountId: payload.sub,
      userId: payload.userId,
      sessionId: payload.sid,
      roles: payload.roles ?? [],
      permissions: payload.permissions ?? [],
    };

    request.user = authenticatedUser;
    request[JWT_VERIFIED_TOKEN_SYMBOL] = token;
    return true;
  }
}
