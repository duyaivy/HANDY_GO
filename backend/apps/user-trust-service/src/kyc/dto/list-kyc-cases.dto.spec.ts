import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { KYC_CASE_STATUSES, ListKycCasesDto } from './list-kyc-cases.dto.js';

describe('ListKycCasesDto', () => {
  it('accepts omitted status', async () => {
    const dto = plainToInstance(ListKycCasesDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.status).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and all 5 KYC statuses', async () => {
    const single = plainToInstance(ListKycCasesDto, { status: 'reviewing' });
    expect(await validate(single)).toEqual([]);
    expect(single.status).toEqual(['reviewing']);

    const csv = plainToInstance(ListKycCasesDto, {
      status: 'draft,submitted,reviewing,approved,rejected',
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.status).toEqual([...KYC_CASE_STATUSES]);

    const arr = plainToInstance(ListKycCasesDto, {
      status: ['submitted', 'rejected'],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.status).toEqual(['submitted', 'rejected']);

    const mixed = plainToInstance(ListKycCasesDto, {
      status: ['submitted,reviewing', 'submitted'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.status).toEqual(['submitted', 'reviewing']);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['reviewing,'],
    [',reviewing'],
    ['submitted,,reviewing'],
    [[]],
    [['reviewing', '']],
    ['invalid'],
    [['reviewing', 'invalid']],
  ])('rejects invalid status input %j', async (status) => {
    const dto = plainToInstance(ListKycCasesDto, { status });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('status');
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      ListKycCasesDto.prototype,
      'status',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: [...KYC_CASE_STATUSES],
      },
    });
  });
});
