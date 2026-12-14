import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ModerateReviewDto } from './dto/moderate-review.dto.js';
import { ListAdminReviewsDto } from './dto/list-admin-reviews.dto.js';
import { AdminReviewStatus } from './reviews.constants.js';

describe('ModerateReviewDto validation (P2-01)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  describe('ListAdminReviewsDto multi-select filters', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    const validateQuery = (query: Record<string, unknown>) =>
      pipe.transform(query, {
        type: 'query',
        metatype: ListAdminReviewsDto,
      });

    it('parses comma-separated and repeated multi-select query values', async () => {
      const result = await validateQuery({
        serviceId:
          '11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222',
        rating: '1, 5',
        status: ['published', 'hidden'],
        sentiment: 'negative,positive',
      });

      expect(result).toMatchObject({
        serviceId: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
        ],
        rating: [1, 5],
        status: ['published', 'hidden'],
        sentiment: ['negative', 'positive'],
      });
    });

    it('rejects invalid values in multi-select filters', async () => {
      await expect(validateQuery({ serviceId: 'not-a-uuid' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(validateQuery({ rating: '1,6' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        validateQuery({ status: 'published,unknown' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        validateQuery({ sentiment: 'neutral,unknown' }),
      ).rejects.toThrow(BadRequestException);
    });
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
