import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PAYMENT_STATE_VALUES, QueryOrderDto } from './query-order.dto.js';
import { AdminQueryOrderDto } from './admin-query-order.dto.js';

describe('QueryOrderDto paymentState multi-select', () => {
  it('accepts omitted paymentState', async () => {
    const dto = plainToInstance(QueryOrderDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.paymentState).toBeUndefined();
  });

  it('accepts all valid payment states across single, comma-separated, repeated array, and mixed formats', async () => {
    const single = plainToInstance(QueryOrderDto, { paymentState: 'paid' });
    expect(await validate(single)).toEqual([]);
    expect(single.paymentState).toEqual(['paid']);

    const allCsv = plainToInstance(QueryOrderDto, {
      paymentState: PAYMENT_STATE_VALUES.join(','),
    });
    expect(await validate(allCsv)).toEqual([]);
    expect(allCsv.paymentState).toEqual([...PAYMENT_STATE_VALUES]);

    const arr = plainToInstance(QueryOrderDto, {
      paymentState: ['unpaid', 'partially_refunded'],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.paymentState).toEqual(['unpaid', 'partially_refunded']);

    const mixed = plainToInstance(QueryOrderDto, {
      paymentState: ['unpaid,pending', 'unpaid'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.paymentState).toEqual(['unpaid', 'pending']);
  });

  it('inherits multi-select paymentState on AdminQueryOrderDto', async () => {
    const adminDto = plainToInstance(AdminQueryOrderDto, {
      paymentState: 'paid,refunded',
    });
    expect(await validate(adminDto)).toEqual([]);
    expect(adminDto.paymentState).toEqual(['paid', 'refunded']);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['paid,'],
    [',paid'],
    ['paid,,failed'],
    [[]],
    [['paid', '']],
    ['invalid'],
    [['paid', 'invalid']],
  ])('rejects invalid paymentState input %j', async (paymentState) => {
    const dto = plainToInstance(QueryOrderDto, { paymentState });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('paymentState');
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      QueryOrderDto.prototype,
      'paymentState',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: [...PAYMENT_STATE_VALUES],
      },
    });
  });
});
