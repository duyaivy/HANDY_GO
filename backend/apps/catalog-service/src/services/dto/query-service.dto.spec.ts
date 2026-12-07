import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QueryServiceDto } from './query-service.dto.js';

const UUID_1 = '123e4567-e89b-42d3-a456-426614174000';
const UUID_2 = '223e4567-e89b-42d3-a456-426614174001';

describe('QueryServiceDto', () => {
  it('accepts omitted categoryId', async () => {
    const dto = plainToInstance(QueryServiceDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.categoryId).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and mixed UUID v4 values', async () => {
    const single = plainToInstance(QueryServiceDto, { categoryId: UUID_1 });
    expect(await validate(single)).toEqual([]);
    expect(single.categoryId).toEqual([UUID_1]);

    const csv = plainToInstance(QueryServiceDto, {
      categoryId: `${UUID_1},${UUID_2}`,
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.categoryId).toEqual([UUID_1, UUID_2]);

    const arr = plainToInstance(QueryServiceDto, {
      categoryId: [UUID_1, UUID_2],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.categoryId).toEqual([UUID_1, UUID_2]);

    const mixed = plainToInstance(QueryServiceDto, {
      categoryId: [`${UUID_1},${UUID_2}`, UUID_1],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.categoryId).toEqual([UUID_1, UUID_2]);
  });

  it.each([
    [''],
    ['   '],
    [','],
    [`${UUID_1},`],
    [`,${UUID_1}`],
    [`${UUID_1},,${UUID_2}`],
    [[]],
    [[UUID_1, '']],
    ['not-a-uuid'],
    [[UUID_1, 'not-a-uuid']],
  ])('rejects invalid categoryId input %j', async (categoryId) => {
    const dto = plainToInstance(QueryServiceDto, { categoryId });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('categoryId');
  });

  it('exposes array UUID metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      QueryServiceDto.prototype,
      'categoryId',
    );
    expect(meta).toMatchObject({
      isArray: true,
      format: 'uuid',
    });
  });
});
