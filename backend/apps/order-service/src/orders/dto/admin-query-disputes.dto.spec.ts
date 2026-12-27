import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdminQueryDisputesDto,
  DisputePreviousStatus,
  DisputeSortBy,
  SortOrder,
} from './admin-query-disputes.dto.js';

describe('AdminQueryDisputesDto', () => {
  it('transforms pagination and applies queue defaults', async () => {
    const dto = plainToInstance(AdminQueryDisputesDto, {
      page: '2',
      limit: '25',
      previousStatus: DisputePreviousStatus.COMPLETED,
      sortBy: DisputeSortBy.COMPLETED_AT,
      sortOrder: SortOrder.ASC,
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(25);
    expect(dto.previousStatus).toEqual([DisputePreviousStatus.COMPLETED]);
    expect(new AdminQueryDisputesDto()).toMatchObject({
      page: 1,
      limit: 10,
      sortBy: DisputeSortBy.DISPUTED_AT,
      sortOrder: SortOrder.DESC,
    });
  });

  it('accepts comma-separated, repeated array, and mixed previousStatus values', async () => {
    const csv = plainToInstance(AdminQueryDisputesDto, {
      previousStatus:
        'in_progress,awaiting_customer_confirmation,completed',
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.previousStatus).toEqual([
      DisputePreviousStatus.IN_PROGRESS,
      DisputePreviousStatus.AWAITING_CUSTOMER_CONFIRMATION,
      DisputePreviousStatus.COMPLETED,
    ]);

    const arr = plainToInstance(AdminQueryDisputesDto, {
      previousStatus: [
        DisputePreviousStatus.IN_PROGRESS,
        DisputePreviousStatus.COMPLETED,
      ],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.previousStatus).toEqual([
      DisputePreviousStatus.IN_PROGRESS,
      DisputePreviousStatus.COMPLETED,
    ]);

    const inspection = plainToInstance(AdminQueryDisputesDto, { previousStatus: 'confirmed,cancelled' });
    expect(await validate(inspection)).toEqual([]);
    expect(inspection.previousStatus).toEqual([DisputePreviousStatus.CONFIRMED, DisputePreviousStatus.CANCELLED]);

    const mixed = plainToInstance(AdminQueryDisputesDto, {
      previousStatus: ['in_progress,completed', 'in_progress'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.previousStatus).toEqual([
      DisputePreviousStatus.IN_PROGRESS,
      DisputePreviousStatus.COMPLETED,
    ]);
  });

  it.each([
    [{ page: '0' }, 'page'],
    [{ limit: '101' }, 'limit'],
    [{ previousStatus: '' }, 'previousStatus'],
    [{ previousStatus: '   ' }, 'previousStatus'],
    [{ previousStatus: 'in_progress,' }, 'previousStatus'],
    [{ previousStatus: [] }, 'previousStatus'],
    [{ previousStatus: ['in_progress', ''] }, 'previousStatus'],
    [{ previousStatus: 'created' }, 'previousStatus'],
    [{ previousStatus: ['in_progress', 'created'] }, 'previousStatus'],
    [{ disputedFrom: 'not-a-date' }, 'disputedFrom'],
    [{ disputedTo: 'not-a-date' }, 'disputedTo'],
    [{ sortBy: 'customerUserId' }, 'sortBy'],
    [{ sortOrder: 'sideways' }, 'sortOrder'],
    [{ search: 123 }, 'search'],
  ])('rejects invalid query %j', async (input, property) => {
    const dto = plainToInstance(AdminQueryDisputesDto, input);

    expect((await validate(dto)).map((error) => error.property)).toContain(
      property,
    );
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      AdminQueryDisputesDto.prototype,
      'previousStatus',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: Object.values(DisputePreviousStatus),
      },
    });
  });
});
