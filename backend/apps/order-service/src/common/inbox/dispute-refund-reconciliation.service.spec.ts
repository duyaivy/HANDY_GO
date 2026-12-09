import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DisputeRefundReconciliationService } from './dispute-refund-reconciliation.service.js';

describe('DisputeRefundReconciliationService listReconciliations', () => {
  let prismaMock: any;
  let service: DisputeRefundReconciliationService;

  beforeEach(() => {
    prismaMock = {
      inboundEventReconciliation: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    service = new DisputeRefundReconciliationService(prismaMock, {} as any);
  });

  it('rejects non-admin roles', async () => {
    await expect(
      service.listReconciliations({}, ['Customer']),
    ).rejects.toThrow(ForbiddenException);
  });

  it('supports single, comma-separated, and deduplicated array status filters', async () => {
    await service.listReconciliations(
      { status: 'pending_reconciliation' },
      ['Admin'],
    );
    expect(
      prismaMock.inboundEventReconciliation.findMany,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: 'pending_reconciliation' },
      }),
    );

    await service.listReconciliations(
      { status: 'pending_reconciliation,quarantined' },
      ['Admin'],
    );
    expect(
      prismaMock.inboundEventReconciliation.findMany,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: { in: ['pending_reconciliation', 'quarantined'] } },
      }),
    );

    await service.listReconciliations(
      { status: ['replayed', 'reconciled_late', 'replayed'] },
      ['Admin'],
    );
    expect(
      prismaMock.inboundEventReconciliation.findMany,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: { in: ['replayed', 'reconciled_late'] } },
      }),
    );
  });

  it.each([
    '',
    '   ',
    'pending_reconciliation,',
    [],
    ['pending_reconciliation', 'unknown_status'],
    'unknown_status',
  ])('rejects invalid status filter %j', async (status) => {
    await expect(
      service.listReconciliations({ status: status as any }, ['Admin']),
    ).rejects.toThrow(BadRequestException);
  });
});
