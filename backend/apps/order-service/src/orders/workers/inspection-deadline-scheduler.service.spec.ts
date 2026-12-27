import { describe, it, expect, vi } from 'vitest';
import { InspectionDeadlineSchedulerService } from './inspection-deadline-scheduler.service.js';

describe('Inspection deadline scheduler', () => {
  it('scans persisted due reports and invokes transactional recheck even after restart', async () => {
    const prisma = { orderInspection: { findMany: vi.fn().mockResolvedValueOnce([{ orderId: '1' }, { orderId: '2' }]).mockResolvedValueOnce([{ orderId: '3' }]) } };
    const orders = { expireInspection: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false), remindInspection: vi.fn().mockResolvedValue(true) };
    const now = new Date();
    const scheduler = new InspectionDeadlineSchedulerService(prisma as never, orders as never);
    expect(await scheduler.scan(now)).toBe(1);
    expect(prisma.orderInspection.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ decisionId: null, decisionResumedAt: null, decisionDeadlineAt: { lte: now } }) }));
    expect(orders.expireInspection).toHaveBeenCalledWith('1', now);
    expect(orders.expireInspection).toHaveBeenCalledWith('2', now);
    expect(prisma.orderInspection.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: expect.objectContaining({ decisionId: null, decisionResumedAt: null, reminderEnqueuedAt: null, decisionDeadlineAt: { gt: now, lte: new Date(now.getTime() + 300_000) } }) }));
    expect(orders.remindInspection).toHaveBeenCalledWith('3', now);
  });
});
