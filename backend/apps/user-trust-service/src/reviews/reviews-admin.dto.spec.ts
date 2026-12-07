import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ModerateReviewDto } from './dto/moderate-review.dto.js';
import { AdminReviewStatus } from './reviews.constants.js';

describe('ModerateReviewDto validation (P2-01)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validateBody = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: ModerateReviewDto });

  it('allows published without moderationNote', async () => {
    const res = await validateBody({ status: AdminReviewStatus.PUBLISHED });
    expect(res.status).toBe(AdminReviewStatus.PUBLISHED);
  });

  it('rejects non-string moderationNote when status is published (returns 400)', async () => {
    await expect(
      validateBody({
        status: AdminReviewStatus.PUBLISHED,
        moderationNote: 123,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects moderationNote exceeding 1000 chars when status is published (returns 400)', async () => {
    await expect(
      validateBody({
        status: AdminReviewStatus.PUBLISHED,
        moderationNote: 'a'.repeat(1001),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects missing or whitespace-only moderationNote for hidden, flagged, and removed', async () => {
    for (const status of [
      AdminReviewStatus.HIDDEN,
      AdminReviewStatus.FLAGGED,
      AdminReviewStatus.REMOVED,
    ]) {
      await expect(validateBody({ status })).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        validateBody({ status, moderationNote: '   ' }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('accepts valid moderationNote for non-published statuses', async () => {
    const res = await validateBody({
      status: AdminReviewStatus.HIDDEN,
      moderationNote: 'Seeding 5 sao sai sự thật',
    });
    expect(res.status).toBe(AdminReviewStatus.HIDDEN);
    expect(res.moderationNote).toBe('Seeding 5 sao sai sự thật');
  });
});

