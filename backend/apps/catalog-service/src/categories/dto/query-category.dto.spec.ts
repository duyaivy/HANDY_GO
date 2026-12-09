import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QueryCategoryDto } from './query-category.dto.js';

const UUID_1 = '123e4567-e89b-42d3-a456-426614174000';
const UUID_2 = '223e4567-e89b-42d3-a456-426614174001';

describe('QueryCategoryDto', () => {
  it('accepts omitted parentId', async () => {
    const dto = plainToInstance(QueryCategoryDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.parentId).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and mixed UUID v4 values', async () => {
    const single = plainToInstance(QueryCategoryDto, { parentId: UUID_1 });
    expect(await validate(single)).toEqual([]);
    expect(single.parentId).toEqual([UUID_1]);

    const csv = plainToInstance(QueryCategoryDto, {
      parentId: `${UUID_1},${UUID_2}`,
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.parentId).toEqual([UUID_1, UUID_2]);

    const arr = plainToInstance(QueryCategoryDto, {
      parentId: [UUID_1, UUID_2],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.parentId).toEqual([UUID_1, UUID_2]);

    const mixed = plainToInstance(QueryCategoryDto, {
      parentId: [`${UUID_1},${UUID_2}`, UUID_1],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.parentId).toEqual([UUID_1, UUID_2]);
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
  ])('rejects invalid parentId input %j', async (parentId) => {
    const dto = plainToInstance(QueryCategoryDto, { parentId });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('parentId');
  });

  it('accepts 50 distinct UUIDs (and 51 with duplicate -> 50 unique) and rejects 51 distinct UUIDs', async () => {
    const makeUuid = (index: number) =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const fifty = Array.from({ length: 50 }, (_, i) => makeUuid(i + 1));
    const fiftyOne = Array.from({ length: 51 }, (_, i) => makeUuid(i + 1));

    const fiftyArr = plainToInstance(QueryCategoryDto, { parentId: fifty });
    expect(await validate(fiftyArr)).toEqual([]);
    expect(fiftyArr.parentId).toHaveLength(50);

    const fiftyCsv = plainToInstance(QueryCategoryDto, {
      parentId: fifty.join(','),
    });
    expect(await validate(fiftyCsv)).toEqual([]);
    expect(fiftyCsv.parentId).toHaveLength(50);

    const fiftyOneWithDup = plainToInstance(QueryCategoryDto, {
      parentId: [...fifty, fifty[0]],
    });
    expect(await validate(fiftyOneWithDup)).toEqual([]);
    expect(fiftyOneWithDup.parentId).toHaveLength(50);

    const fiftyOneArr = plainToInstance(QueryCategoryDto, {
      parentId: fiftyOne,
    });
    const arrErrors = await validate(fiftyOneArr);
    expect(arrErrors.map((e) => e.property)).toContain('parentId');
    expect(arrErrors[0]?.constraints).toHaveProperty('arrayMaxSize');

    const fiftyOneCsv = plainToInstance(QueryCategoryDto, {
      parentId: fiftyOne.join(','),
    });
    const csvErrors = await validate(fiftyOneCsv);
    expect(csvErrors.map((e) => e.property)).toContain('parentId');
    expect(csvErrors[0]?.constraints).toHaveProperty('arrayMaxSize');
  });

  it('exposes array UUID metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      QueryCategoryDto.prototype,
      'parentId',
    );
    expect(meta).toMatchObject({
      isArray: true,
      format: 'uuid',
      maxItems: 50,
    });
  });
});
