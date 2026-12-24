import { describe, it, expect, vi } from 'vitest';
import { InspectionDeadlineSchedulerService } from './inspection-deadline-scheduler.service.js';

describe('Inspection deadline scheduler', () => {
  it('scans persisted due reports and invokes transactional recheck even after restart', async () => {
    const prisma = { orderInspection: { findMany: vi.fn().mockResolvedValue([{ orderId: '1' }, { orderId: '2' }]) } };
    const orders = { expireInspection: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false) };
    const now = new Date();
    const scheduler = new InspectionDeadlineSchedulerService(prisma as never, orders as never);
    expect(await scheduler.scan(now)).toBe(1);
    expect(prisma.orderInspection.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ decisionId: null, decisionResumedAt: null, decisionDeadlineAt: { lte: now } }) }));
    expect(orders.expireInspection).toHaveBeenCalledWith('1', now);
    expect(orders.expireInspection).toHaveBeenCalledWith('2', now);
  });
});
