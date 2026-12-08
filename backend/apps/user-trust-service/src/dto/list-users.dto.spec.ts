import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListUsersDto, USER_ACCOUNT_STATUSES } from './list-users.dto.js';

describe('ListUsersDto', () => {
  it('accepts omitted status', async () => {
    const dto = plainToInstance(ListUsersDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.status).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and mixed status values', async () => {
    const single = plainToInstance(ListUsersDto, { status: 'active' });
    expect(await validate(single)).toEqual([]);
    expect(single.status).toEqual(['active']);

    const csv = plainToInstance(ListUsersDto, {
      status: 'active,suspended',
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.status).toEqual(['active', 'suspended']);

    const arr = plainToInstance(ListUsersDto, {
      status: ['active', 'deleted'],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.status).toEqual(['active', 'deleted']);

    const mixed = plainToInstance(ListUsersDto, {
      status: ['active,suspended', 'active'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.status).toEqual(['active', 'suspended']);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['active,'],
    [',active'],
    ['active,,suspended'],
    [[]],
    [['active', '']],
    ['invalid'],
    [['active', 'invalid']],
  ])('rejects invalid status input %j', async (status) => {
    const dto = plainToInstance(ListUsersDto, { status });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('status');
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      ListUsersDto.prototype,
      'status',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: [...USER_ACCOUNT_STATUSES],
      },
    });
  });
});
