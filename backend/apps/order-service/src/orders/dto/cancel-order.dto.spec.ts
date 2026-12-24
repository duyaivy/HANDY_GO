import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CancelOrderDto } from './cancel-order.dto.js';

describe('CancelOrderDto mixed-version payload', () => {
  it.each([{ reason: 'Customer changed plans' }, { cancelReason: 'Customer changed plans' }])(
    'accepts canonical or historical Mobile reason %j', async payload => {
      const dto = plainToInstance(CancelOrderDto, payload);
      expect(await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
      expect(dto.reason).toBe('Customer changed plans');
    },
  );
  it.each([{}, { cancelReason: 'x' }, { reason: 'Customer changed plans', inspectionReportId: 'wrong' }])(
    'rejects invalid payload %j', async payload => {
      expect(await validate(plainToInstance(CancelOrderDto, payload))).not.toHaveLength(0);
    },
  );
});
