import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '@app/auth';
import { buildSuccessResponse } from '@app/common';
import { ConfigService } from '@app/config';
import { SessionService } from '../common/session/session.service.js';

class SessionStatusInputDto {
  @IsUUID()
  accountId!: string;

  @IsUUID()
  userId!: string;

  @IsUUID()
  sid!: string;
}

/**
 * Internal endpoint for verifying whether an access token's backing refresh session
 * is still active in PostgreSQL (HG-100).
 *
 * Kept distinct from `/internal/auth/chat-session` to avoid altering `message-service` behavior.
 */
@Controller('internal/auth')
export class SessionStatusController {
  constructor(
    private readonly sessions: SessionService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('session-status')
  @HttpCode(200)
  async inspect(
    @Body() rawInput: unknown,
    @Headers('x-internal-secret') secret?: string,
  ) {
    const expected = this.config.internalServiceSecret;
    if (
      !secret ||
      !expected ||
      Buffer.byteLength(secret) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(secret), Buffer.from(expected))
    ) {
      throw new UnauthorizedException();
    }

    const input: SessionStatusInputDto = await new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }).transform(rawInput, { type: 'body', metatype: SessionStatusInputDto });

    return buildSuccessResponse(
      await this.sessions.inspectAccessSession(input),
      'Access session status',
    );
  }
}
