import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PaymentEventsConsumer } from './payment-events.consumer.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ConsumedEventRepository } from '../common/inbox/consumed-event.repository.js';
import { ORDER_CONSTANTS } from '../common/constants/order.constants.js';

describe('PaymentEventsConsumer', () => {
  let consumer: PaymentEventsConsumer;
  let prismaMock: {
    $transaction: ReturnType<typeof vi.fn>;
    $queryRaw: ReturnType<typeof vi.fn>;
    order: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    orderExtraCost: {
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
  };
  let consumedRepoMock: {
    recordEventIfNew: ReturnType<typeof vi.fn>;
  };
  let contextMock: {
    getChannelRef: ReturnType<typeof vi.fn>;
    getMessage: ReturnType<typeof vi.fn>;
  };
  let channelMock: {
    ack: ReturnType<typeof vi.fn>;
    nack: ReturnType<typeof vi.fn>;
  };
  const originalMsg = { fields: { deliveryTag: 1 } };

  const mockOrderId = '11111111-1111-1111-1111-111111111111';
  const mockEventId = 'evt-payment-1';

  beforeEach(() => {
    channelMock = {
      ack: vi.fn(),
      nack: vi.fn(),
    };
    contextMock = {
      getChannelRef: vi.fn().mockReturnValue(channelMock),
      getMessage: vi.fn().mockReturnValue(originalMsg),
    };

    prismaMock = {
      $transaction: vi.fn(async (cb: any) => cb(prismaMock)),
      $queryRaw: vi.fn().mockResolvedValue([{ id: mockOrderId }]),
      order: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: mockOrderId, paymentState: 'unpaid' }),
        update: vi.fn(),
      },
      orderExtraCost: {
        findFirst: vi.fn(),
        update: vi.fn(),
        aggregate: vi.fn(),
      },
    };
    consumedRepoMock = {
      recordEventIfNew: vi.fn(),
    };

    consumer = new PaymentEventsConsumer(
      prismaMock as unknown as PrismaService,
      consumedRepoMock as unknown as ConsumedEventRepository,
    );
  });

  describe('handlePaymentSucceeded', () => {
    it('should update paymentState to paid when event is new within transaction and ACK after commit', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.update.mockResolvedValue({ id: mockOrderId, paymentState: 'paid' });

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await consumer.handlePaymentSucceeded(payload, contextMock);

      expect(prismaMock.$transaction).toHaveBeenCalled();
      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(consumedRepoMock.recordEventIfNew).toHaveBeenCalledWith(
        mockEventId,
        ORDER_CONSTANTS.EVENT_PAYMENT_SUCCEEDED,
        prismaMock,
      );
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: { paymentState: 'paid' },
      });
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
      expect(channelMock.nack).not.toHaveBeenCalled();
    });

    it('should skip duplicate payment.succeeded events and ACK message', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(false);

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await consumer.handlePaymentSucceeded(payload, contextMock);

      expect(prismaMock.$transaction).toHaveBeenCalled();
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
      expect(channelMock.nack).not.toHaveBeenCalled();
    });

    it('should reject without requeue when eventId is missing', async () => {
      const payload = {
        orderId: mockOrderId,
      };

      await consumer.handlePaymentSucceeded(payload, contextMock);

      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(channelMock.nack).toHaveBeenCalledWith(originalMsg, false, false);
      expect(channelMock.ack).not.toHaveBeenCalled();
    });

    it('should reject without requeue when orderId is missing', async () => {
      const payload = {
        eventId: mockEventId,
      };

      await consumer.handlePaymentSucceeded(payload, contextMock);

      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(channelMock.nack).toHaveBeenCalledWith(originalMsg, false, false);
      expect(channelMock.ack).not.toHaveBeenCalled();
    });

    it('should rollback transaction and NACK with requeue when DB operation fails', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.update.mockRejectedValue(new Error('DB connection dead'));

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await expect(consumer.handlePaymentSucceeded(payload, contextMock)).rejects.toThrow(
        'DB connection dead',
      );

      expect(channelMock.nack).toHaveBeenCalledWith(originalMsg, false, true);
      expect(channelMock.ack).not.toHaveBeenCalled();
    });

    it.each(['refunded', 'partially_refunded'] as const)(
      'does not overwrite order.paymentState when already %s',
      async (existingState) => {
        consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
        prismaMock.order.findUnique.mockResolvedValue({
          id: mockOrderId,
          paymentState: existingState,
        });

        await consumer.handlePaymentSucceeded(
          { eventId: mockEventId, orderId: mockOrderId },
          contextMock,
        );

        expect(prismaMock.$queryRaw).toHaveBeenCalled();
        expect(prismaMock.order.update).not.toHaveBeenCalled();
        expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
      },
    );
  });

  describe('handlePaymentFailed', () => {
    it('should update paymentState to failed when event is new within transaction and ACK after commit', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.update.mockResolvedValue({ id: mockOrderId, paymentState: 'failed' });

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await consumer.handlePaymentFailed(payload, contextMock);

      expect(prismaMock.$transaction).toHaveBeenCalled();
      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(consumedRepoMock.recordEventIfNew).toHaveBeenCalledWith(
        mockEventId,
        ORDER_CONSTANTS.EVENT_PAYMENT_FAILED,
        prismaMock,
      );
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: { paymentState: 'failed' },
      });
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
      expect(channelMock.nack).not.toHaveBeenCalled();
    });

    it('should skip duplicate payment.failed events and ACK message', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(false);

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await consumer.handlePaymentFailed(payload, contextMock);

      expect(prismaMock.$transaction).toHaveBeenCalled();
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
      expect(channelMock.nack).not.toHaveBeenCalled();
    });

    it('should reject without requeue when eventId is missing', async () => {
      const payload = {
        orderId: mockOrderId,
      };

      await consumer.handlePaymentFailed(payload, contextMock);

      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(channelMock.nack).toHaveBeenCalledWith(originalMsg, false, false);
      expect(channelMock.ack).not.toHaveBeenCalled();
    });

    it('should rollback transaction and NACK with requeue when DB operation fails', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.update.mockRejectedValue(new Error('Deadlock detected'));

      const payload = {
        eventId: mockEventId,
        orderId: mockOrderId,
      };

      await expect(consumer.handlePaymentFailed(payload, contextMock)).rejects.toThrow(
        'Deadlock detected',
      );

      expect(channelMock.nack).toHaveBeenCalledWith(originalMsg, false, true);
      expect(channelMock.ack).not.toHaveBeenCalled();
    });

    it.each(['paid', 'partially_refunded', 'refunded'] as const)(
      'does not let late payment.failed overwrite order.paymentState=%s',
      async (existingState) => {
        consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
        prismaMock.order.findUnique.mockResolvedValue({
          id: mockOrderId,
          paymentState: existingState,
        });

        await consumer.handlePaymentFailed(
          { eventId: 'evt-late-failed', orderId: mockOrderId },
          contextMock,
        );

        expect(prismaMock.$queryRaw).toHaveBeenCalled();
        expect(prismaMock.order.update).not.toHaveBeenCalled();
        expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
        expect(channelMock.nack).not.toHaveBeenCalled();
      },
    );
  });

  describe('handlePaymentRefunded (HG-99 cancel auto-refund sync)', () => {
    it('updates order.paymentState to refunded on full cancellation refund and ACKs', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.findUnique.mockResolvedValue({
        id: mockOrderId,
        paymentState: 'paid',
      });
      prismaMock.order.update.mockResolvedValue({
        id: mockOrderId,
        paymentState: 'refunded',
      });

      await (consumer as any).handlePaymentRefunded(
        {
          eventId: 'evt-refund-1',
          payload: {
            orderId: mockOrderId,
            paymentId: 'pay-1',
            refundId: 'ref-1',
            amount: '350000',
            refundAmount: '350000',
            paymentStatus: 'refunded',
          },
        },
        contextMock,
      );

      expect(consumedRepoMock.recordEventIfNew).toHaveBeenCalledWith(
        'evt-refund-1',
        ORDER_CONSTANTS.EVENT_PAYMENT_REFUNDED,
        prismaMock,
      );
      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: { paymentState: 'refunded' },
      });
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
    });

    it('updates order.paymentState to partially_refunded when partial and never downgrades refunded', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.order.findUnique.mockResolvedValue({
        id: mockOrderId,
        paymentState: 'paid',
      });

      await (consumer as any).handlePaymentRefunded(
        {
          eventId: 'evt-refund-partial',
          payload: {
            orderId: mockOrderId,
            amount: '350000',
            refundAmount: '100000',
          },
        },
        contextMock,
      );

      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: { paymentState: 'partially_refunded' },
      });

      prismaMock.order.update.mockClear();
      prismaMock.order.findUnique.mockResolvedValue({
        id: mockOrderId,
        paymentState: 'refunded',
      });

      await (consumer as any).handlePaymentRefunded(
        {
          eventId: 'evt-refund-late-partial',
          payload: {
            orderId: mockOrderId,
            paymentStatus: 'partially_refunded',
          },
        },
        contextMock,
      );
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(channelMock.ack).toHaveBeenCalledTimes(2);
    });

    it('skips order.update when resolutionId is present (owned by HG-82 dispute refund reconciliation)', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);

      await (consumer as any).handlePaymentRefunded(
        {
          eventId: 'evt-dispute-refund',
          payload: {
            orderId: mockOrderId,
            resolutionId: '88888888-8888-8888-8888-888888888888',
            paymentStatus: 'refunded',
          },
        },
        contextMock,
      );

      expect(consumedRepoMock.recordEventIfNew).toHaveBeenCalledWith(
        'evt-dispute-refund',
        ORDER_CONSTANTS.EVENT_PAYMENT_REFUNDED,
        prismaMock,
      );
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(channelMock.ack).toHaveBeenCalledWith(originalMsg);
    });
  });

  describe('handlePaymentExtraCostSucceeded & handlePaymentExtraCostFailed (HG-99)', () => {
    const mockExtraCostId = '77777777-7777-7777-7777-777777777777';

    it('locks Order, marks extraCost paid, recalculates Order.extraCostsTotal via aggregate SUM, and deduplicates replays', async () => {
      consumedRepoMock.recordEventIfNew
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      prismaMock.orderExtraCost.findFirst.mockResolvedValue({
        id: mockExtraCostId,
        orderId: mockOrderId,
        status: 'approved',
        paymentState: 'unpaid',
        paidAt: null,
      });
      prismaMock.orderExtraCost.aggregate.mockResolvedValue({
        _sum: { amount: 150000 },
      });

      const envelope = {
        eventId: 'evt-extra-ok-1',
        payload: {
          orderId: mockOrderId,
          extraCostId: mockExtraCostId,
          extraAmount: '150000',
          paidAt: '2026-11-29T10:30:00.000Z',
        },
      };

      await consumer.handlePaymentExtraCostSucceeded(envelope, contextMock);

      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(prismaMock.orderExtraCost.update).toHaveBeenCalledWith({
        where: { id: mockExtraCostId },
        data: {
          paymentState: 'paid',
          paidAt: new Date('2026-11-29T10:30:00.000Z'),
          activePaymentAttemptId: null,
          paymentReservedAt: null,
          version: { increment: 1 },
        },
      });
      expect(prismaMock.orderExtraCost.aggregate).toHaveBeenCalledWith({
        where: { orderId: mockOrderId, status: 'approved', paymentState: 'paid' },
        _sum: { amount: true },
      });
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: { extraCostsTotal: 150000 },
      });
      expect(channelMock.ack).toHaveBeenCalledTimes(1);

      // Duplicate event -> skipped without mutating DB again
      await consumer.handlePaymentExtraCostSucceeded(envelope, contextMock);
      expect(prismaMock.orderExtraCost.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.order.update).toHaveBeenCalledTimes(1);
      expect(channelMock.ack).toHaveBeenCalledTimes(2);
    });

    it('NEVER marks a cancelled extraCost paid or includes it in Order.extraCostsTotal on delayed payment.extra_cost.succeeded (PR #116 P1 #02)', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValueOnce(true);
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: mockExtraCostId,
        orderId: mockOrderId,
        status: 'cancelled',
        paymentState: 'unpaid',
        paidAt: null,
      });

      await consumer.handlePaymentExtraCostSucceeded(
        {
          eventId: 'evt-extra-ok-cancelled',
          payload: {
            orderId: mockOrderId,
            extraCostId: mockExtraCostId,
            extraAmount: '150000',
            paidAt: '2026-12-02T10:00:00.000Z',
          },
        },
        contextMock,
      );

      expect(prismaMock.orderExtraCost.update).not.toHaveBeenCalled();
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(channelMock.ack).toHaveBeenCalledTimes(1);
    });

    it('marks extraCost failed on payment.extra_cost.failed only when approved, not paid, and matching activePaymentAttemptId', async () => {
      consumedRepoMock.recordEventIfNew.mockResolvedValue(true);
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: mockExtraCostId,
        orderId: mockOrderId,
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: 'attempt-1',
      });

      await consumer.handlePaymentExtraCostFailed(
        {
          eventId: 'evt-extra-fail-1',
          payload: { orderId: mockOrderId, extraCostId: mockExtraCostId, attemptId: 'attempt-1' },
        },
        contextMock,
      );

      expect(prismaMock.orderExtraCost.update).toHaveBeenCalledWith({
        where: { id: mockExtraCostId },
        data: {
          paymentState: 'failed',
          activePaymentAttemptId: null,
          paymentReservedAt: null,
          version: { increment: 1 },
        },
      });

      // Stale failed event from an older attempt must NOT clear a newer active attempt reservation
      prismaMock.orderExtraCost.update.mockClear();
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: mockExtraCostId,
        orderId: mockOrderId,
        status: 'approved',
        paymentState: 'pending',
        activePaymentAttemptId: 'attempt-2',
      });
      await consumer.handlePaymentExtraCostFailed(
        {
          eventId: 'evt-extra-fail-stale-attempt',
          payload: { orderId: mockOrderId, extraCostId: mockExtraCostId, attemptId: 'attempt-1' },
        },
        contextMock,
      );
      expect(prismaMock.orderExtraCost.update).not.toHaveBeenCalled();

      // Late failed event after extraCost is already paid -> ignored!
      prismaMock.orderExtraCost.update.mockClear();
      prismaMock.orderExtraCost.findFirst.mockResolvedValueOnce({
        id: mockExtraCostId,
        orderId: mockOrderId,
        status: 'approved',
        paymentState: 'paid',
      });

      await consumer.handlePaymentExtraCostFailed(
        {
          eventId: 'evt-extra-fail-late',
          payload: { orderId: mockOrderId, extraCostId: mockExtraCostId },
        },
        contextMock,
      );
      expect(prismaMock.orderExtraCost.update).not.toHaveBeenCalled();
    });
  });

  describe('handlePaymentSettled (PR #116 P1 #03)', () => {
    it('locks Order, sets settlementClaimState=settled + settledAt, and deduplicates replays', async () => {
      consumedRepoMock.recordEventIfNew
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: mockOrderId,
        settlementClaimState: 'claimed',
        settledAt: null,
      });

      const envelope = {
        eventId: 'evt-settled-1',
        payload: {
          orderId: mockOrderId,
          settledAt: '2026-12-02T12:00:00.000Z',
        },
      };

      await consumer.handlePaymentSettled(envelope, contextMock);

      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: mockOrderId },
        data: {
          settlementClaimState: 'settled',
          settledAt: new Date('2026-12-02T12:00:00.000Z'),
        },
      });
      expect(channelMock.ack).toHaveBeenCalledTimes(1);

      // Duplicate replay -> no second DB update
      await consumer.handlePaymentSettled(envelope, contextMock);
      expect(prismaMock.order.update).toHaveBeenCalledTimes(1);
      expect(channelMock.ack).toHaveBeenCalledTimes(2);
    });
  });
});
