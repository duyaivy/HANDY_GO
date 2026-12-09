import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ListWorkerRegistrationsDto,
  WORKER_REGISTRATION_STATUSES,
} from './list-worker-registrations.dto.js';

describe('ListWorkerRegistrationsDto', () => {
  it('accepts omitted status', async () => {
    const dto = plainToInstance(ListWorkerRegistrationsDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.status).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and mixed status values', async () => {
    const single = plainToInstance(ListWorkerRegistrationsDto, {
      status: 'pending',
    });
    expect(await validate(single)).toEqual([]);
    expect(single.status).toEqual(['pending']);

    const csv = plainToInstance(ListWorkerRegistrationsDto, {
      status: 'pending,approved',
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.status).toEqual(['pending', 'approved']);

    const arr = plainToInstance(ListWorkerRegistrationsDto, {
      status: ['pending', 'rejected'],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.status).toEqual(['pending', 'rejected']);

    const mixed = plainToInstance(ListWorkerRegistrationsDto, {
      status: ['pending,approved', 'pending'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.status).toEqual(['pending', 'approved']);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['pending,'],
    [',pending'],
    ['pending,,approved'],
    [[]],
    [['pending', '']],
    ['invalid'],
    [['pending', 'invalid']],
  ])('rejects invalid status input %j', async (status) => {
    const dto = plainToInstance(ListWorkerRegistrationsDto, { status });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('status');
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      ListWorkerRegistrationsDto.prototype,
      'status',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: [...WORKER_REGISTRATION_STATUSES],
      },
    });
  });
});
