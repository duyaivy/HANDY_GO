import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Prisma } from '@prisma/order-client';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { OrdersService } from './orders.service.js';
import { OrdersController } from './orders.controller.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { OrderOutboxRepository } from '../common/outbox/order-outbox.repository.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';
import { ORDER_ERROR_CODES } from '../common/constants/order-errors.js';
import { CreateOrderExtraCostDto } from './dto/create-order-extra-cost.dto.js';

describe('OrderExtraCost lifecycle & HG-99 guards', () => {
  const orderId = randomUUID();
  const customerId = randomUUID();
  const workerId = randomUUID();
  const strangerId = randomUUID();
  const serviceId = randomUUID();

  let orderState: Record<string, any>;
  let extraCosts: Map<string, Record<string, any>>;
  let outboxEvents: Array<Record<string, any>>;
  let prismaMock: Record<string, any>;
  let service: OrdersService;
  let controller: OrdersController;

  beforeEach(() => {
    const now = new Date('2026-11-29T10:00:00.000Z');
    orderState = {
      id: orderId,
      orderCode: 'ORD-HG99-EC',
      serviceRequestId: randomUUID(),
      bookingProposalId: randomUUID(),
      customerUserId: customerId,
      workerUserId: workerId,
      serviceId,
      selectionSource: 'bid',
      selectedBidId: randomUUID(),
      selectedMatchResultId: null,
      agreedPrice: new Prisma.Decimal('350000.00'),
      extraCostsTotal: new Prisma.Decimal('0.00'),
      agreedScope: 'Sửa điều hòa âm trần',
      scheduledAt: now,
      addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
      latitude: new Prisma.Decimal('16.06'),
      longitude: new Prisma.Decimal('108.21'),
      status: 'in_progress',
      paymentState: 'paid',
      confirmedAt: now,
      startedAt: now,
      workerFinishedAt: null,
      completedAt: null,
      firstCompletedAt: null,
      cancelledAt: null,
      cancelReason: null,
      disputedAt: null,
      disputeReason: null,
      disputeCategory: null,
      disputePreviousStatus: null,
      disputeResolvedAt: null,
      disputeResolutionNote: null,
      version: 2,
      createdAt: now,
      updatedAt: now,
    };

    extraCosts = new Map();
    outboxEvents = [];

    const matchesExtraWhere = (row: Record<string, any>, where: Record<string, any>): boolean => {
      if (where.id && row.id !== where.id) return false;
      if (where.orderId && row.orderId !== where.orderId) return false;
      if (typeof where.status === 'string' && row.status !== where.status) return false;
      if (where.paymentState?.not && row.paymentState === where.paymentState.not) return false;
      if (where.paymentState?.in && !where.paymentState.in.includes(row.paymentState)) return false;
      if (Array.isArray(where.OR)) {
        return where.OR.some((branch: Record<string, any>) => matchesExtraWhere(row, branch));
      }
      return true;
    };

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: orderId }]),
      order: {
        findUnique: vi.fn(async () => ({ ...orderState })),
        findUniqueOrThrow: vi.fn(async () => ({ ...orderState })),
        updateMany: vi.fn(async ({ where, data }: any) => {
          if (where.status && orderState.status !== where.status) return { count: 0 };
          const { version: _v, ...rest } = data;
          Object.assign(orderState, rest, { version: orderState.version + 1 });
          return { count: 1 };
        }),
      },
      orderEvidence: {
        count: vi.fn().mockResolvedValue(1),
      },
      orderStatusHistory: {
        create: vi.fn(async ({ data }: any) => ({
          id: randomUUID(),
          createdAt: new Date(),
          ...data,
        })),
      },
      orderExtraCost: {
        create: vi.fn(async ({ data }: any) => {
          const id = randomUUID();
          const createdAt = new Date('2026-11-29T10:05:00.000Z');
          const row = {
            id,
            approvedAt: null,
            rejectedAt: null,
            rejectionNote: null,
            paidAt: null,
            cancelledAt: null,
            version: 0,
            createdAt,
            updatedAt: createdAt,
            ...data,
          };
          extraCosts.set(id, row);
          return { ...row };
        }),
        findFirst: vi.fn(async ({ where }: any) => {
          for (const row of extraCosts.values()) {
            if (matchesExtraWhere(row, where)) return { ...row };
          }
          return null;
        }),
        findUniqueOrThrow: vi.fn(async ({ where }: any) => {
          const found = extraCosts.get(where.id);
          if (!found) throw new Error('Extra cost missing');
          return { ...found };
        }),
        findMany: vi.fn(async ({ where }: any) =>
          [...extraCosts.values()]
            .filter((r) => !where?.orderId || r.orderId === where.orderId)
            .map((r) => ({ ...r })),
        ),
        count: vi.fn(async ({ where }: any) =>
          [...extraCosts.values()].filter((r) => matchesExtraWhere(r, where)).length,
        ),
        updateMany: vi.fn(async ({ where, data }: any) => {
          const row = extraCosts.get(where.id);
          if (!row || !matchesExtraWhere(row, where)) return { count: 0 };
          const { version: _v, ...rest } = data;
          Object.assign(row, rest, {
            version: row.version + 1,
            updatedAt: new Date('2026-11-29T10:10:00.000Z'),
          });
          return { count: 1 };
        }),
      },
    };

    prismaMock = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      order: {
        findUnique: vi.fn(async ({ include }: any) => ({
          ...orderState,
          ...(include?.extraCosts ? { extraCosts: [...extraCosts.values()] } : {}),
          ...(include?.statusHistory ? { statusHistory: [] } : {}),
          ...(include?.evidences ? { evidences: [] } : {}),
        })),
        aggregate: vi.fn(),
        count: vi.fn(),
        groupBy: vi.fn(),
      },
      orderExtraCost: tx.orderExtraCost,
    };

    const outboxRepo: Pick<OrderOutboxRepository, 'createEvent'> = {
      createEvent: vi.fn(async (event: any) => {
        outboxEvents.push(event);
        return event;
      }),
    };

    service = new OrdersService(
      prismaMock as unknown as PrismaService,
      outboxRepo as unknown as OrderOutboxRepository,
    );
    controller = new OrdersController(service);
  });

  it('validates CreateOrderExtraCostDto bounds (positive integer VND, itemName 2..200, reason 3..2000)', async () => {
    const valid = plainToInstance(CreateOrderExtraCostDto, {
      itemName: 'Thay tụ điện',
      amount: 120000,
      reason: 'Tụ điện cũ bị phù hỏng không đề được block',
    });
    expect(await validate(valid)).toHaveLength(0);

    for (const invalid of [
      { itemName: 'A', amount: 120000, reason: 'Hợp lệ' },
      { itemName: 'Thay tụ', amount: 0, reason: 'Hợp lệ' },
      { itemName: 'Thay tụ', amount: -50000, reason: 'Hợp lệ' },
      { itemName: 'Thay tụ', amount: 50000.5, reason: 'Hợp lệ' },
      { itemName: 'Thay tụ', amount: 50000, reason: 'ab' },
    ]) {
      const dto = plainToInstance(CreateOrderExtraCostDto, invalid);
      expect((await validate(dto)).length).toBeGreaterThan(0);
    }
  });

  it('allows only the assigned worker to create extra costs while order is in_progress and paid', async () => {
    await expect(
      service.createExtraCost(orderId, customerId, {
        itemName: 'Ống đồng 2m',
        amount: 150000,
        reason: 'Ống cũ bị gãy',
      }),
    ).rejects.toThrow(ForbiddenException);

    orderState.status = 'confirmed';
    await expect(
      service.createExtraCost(orderId, workerId, {
        itemName: 'Ống đồng 2m',
        amount: 150000,
        reason: 'Ống cũ bị gãy',
      }),
    ).rejects.toMatchObject({
      response: { code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION },
    });

    orderState.status = 'in_progress';
    orderState.paymentState = 'unpaid';
    await expect(
      service.createExtraCost(orderId, workerId, {
        itemName: 'Ống đồng 2m',
        amount: 150000,
        reason: 'Ống cũ bị gãy',
      }),
    ).rejects.toMatchObject({
      response: { code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION },
    });

    orderState.paymentState = 'paid';
    const createdRes = await controller.createExtraCost(orderId, workerId, {
      itemName: 'Ống đồng 2m',
      amount: 150000,
      reason: 'Ống cũ bị gãy âm tường',
    });

    expect(createdRes.statusCode).toBe(201);
    expect(createdRes.data).toMatchObject({
      orderId,
      itemName: 'Ống đồng 2m',
      amount: '150000',
      status: 'pending_approval',
      paymentState: 'unpaid',
      createdByUserId: workerId,
    });
    expect(outboxEvents.at(-1)).toMatchObject({
      eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_CREATED,
      payload: expect.objectContaining({
        orderId,
        extraCostId: createdRes.data.id,
        amount: '150000',
      }),
    });

    // Visibility check on listExtraCosts
    await expect(service.listExtraCosts(orderId, strangerId, ['Customer'])).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.listExtraCosts(orderId, customerId, ['Customer'])).resolves.toHaveLength(1);
    await expect(service.listExtraCosts(orderId, strangerId, ['Admin'])).resolves.toHaveLength(1);
  });

  it('lets customer approve or reject pending extra costs, and allows customer/worker to cancel unpaid extra costs without deadlock', async () => {
    const ec1 = await service.createExtraCost(orderId, workerId, {
      itemName: 'Nạp bổ sung gas R32',
      amount: 180000,
      reason: 'Thiếu áp suất gas tiêu chuẩn',
    });
    const ec2 = await service.createExtraCost(orderId, workerId, {
      itemName: 'Vệ sinh dàn nóng phụ',
      amount: 90000,
      reason: 'Bám bụi dày',
    });

    // Worker cannot approve or reject
    await expect(service.approveExtraCost(orderId, ec1.id, workerId)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.rejectExtraCost(orderId, ec2.id, workerId, { rejectionNote: 'No' }),
    ).rejects.toThrow(ForbiddenException);

    // Unknown extraCostId -> 404 EXTRA_COST_NOT_FOUND
    await expect(
      service.approveExtraCost(orderId, randomUUID(), customerId),
    ).rejects.toThrow(NotFoundException);

    // Customer approves ec1 and rejects ec2
    const approved = await service.approveExtraCost(orderId, ec1.id, customerId);
    expect(approved).toMatchObject({
      id: ec1.id,
      status: 'approved',
      paymentState: 'unpaid',
      approvedAt: expect.any(Date),
    });
    expect(outboxEvents.find((e) => e.eventType === ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_APPROVED)).toMatchObject({
      payload: expect.objectContaining({
        orderId,
        extraCostId: ec1.id,
        customerUserId: customerId,
        workerUserId: workerId,
        itemName: 'Nạp bổ sung gas R32',
        amount: '180000',
      }),
    });

    const rejected = await service.rejectExtraCost(orderId, ec2.id, customerId, {
      rejectionNote: 'Chưa cần vệ sinh dàn phụ',
    });
    expect(rejected).toMatchObject({
      id: ec2.id,
      status: 'rejected',
      rejectionNote: 'Chưa cần vệ sinh dàn phụ',
    });

    // Simulate failed payment on ec1 (customer wallet insufficient), then worker cancels ec1 to avoid deadlock
    extraCosts.get(ec1.id)!.paymentState = 'failed';
    const cancelled = await service.cancelExtraCost(orderId, ec1.id, workerId);
    expect(cancelled).toMatchObject({
      id: ec1.id,
      status: 'cancelled',
      cancelledAt: expect.any(Date),
    });
    expect(outboxEvents.at(-1)).toMatchObject({
      eventType: ORDER_CONSTANTS.EVENT_ORDER_EXTRA_COST_CANCELLED,
      payload: expect.objectContaining({ extraCostId: ec1.id, cancelledByUserId: workerId }),
    });

    // Paid extra cost CANNOT be cancelled
    const ec3 = await service.createExtraCost(orderId, workerId, {
      itemName: 'Thay ống thoát nước',
      amount: 50000,
      reason: 'Ống thoát bị nứt',
    });
    await service.approveExtraCost(orderId, ec3.id, customerId);
    extraCosts.get(ec3.id)!.paymentState = 'paid';

    await expect(service.cancelExtraCost(orderId, ec3.id, customerId)).rejects.toThrow(
      ConflictException,
    );
  });

  it('blocks finish() and confirmCompletion() with INVALID_STATE_TRANSITION while extra costs are unpaid, and emits finalTotalAmount once paid', async () => {
    const ec = await service.createExtraCost(orderId, workerId, {
      itemName: 'Thay van khóa đồng',
      amount: 100000,
      reason: 'Van cũ bị rò nước',
    });

    // 1. Blocked at finish() while pending_approval
    await expect(service.finish(orderId, workerId)).rejects.toMatchObject({
      response: { code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION },
    });

    // 2. Customer approves -> still unpaid -> still blocked at finish()
    await service.approveExtraCost(orderId, ec.id, customerId);
    await expect(service.finish(orderId, workerId)).rejects.toMatchObject({
      response: { code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION },
    });

    // 3. Even if order were awaiting_customer_confirmation with unpaid approved extra cost, confirmCompletion() blocks it
    orderState.status = 'awaiting_customer_confirmation';
    await expect(service.confirmCompletion(orderId, customerId)).rejects.toMatchObject({
      response: { code: ORDER_ERROR_CODES.INVALID_STATE_TRANSITION },
    });

    // 4. Customer pays extra cost -> extraCostsTotal = 100000 -> finish() & confirmCompletion() succeed!
    orderState.status = 'in_progress';
    extraCosts.get(ec.id)!.paymentState = 'paid';
    extraCosts.get(ec.id)!.paidAt = new Date('2026-11-29T10:20:00.000Z');
    orderState.extraCostsTotal = new Prisma.Decimal('100000.00');

    const detail = await service.findById(orderId, customerId, ['Customer']);
    expect(detail).toMatchObject({
      agreedPrice: '350000',
      extraCostsTotal: '100000',
      finalTotalAmount: '450000',
      hasUnpaidApprovedExtraCosts: false,
    });
    expect(detail.extraCosts).toHaveLength(1);

    const finished = await service.finish(orderId, workerId);
    expect(finished.status).toBe('awaiting_customer_confirmation');

    const completed = await service.confirmCompletion(orderId, customerId);
    expect(completed.status).toBe('completed');
    expect(outboxEvents.at(-1)).toMatchObject({
      eventType: ORDER_CONSTANTS.EVENT_ORDER_COMPLETED,
      payload: expect.objectContaining({
        orderId,
        agreedPrice: '350000',
        extraCostsTotal: '100000',
        finalTotalAmount: '450000',
        currency: 'VND',
      }),
    });
  });

  it('includes paid extraCostsTotal in getOrderSummary()', async () => {
    prismaMock.order.aggregate.mockResolvedValue({
      _count: { id: 2 },
      _sum: {
        agreedPrice: new Prisma.Decimal('700000'),
        extraCostsTotal: new Prisma.Decimal('150000'),
      },
    });
    prismaMock.order.count.mockResolvedValue(0);
    prismaMock.order.groupBy
      .mockResolvedValueOnce([{ serviceId, _count: { id: 2 } }])
      .mockResolvedValueOnce([
        {
          serviceId,
          _sum: {
            agreedPrice: new Prisma.Decimal('700000'),
            extraCostsTotal: new Prisma.Decimal('150000'),
          },
        },
      ]);

    const summary = await service.getOrderSummary(workerId, 'worker', ['Worker']);
    expect(summary).toEqual({
      completedCount: 2,
      cancelledCount: 0,
      totalCompletedAmount: 850000,
      totalServiceRevenue: 850000,
      byService: [{ serviceId, orderCount: 2, revenue: 850000 }],
    });
  });
});
