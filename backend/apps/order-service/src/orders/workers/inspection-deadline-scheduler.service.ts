import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PollBackoff, safeOutboxError } from '@app/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { OrdersService } from '../orders.service.js';

@Injectable()
export class InspectionDeadlineSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InspectionDeadlineSchedulerService.name);
  private readonly backoff = new PollBackoff();
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(private readonly prisma: PrismaService, private readonly orders: OrdersService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.scan(), 15_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async scan(now = new Date()): Promise<number> {
    if (this.processing || !this.backoff.ready()) return 0;
    this.processing = true;
    let count = 0;
    try {
      const due = await this.prisma.orderInspection.findMany({
        where: {
          decisionId: null, decisionResumedAt: null, decisionDeadlineAt: { lte: now },
          order: { status: 'confirmed', paymentState: 'paid', inspectionPolicyVersion: { not: null }, inspectionResolutionId: null },
        },
        orderBy: [{ decisionDeadlineAt: 'asc' }, { id: 'asc' }],
        select: { orderId: true },
        take: 50,
      });
      for (const row of due) {
        try {
          if (await this.orders.expireInspection(row.orderId, now)) count++;
        } catch (err) {
          this.logger.error(`Inspection deadline processing failed for order ${row.orderId}: ${safeOutboxError(err)}`);
        }
      }
      const reminders = await this.prisma.orderInspection.findMany({
        where: {
          decisionId: null, decisionResumedAt: null, reminderEnqueuedAt: null,
          decisionDeadlineAt: { gt: now, lte: new Date(now.getTime() + 300_000) },
          order: { status: 'confirmed', paymentState: 'paid', inspectionPolicyVersion: { not: null }, inspectionResolutionId: null },
        },
        orderBy: [{ decisionDeadlineAt: 'asc' }, { id: 'asc' }],
        select: { orderId: true },
        take: 50,
      });
      for (const row of reminders) {
        try {
          await this.orders.remindInspection(row.orderId, now);
        } catch (err) {
          this.logger.error(`Inspection reminder processing failed for order ${row.orderId}: ${safeOutboxError(err)}`);
        }
      }
      this.backoff.reset();
    } catch (err) {
      this.backoff.fail();
      this.logger.error(`Inspection deadline scan failed: ${safeOutboxError(err)}`);
    } finally {
      this.processing = false;
    }
    return count;
  }
}
