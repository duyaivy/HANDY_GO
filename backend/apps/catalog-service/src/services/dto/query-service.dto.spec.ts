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

  it('accepts 50 distinct UUIDs (and 51 with duplicate -> 50 unique) and rejects 51 distinct UUIDs', async () => {
    const makeUuid = (index: number) =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const fifty = Array.from({ length: 50 }, (_, i) => makeUuid(i + 1));
    const fiftyOne = Array.from({ length: 51 }, (_, i) => makeUuid(i + 1));

    const fiftyArr = plainToInstance(QueryServiceDto, { categoryId: fifty });
    expect(await validate(fiftyArr)).toEqual([]);
    expect(fiftyArr.categoryId).toHaveLength(50);

    const fiftyCsv = plainToInstance(QueryServiceDto, {
      categoryId: fifty.join(','),
    });
    expect(await validate(fiftyCsv)).toEqual([]);
    expect(fiftyCsv.categoryId).toHaveLength(50);

    const fiftyOneWithDup = plainToInstance(QueryServiceDto, {
      categoryId: [...fifty, fifty[0]],
    });
    expect(await validate(fiftyOneWithDup)).toEqual([]);
    expect(fiftyOneWithDup.categoryId).toHaveLength(50);

    const fiftyOneArr = plainToInstance(QueryServiceDto, {
      categoryId: fiftyOne,
    });
    const arrErrors = await validate(fiftyOneArr);
    expect(arrErrors.map((e) => e.property)).toContain('categoryId');
    expect(arrErrors[0]?.constraints).toHaveProperty('arrayMaxSize');

    const fiftyOneCsv = plainToInstance(QueryServiceDto, {
      categoryId: fiftyOne.join(','),
    });
    const csvErrors = await validate(fiftyOneCsv);
    expect(csvErrors.map((e) => e.property)).toContain('categoryId');
    expect(csvErrors[0]?.constraints).toHaveProperty('arrayMaxSize');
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
      maxItems: 50,
    });
  });
});
