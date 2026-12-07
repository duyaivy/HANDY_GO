import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdminQueryReconciliationsDto,
  RECONCILIATION_STATUS_VALUES,
} from './admin-query-reconciliations.dto.js';

describe('AdminQueryReconciliationsDto', () => {
  it('accepts omitted status', async () => {
    const dto = plainToInstance(AdminQueryReconciliationsDto, {});
    expect(await validate(dto)).toEqual([]);
    expect(dto.status).toBeUndefined();
  });

  it('transforms single, comma-separated, repeated array, and mixed status values', async () => {
    const single = plainToInstance(AdminQueryReconciliationsDto, {
      status: 'pending_reconciliation',
    });
    expect(await validate(single)).toEqual([]);
    expect(single.status).toEqual(['pending_reconciliation']);

    const csv = plainToInstance(AdminQueryReconciliationsDto, {
      status: RECONCILIATION_STATUS_VALUES.join(','),
    });
    expect(await validate(csv)).toEqual([]);
    expect(csv.status).toEqual([...RECONCILIATION_STATUS_VALUES]);

    const arr = plainToInstance(AdminQueryReconciliationsDto, {
      status: ['pending_reconciliation', 'quarantined'],
    });
    expect(await validate(arr)).toEqual([]);
    expect(arr.status).toEqual(['pending_reconciliation', 'quarantined']);

    const mixed = plainToInstance(AdminQueryReconciliationsDto, {
      status: ['replayed,reconciled_late', 'replayed'],
    });
    expect(await validate(mixed)).toEqual([]);
    expect(mixed.status).toEqual(['replayed', 'reconciled_late']);
  });

  it.each([
    [''],
    ['   '],
    [','],
    ['pending_reconciliation,'],
    [',pending_reconciliation'],
    ['pending_reconciliation,,quarantined'],
    [[]],
    [['pending_reconciliation', '']],
    ['invalid'],
    [['pending_reconciliation', 'invalid']],
  ])('rejects invalid status input %j', async (status) => {
    const dto = plainToInstance(AdminQueryReconciliationsDto, { status });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('status');
  });

  it('exposes array enum metadata for Swagger', () => {
    const meta = Reflect.getMetadata(
      'swagger/apiModelProperties',
      AdminQueryReconciliationsDto.prototype,
      'status',
    );
    expect(meta).toMatchObject({
      type: 'array',
      isArray: true,
      items: {
        type: 'string',
        enum: [...RECONCILIATION_STATUS_VALUES],
      },
    });
  });
});
