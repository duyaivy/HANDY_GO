import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SessionStatusController } from './session-status.controller.js';

const VALID_INPUT = {
  accountId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  sid: '33333333-3333-4333-8333-333333333333',
};

describe('SessionStatusController (POST /api/v1/internal/auth/session-status)', () => {
  const config = { internalServiceSecret: 'test-internal-secret-value' } as any;

  it('rejects requests with missing or invalid x-internal-secret (401)', async () => {
    const sessions = { inspectAccessSession: vi.fn() } as any;
    const controller = new SessionStatusController(sessions, config);

    await expect(controller.inspect(VALID_INPUT, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      controller.inspect(VALID_INPUT, 'wrong-secret'),
    ).rejects.toThrow(UnauthorizedException);
    expect(sessions.inspectAccessSession).not.toHaveBeenCalled();
  });

  it('rejects malformed UUIDs and non-whitelisted properties', async () => {
    const sessions = { inspectAccessSession: vi.fn() } as any;
    const controller = new SessionStatusController(sessions, config);

    await expect(
      controller.inspect(
        { ...VALID_INPUT, sid: 'not-a-uuid' },
        config.internalServiceSecret,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.inspect(
        { ...VALID_INPUT, injected: 'evil' },
        config.internalServiceSecret,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(sessions.inspectAccessSession).not.toHaveBeenCalled();
  });

  it('returns standardized envelope with active session timestamps from SessionService.inspectAccessSession', async () => {
    const expected = {
      active: true,
      createdAtMs: 1_700_000_000_000,
      expiresAtMs: 1_700_604_800_000,
    };
    const sessions = {
      inspectAccessSession: vi.fn().mockResolvedValue(expected),
      inspectChatSession: vi.fn(),
    } as any;
    const controller = new SessionStatusController(sessions, config);

    const response = await controller.inspect(
      VALID_INPUT,
      config.internalServiceSecret,
    );

    expect(response).toEqual({
      statusCode: 200,
      message: 'Access session status',
      data: expected,
    });
    expect(sessions.inspectAccessSession).toHaveBeenCalledWith(VALID_INPUT);
    expect(sessions.inspectChatSession).not.toHaveBeenCalled();
  });
});
