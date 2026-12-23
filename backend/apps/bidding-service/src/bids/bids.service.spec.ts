import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { randomUUID } from 'crypto';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { BidsService } from './bids.service.js';
import { RoundsService } from '../rounds/rounds.service.js';
import { EVENT_PATTERNS } from '@app/common';
const TEST_INTERNAL_SECRET = 'test-internal-secret';
process.env.INTERNAL_SERVICE_SECRET = TEST_INTERNAL_SECRET;

describe('BidsService', () => {
  let service: BidsService;
  let prismaMock: any;
  let roundsServiceMock: any;
  let verifierMock: any;

  beforeEach(() => {
    prismaMock = {
      biddingRound: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      bid: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      bidRevision: {
        create: vi.fn(),
      },
      outboxEvent: {
        create: vi.fn(),
        count: vi.fn().mockResolvedValue(0),
      },
      $transaction: vi.fn(async (cb: (tx: any) => any) => {
        return cb(prismaMock);
      }),
    };

    roundsServiceMock = {
      expireRoundIfNeeded: vi.fn(),
    };
    verifierMock = {
      verifyEligibility: vi.fn().mockResolvedValue({ serviceId: 'srv-1', minimumBidPriceSnapshot: null }),
      verifyWorkerHardEligibility: vi.fn(),
    };

    service = new BidsService(
      prismaMock,
      roundsServiceMock as unknown as RoundsService,
      undefined,
      verifierMock,
    );
  });

  describe('submitBid (BID-03)', () => {
    afterEach(() => vi.useRealTimers());

    it.each(['bid', 'round'])('rechecks the %s deadline after waiting for the transaction', async (deadline) => {
      vi.useFakeTimers();
      const start = Date.now();
      const expires = new Date(start + 1000);
      const future = new Date(start + 100000);
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1', status: 'open', opensAt: new Date(start - 1000),
        closesAt: deadline === 'round' ? expires : future,
      });
      prismaMock.$transaction.mockImplementationOnce(async (callback) => {
        vi.setSystemTime(expires);
        return callback(prismaMock);
      });
      await expect(service.submitBid('worker-1', 'req-1', {
        amount: 200000, validUntil: (deadline === 'bid' ? expires : future).toISOString(),
      })).rejects.toBeInstanceOf(BadRequestException);
      expect(prismaMock.bid.create).not.toHaveBeenCalled();
      expect(prismaMock.biddingRound.update).not.toHaveBeenCalled();
      expect(prismaMock.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('rejects a fractional bid on a legacy request before writing', async () => {
      await expect(service.submitBid('worker-1', 'req-1', { amount: 150000.50 }))
        .rejects.toThrow('Mức báo giá không hợp lệ.');
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a bid above the base floor and below the inspection fee', async () => {
      verifierMock.verifyEligibility.mockResolvedValue({
        serviceId: 'srv-1', minimumBidPriceSnapshot: 150000,
        inspectionPolicyVersion: 'inspection-v1', inspectionFee: 250000, minimumAllowedPrice: 250000,
      });
      await expect(service.submitBid('worker-1', 'req-1', { amount: 249999 }))
        .rejects.toMatchObject({ response: { code: 'BID_PRICE_BELOW_MINIMUM', data: { minimumAllowedPrice: 250000 } } });
      expect(prismaMock.bid.create).not.toHaveBeenCalled();
    });

    it.each([100000, 149999])('rejects %s before persistence or outbox writes', async (amount) => {
      verifierMock.verifyEligibility.mockResolvedValue({ serviceId: 'srv-1', minimumBidPriceSnapshot: 150000 });
      await expect(service.submitBid('worker-1', 'req-1', { amount })).rejects.toMatchObject({
        status: 400,
        response: { code: 'BID_PRICE_BELOW_MINIMUM', data: { minimumAllowedPrice: 150000 } },
      });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(prismaMock.bid.create).not.toHaveBeenCalled();
      expect(prismaMock.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException if round does not exist', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue(null);

      await expect(
        service.submitBid('worker-1', 'req-1', { amount: 200000 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if round is not open', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        status: 'closed',
        closesAt: new Date(Date.now() + 10000),
      });

      await expect(
        service.submitBid('worker-1', 'req-1', { amount: 200000 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if round deadline has expired', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        status: 'open',
        closesAt: new Date(Date.now() - 10000),
      });

      await expect(
        service.submitBid('worker-1', 'req-1', { amount: 200000 }),
      ).rejects.toThrow(BadRequestException);
      expect(roundsServiceMock.expireRoundIfNeeded).toHaveBeenCalled();
    });

    it('should throw BadRequestException if validUntil is in the past', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        status: 'open',
        closesAt: new Date(Date.now() + 100000),
      });

      await expect(
        service.submitBid('worker-1', 'req-1', {
          amount: 200000,
          validUntil: new Date(Date.now() - 10000).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException if worker already submitted a bid for this round', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        status: 'open',
        closesAt: new Date(Date.now() + 100000),
      });
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'existing-bid-1',
        workerId: 'worker-1',
      });

      await expect(
        service.submitBid('worker-1', 'req-1', { amount: 200000 }),
      ).rejects.toThrow(ConflictException);
    });

    it.each([150000, 180000, 500000])('accepts %s, increments count and creates an outbox event', async (amount) => {
      verifierMock.verifyEligibility.mockResolvedValue({
        serviceId: 'srv-1', minimumBidPriceSnapshot: 150000,
        basePriceMax: 450000, aiRefPriceMin: 200000, aiRefPriceMax: 350000,
      });
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        status: 'open',
        closesAt: new Date(Date.now() + 100000),
      });
      prismaMock.bid.findUnique.mockResolvedValue(null);

      const createdBid = {
        id: 'bid-1',
        biddingRoundId: 'round-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount,
        message: 'Báo giá nhanh',
        validUntil: null,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
      };
      prismaMock.bid.create.mockResolvedValue(createdBid);

      const result = await service.submitBid('worker-1', 'req-1', {
        amount,
        message: 'Báo giá nhanh',
      });

      expect(result.id).toBe('bid-1');
      expect(result.amount).toBe(amount);
      expect(result.version).toBe(1);
      expect(prismaMock.biddingRound.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'round-1' },
          data: { bidCount: { increment: 1 } },
        }),
      );
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: EVENT_PATTERNS.BID_SUBMITTED,
          }),
        }),
      );
    });
  });

  describe('reviseBid (BID-04)', () => {
    it('rejects a revision below the increased inspection fee', async () => {
      verifierMock.verifyEligibility.mockResolvedValue({
        serviceId: 'srv-1', minimumBidPriceSnapshot: 150000,
        inspectionPolicyVersion: 'inspection-v1', inspectionFee: 250000, minimumAllowedPrice: 250000,
      });
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status: 'active', version: 2,
        amount: 275000, biddingRound: { status: 'open', closesAt: new Date(Date.now() + 100000) }, revisions: [],
      });
      await expect(service.reviseBid('worker-1', 'bid-1', { version: 2, amount: 249999 }))
        .rejects.toMatchObject({ response: { code: 'BID_PRICE_BELOW_MINIMUM', data: { minimumAllowedPrice: 250000 } } });
      expect(prismaMock.bidRevision.create).not.toHaveBeenCalled();
    });

    afterEach(() => vi.useRealTimers());

    it('rejects a fractional revision on a legacy request before writing', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status: 'active', version: 2,
        amount: 175000, biddingRound: { status: 'open', closesAt: new Date(Date.now() + 100000) }, revisions: [],
      });

      await expect(service.reviseBid('worker-1', 'bid-1', { version: 2, amount: 150000.50 }))
        .rejects.toThrow('Mức báo giá không hợp lệ.');
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['inherited', 0],
      ['inherited', 1],
      ['supplied', 1],
    ])('rejects a revision with a %s deadline when price verification ends %i ms after it', async (source, delay) => {
      vi.useFakeTimers();
      const start = Date.now();
      const validUntil = new Date(start + 1000);
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status: 'active', version: 2,
        amount: 175000, validUntil: source === 'inherited' ? validUntil : null,
        biddingRound: { status: 'open', closesAt: new Date(start + 100000) }, revisions: [],
      });
      verifierMock.verifyEligibility.mockImplementationOnce(async () => {
        vi.setSystemTime(validUntil.getTime() + delay);
        return { serviceId: 'srv-1', minimumBidPriceSnapshot: null };
      });

      await expect(service.reviseBid('worker-1', 'bid-1', {
        version: 2, amount: 180000,
        ...(source === 'supplied' ? { validUntil: validUntil.toISOString() } : {}),
      })).rejects.toThrow('Thời hạn báo giá (validUntil) phải lớn hơn thời điểm hiện tại');
      expect(prismaMock.$transaction).toHaveBeenCalledOnce();
      expect(prismaMock.bid.update).not.toHaveBeenCalled();
      expect(prismaMock.bidRevision.create).not.toHaveBeenCalled();
      expect(prismaMock.biddingRound.update).not.toHaveBeenCalled();
      expect(prismaMock.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('rejects a reduction below the frozen price before writing the revision or events', async () => {
      verifierMock.verifyEligibility.mockResolvedValue({ serviceId: 'srv-1', minimumBidPriceSnapshot: 150000 });
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status: 'active', version: 2,
        amount: 175000, biddingRound: { status: 'open', closesAt: new Date(Date.now() + 100000) }, revisions: [],
      });
      await expect(service.reviseBid('worker-1', 'bid-1', { version: 2, amount: 149999 })).rejects.toMatchObject({
        response: { code: 'BID_PRICE_BELOW_MINIMUM', data: { minimumAllowedPrice: 150000 } },
      });
      expect(verifierMock.verifyEligibility).toHaveBeenCalledWith('req-1', 'worker-1', true);
      expect(prismaMock.bidRevision.create).not.toHaveBeenCalled();
      expect(prismaMock.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException if bid not found', async () => {
      prismaMock.bid.findUnique.mockResolvedValue(null);

      await expect(
        service.reviseBid('worker-1', 'bid-999', { version: 1, amount: 230000 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if worker does not own the bid', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        workerId: 'worker-2',
        status: 'active',
        biddingRound: { status: 'open', closesAt: new Date(Date.now() + 10000) },
        revisions: [],
      });

      await expect(
        service.reviseBid('worker-1', 'bid-1', { version: 1, amount: 230000 }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ConflictException if version does not match (optimistic lock collision)', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        workerId: 'worker-1',
        status: 'active',
        version: 2,
        biddingRound: { status: 'open', closesAt: new Date(Date.now() + 10000) },
        revisions: [],
      });

      await expect(
        service.reviseBid('worker-1', 'bid-1', { version: 1, amount: 230000 }),
      ).rejects.toThrow(ConflictException);
    });

    it.each(['supplied', 'inherited', 'none'])('revises a bid with a %s deadline and records one revision', async (source) => {
      const futureDeadline = new Date(Date.now() + 60000);
      const validUntil = source === 'none' ? null : futureDeadline;
      const existingBid = {
        id: 'bid-1',
        biddingRoundId: 'round-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount: 250000,
        message: 'Gia cu',
        validUntil: source === 'inherited' ? futureDeadline : null,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
        biddingRound: { status: 'open', closesAt: new Date(Date.now() + 100000) },
        revisions: [],
      };
      prismaMock.bid.findUnique.mockResolvedValue(existingBid);

      const updatedBid = {
        ...existingBid,
        amount: 220000,
        message: 'Gia moi',
        version: 2,
        revisions: [
          {
            id: 'rev-1',
            revisionNo: 1,
            previousAmount: 250000,
            newAmount: 220000,
            previousMessage: 'Gia cu',
            newMessage: 'Gia moi',
            revisedAt: new Date(),
          },
        ],
      };
      prismaMock.bid.update.mockResolvedValue(updatedBid);

      const result = await service.reviseBid('worker-1', 'bid-1', {
        version: 1,
        amount: 220000,
        message: 'Gia moi',
        ...(source === 'supplied' ? { validUntil: futureDeadline.toISOString() } : {}),
      });

      expect(result.amount).toBe(220000);
      expect(result.version).toBe(2);
      expect(prismaMock.bid.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ validUntil }),
      }));
      expect(prismaMock.bidRevision.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            bidId: 'bid-1',
            revisionNo: 1,
            previousAmount: 250000,
            newAmount: 220000,
          }),
        }),
      );
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: EVENT_PATTERNS.BID_REVISED,
          }),
        }),
      );
    });
  });

  describe('withdrawBid (BID-04)', () => {
    it('should withdraw bid successfully and write outbox event', async () => {
      const existingBid = {
        id: 'bid-1',
        biddingRoundId: 'round-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount: 250000,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
        biddingRound: { status: 'open', closesAt: new Date(Date.now() + 100000) },
        revisions: [],
      };
      prismaMock.bid.findUnique.mockResolvedValue(existingBid);

      const updatedBid = {
        ...existingBid,
        status: 'withdrawn',
        version: 2,
      };
      prismaMock.bid.update.mockResolvedValue(updatedBid);

      const result = await service.withdrawBid('worker-1', 'bid-1', {
        version: 1,
        reason: 'Bận việc đột xuất',
      });

      expect(result.status).toBe('withdrawn');
      expect(result.version).toBe(2);
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: EVENT_PATTERNS.BID_WITHDRAWN,
          }),
        }),
      );
    });
  });

  describe('checkEligibility (BID-06)', () => {
    it.each(['active', 'expired'])('allows acceptance of an expired %s bid while blocking creation', async (status) => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status, amount: 250000.5,
        validUntil: new Date(Date.now() - 1000), biddingRound: { status: 'closed' },
      });
      const identity = { requestId: 'req-1', workerId: 'worker-1' };

      await expect(service.checkEligibility('bid-1', identity)).resolves.toMatchObject({ eligible: false });
      await expect(service.checkEligibility('bid-1', { ...identity, purpose: 'accept-proposal' }))
        .resolves.toMatchObject({ eligible: true, bid: { amount: 250000.5, status } });
    });

    it.each([
      [{ serviceRequestId: 'different-request' }, 'không thuộc về yêu cầu'],
      [{ workerId: 'different-worker' }, 'không thuộc về thợ'],
      [{ status: 'withdrawn' }, 'không còn ở trạng thái khả dụng'],
      [{ biddingRound: { status: 'cancelled' } }, 'đã bị hủy'],
    ])('still rejects ineligible acceptance bids with %j', async (overrides, reason) => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1', serviceRequestId: 'req-1', workerId: 'worker-1', status: 'expired',
        biddingRound: { status: 'closed' }, ...overrides,
      });

      await expect(service.checkEligibility('bid-1', {
        requestId: 'req-1', workerId: 'worker-1', purpose: 'accept-proposal',
      })).resolves.toMatchObject({ eligible: false, reason: expect.stringContaining(reason) });
    });

    it('should return eligible: false if bid does not exist', async () => {
      prismaMock.bid.findUnique.mockResolvedValue(null);

      const result = await service.checkEligibility('bid-999', {
        requestId: 'req-1',
        workerId: 'worker-1',
      });

      expect(result.eligible).toBe(false);
      expect(result.reason).toContain('không tồn tại');
    });

    it('should return eligible: false if requestId does not match', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        serviceRequestId: 'other-req',
        workerId: 'worker-1',
        status: 'active',
        biddingRound: { status: 'open' },
      });

      const result = await service.checkEligibility('bid-1', {
        requestId: 'req-1',
        workerId: 'worker-1',
      });

      expect(result.eligible).toBe(false);
      expect(result.reason).toContain('không thuộc về yêu cầu');
    });

    it('should return eligible: false if workerId does not match', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-2',
        status: 'active',
        biddingRound: { status: 'open' },
      });

      const result = await service.checkEligibility('bid-1', {
        requestId: 'req-1',
        workerId: 'worker-1',
      });

      expect(result.eligible).toBe(false);
      expect(result.reason).toContain('không thuộc về thợ');
    });

    it('should return eligible: false if bid is not active', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        status: 'withdrawn',
        biddingRound: { status: 'open' },
      });

      const result = await service.checkEligibility('bid-1', {
        requestId: 'req-1',
        workerId: 'worker-1',
      });

      expect(result.eligible).toBe(false);
      expect(result.reason).toContain('không còn ở trạng thái khả dụng');
    });

    it('should return eligible: true when all conditions are satisfied', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount: 250000,
        status: 'active',
        version: 1,
        validUntil: new Date(Date.now() + 100000),
        biddingRound: { status: 'open' },
      });

      const result = await service.checkEligibility('bid-1', {
        requestId: 'req-1',
        workerId: 'worker-1',
      });

      expect(result.eligible).toBe(true);
      expect(result.bid?.amount).toBe(250000);
      expect(result.bid?.status).toBe('active');
    });
  });

  describe('Anti-Abuse & Fair Play features', () => {
    it('should throw BadRequestException when worker exceeds max 5 revisions', async () => {
      prismaMock.bid.findUnique.mockResolvedValue({
        id: 'bid-1',
        workerId: 'worker-1',
        status: 'active',
        version: 5,
        amount: 200000,
        submittedAt: new Date(Date.now() - 1000000),
        biddingRound: {
          status: 'open',
          closesAt: new Date(Date.now() + 100000),
        },
        revisions: [
          { revisionNo: 1, revisedAt: new Date(Date.now() - 500000) },
          { revisionNo: 2, revisedAt: new Date(Date.now() - 400000) },
          { revisionNo: 3, revisedAt: new Date(Date.now() - 300000) },
          { revisionNo: 4, revisedAt: new Date(Date.now() - 200000) },
          { revisionNo: 5, revisedAt: new Date(Date.now() - 100000) },
        ],
      });

      await expect(
        service.reviseBid('worker-1', 'bid-1', { version: 5, amount: 190000 }),
      ).rejects.toThrow('Bạn đã đạt giới hạn tối đa 5 lần điều chỉnh báo giá');
    });

    it('should trigger Anti-Sniping and extend closesAt when bid submitted in last 30s', async () => {
      const now = Date.now();
      const closesAtSoon = new Date(now + 20 * 1000); // Còn 20 giây (< 30s)

      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        status: 'open',
        closesAt: closesAtSoon,
      });

      prismaMock.bid.findUnique.mockResolvedValue(null);
      prismaMock.bid.create.mockResolvedValue({
        id: 'bid-new',
        biddingRoundId: 'round-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount: 250000,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
      });

      await service.submitBid('worker-1', 'req-1', { amount: 250000 });

      // Round closesAt should be updated with +2 minutes extension
      expect(prismaMock.biddingRound.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'round-1' },
          data: expect.objectContaining({
            closesAt: expect.any(Date),
          }),
        }),
      );

      // Outbox event bidding.round.extended should be created
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'bidding.round.extended',
          }),
        }),
      );
    });

    it('should NOT extend closesAt when anti-sniping has reached max extensions cap (3 times)', async () => {
      const now = Date.now();
      const closesAtSoon = new Date(now + 20 * 1000); // 20s remaining

      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        status: 'open',
        closesAt: closesAtSoon,
      });

      prismaMock.bid.findUnique.mockResolvedValue(null);
      prismaMock.outboxEvent.count.mockResolvedValue(3); // Already extended 3 times
      prismaMock.bid.create.mockResolvedValue({
        id: 'bid-new',
        biddingRoundId: 'round-1',
        serviceRequestId: 'req-1',
        workerId: 'worker-1',
        amount: 250000,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
      });

      await service.submitBid('worker-1', 'req-1', { amount: 250000 });

      // Round closesAt should NOT be updated with extension
      expect(prismaMock.biddingRound.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            closesAt: expect.any(Date),
          }),
        }),
      );

      // No bidding.round.extended event should be created
      expect(prismaMock.outboxEvent.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'bidding.round.extended',
          }),
        }),
      );
    });

    it('should mask competitor bid amounts (Blind Bidding) when viewer is another worker', async () => {
      const secret = TEST_INTERNAL_SECRET;
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        customerId: 'customer-owner',
      });
      prismaMock.bid.count.mockResolvedValue(2);
      prismaMock.bid.findMany.mockResolvedValue([
        {
          id: 'bid-own',
          biddingRoundId: 'round-1',
          serviceRequestId: 'req-1',
          workerId: 'worker-1',
          amount: 250000,
          message: 'Tin nhắn của tôi',
          validUntil: null,
          status: 'active',
          version: 1,
          submittedAt: new Date(),
          _count: { revisions: 0 },
        },
        {
          id: 'bid-competitor',
          biddingRoundId: 'round-1',
          serviceRequestId: 'req-1',
          workerId: 'worker-2',
          amount: 200000,
          message: 'Báo giá của đối thủ',
          validUntil: null,
          status: 'active',
          version: 1,
          submittedAt: new Date(),
          _count: { revisions: 0 },
        },
      ]);

      // Worker 1 viewing bids through gateway: Worker 2's bid should be masked
      const res = await service.getBidsForRequest(
        'req-1',
        { page: 1, limit: 10 },
        'worker-1',
        'worker',
        secret,
      );

      expect(res.items.length).toBe(2);
      const ownBid = res.items.find((b) => b.id === 'bid-own');
      const competitorBid = res.items.find((b) => b.id === 'bid-competitor');

      expect(ownBid?.isMasked).toBe(false);
      expect(ownBid?.amount).toBe(250000);

      expect(competitorBid?.isMasked).toBe(true);
      expect(competitorBid?.amount).toBe(0);
      expect(competitorBid?.message).toContain('Báo giá kín');
      // FIX-03: Competitor worker MUST NOT receive request-wide bidder index
      expect(res.allBidderWorkerIds).toBeUndefined();
    });

    it('should NOT mask bids and SHOULD provide allBidderWorkerIds when viewer is request owner customer or admin (R01/F03/FIX-03)', async () => {
      const secret = TEST_INTERNAL_SECRET;
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        customerId: 'customer-1',
      });
      prismaMock.bid.count.mockResolvedValue(1);
      prismaMock.bid.findMany.mockResolvedValue([
        {
          id: 'bid-1',
          biddingRoundId: 'round-1',
          serviceRequestId: 'req-1',
          workerId: 'worker-2',
          amount: 200000,
          message: 'Báo giá thợ 2',
          validUntil: null,
          status: 'active',
          version: 1,
          submittedAt: new Date(),
          _count: { revisions: 0 },
        },
      ]);

      // Request owner customer
      const res = await service.getBidsForRequest(
        'req-1',
        { page: 1, limit: 10 },
        'customer-1',
        'customer',
        secret,
      );

      expect(res.items[0].isMasked).toBe(false);
      expect(res.items[0].amount).toBe(200000);
      expect(res.items[0].message).toBe('Báo giá thợ 2');
      // FIX-03: Request owner customer via trusted gateway receives bidder index
      expect(res.allBidderWorkerIds).toEqual(['worker-2']);
    });

    it('should MASK bids and OMIT allBidderWorkerIds when viewer is another customer who does not own the request (R01/F03/FIX-03)', async () => {
      const secret = TEST_INTERNAL_SECRET;
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        customerId: 'owner-customer-id',
      });
      prismaMock.bid.count.mockResolvedValue(1);
      prismaMock.bid.findMany.mockResolvedValue([
        {
          id: 'bid-1',
          biddingRoundId: 'round-1',
          serviceRequestId: 'req-1',
          workerId: 'worker-2',
          amount: 200000,
          message: 'Báo giá thợ 2',
          validUntil: null,
          status: 'active',
          version: 1,
          submittedAt: new Date(),
          _count: { revisions: 0 },
        },
      ]);

      // Non-owner customer
      const res = await service.getBidsForRequest(
        'req-1',
        { page: 1, limit: 10 },
        'other-customer-id',
        'customer',
        secret,
      );

      expect(res.items[0].isMasked).toBe(true);
      expect(res.items[0].amount).toBe(0);
      expect(res.items[0].message).toContain('Báo giá kín');
      // FIX-03: Non-owner customer MUST NOT receive request-wide bidder index
      expect(res.allBidderWorkerIds).toBeUndefined();
    });

    it('should MASK bids and OMIT allBidderWorkerIds when accessed directly without trusted gateway secret (R01/F03/FIX-03 direct port spoofing)', async () => {
      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-1',
        serviceRequestId: 'req-1',
        customerId: 'customer-1',
      });
      prismaMock.bid.count.mockResolvedValue(1);
      prismaMock.bid.findMany.mockResolvedValue([
        {
          id: 'bid-1',
          biddingRoundId: 'round-1',
          serviceRequestId: 'req-1',
          workerId: 'worker-2',
          amount: 200000,
          message: 'Báo giá thợ 2',
          validUntil: null,
          status: 'active',
          version: 1,
          submittedAt: new Date(),
          _count: { revisions: 0 },
        },
      ]);

      // Direct port access without valid secret -> unverified identity headers ignored
      const res = await service.getBidsForRequest(
        'req-1',
        { page: 1, limit: 10 },
        'customer-1',
        'admin',
        undefined, // no secret
      );

      expect(res.items[0].isMasked).toBe(true);
      expect(res.items[0].amount).toBe(0);
      // FIX-03: Untrusted caller MUST NOT receive request-wide bidder index
      expect(res.allBidderWorkerIds).toBeUndefined();
    });

    describe('getInternalBidderWorkerIds (FIX-03 Internal BFF Contract)', () => {
      it('returns allBidderWorkerIds to request owner customer', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue({
          id: 'round-1',
          customerId: 'cust-owner',
        });
        prismaMock.bid.findMany.mockResolvedValue([
          { workerId: 'worker-a' },
          { workerId: 'worker-b' },
        ]);

        const result = await service.getInternalBidderWorkerIds(
          'req-1',
          'cust-owner',
          'customer',
        );

        expect(result).toEqual({
          serviceRequestId: 'req-1',
          allBidderWorkerIds: ['worker-a', 'worker-b'],
        });
      });

      it('returns allBidderWorkerIds to platform admin', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue({
          id: 'round-1',
          customerId: 'cust-owner',
        });
        prismaMock.bid.findMany.mockResolvedValue([{ workerId: 'worker-a' }]);

        const result = await service.getInternalBidderWorkerIds(
          'req-1',
          'admin-user',
          'admin',
        );

        expect(result.allBidderWorkerIds).toEqual(['worker-a']);
      });

      it('rejects competitor worker with ForbiddenException', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue({
          id: 'round-1',
          customerId: 'cust-owner',
        });

        await expect(
          service.getInternalBidderWorkerIds('req-1', 'worker-competitor', 'worker'),
        ).rejects.toThrow(ForbiddenException);
      });

      it('rejects stranger customer with ForbiddenException', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue({
          id: 'round-1',
          customerId: 'cust-owner',
        });

        await expect(
          service.getInternalBidderWorkerIds('req-1', 'stranger-cust', 'customer'),
        ).rejects.toThrow(ForbiddenException);
      });

      it('rejects anonymous caller with ForbiddenException', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue({
          id: 'round-1',
          customerId: 'cust-owner',
        });

        await expect(
          service.getInternalBidderWorkerIds('req-1', undefined, undefined),
        ).rejects.toThrow(ForbiddenException);
      });

      it('throws NotFoundException when bidding round does not exist', async () => {
        prismaMock.biddingRound.findUnique.mockResolvedValue(null);

        await expect(
          service.getInternalBidderWorkerIds('req-nonexistent', 'admin', 'admin'),
        ).rejects.toThrow(NotFoundException);
      });
    });
  });

  describe('Notification Contract Compatibility (P1-04)', () => {
    it('should generate bid.submitted outbox event compatible with notification-service validateNotificationEvent', async () => {
      const roundId = randomUUID();
      const reqId = randomUUID();
      const customerId = randomUUID();
      const workerId = randomUUID();
      const bidId = randomUUID();
      const outboxId = randomUUID();

      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: roundId,
        serviceRequestId: reqId,
        customerId,
        status: 'open',
        closesAt: new Date(Date.now() + 60000),
      });
      prismaMock.biddingRound.updateMany = vi.fn().mockResolvedValue({ count: 1 });
      prismaMock.bid.findUnique.mockResolvedValue(null);
      prismaMock.bid.create.mockResolvedValue({
        id: bidId,
        biddingRoundId: roundId,
        serviceRequestId: reqId,
        workerId,
        amount: 300000,
        message: 'Báo giá chuẩn',
        validUntil: null,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
      });

      let capturedOutboxData: any = null;
      prismaMock.outboxEvent.create.mockImplementation(async (args: any) => {
        capturedOutboxData = args.data;
        return { id: outboxId, ...args.data };
      });

      await service.submitBid(workerId, reqId, { amount: 300000 });

      expect(capturedOutboxData).toBeDefined();
      expect(capturedOutboxData.eventType).toBe('bid.submitted');

      // Envelope generated by OutboxPublisherService:
      const envelope = {
        eventId: outboxId,
        eventType: capturedOutboxData.eventType,
        eventVersion: 1,
        source: 'bidding-service',
        occurredAt: new Date().toISOString(),
        data: capturedOutboxData.payload,
        payload: capturedOutboxData.payload,
      };

      const { validateNotificationEvent } = await import(
        '../../../notification-service/src/events/event-contracts.js'
      );

      const validated = validateNotificationEvent(envelope, 'bid.submitted');
      expect(validated.eventId).toBe(outboxId);
      expect(validated.source).toBe('bidding-service');
      expect(validated.data.bidId).toBe(bidId.toLowerCase());
      expect(validated.data.requestId).toBe(reqId.toLowerCase());
      expect(validated.data.customerId).toBe(customerId.toLowerCase());
    });

    it('should generate bid.revised outbox event compatible with notification-service validateNotificationEvent', async () => {
      const roundId = randomUUID();
      const reqId = randomUUID();
      const customerId = randomUUID();
      const workerId = randomUUID();
      const bidId = randomUUID();
      const outboxId = randomUUID();

      prismaMock.bid.findUnique.mockResolvedValue({
        id: bidId,
        biddingRoundId: roundId,
        serviceRequestId: reqId,
        workerId,
        amount: 300000,
        message: 'Báo giá cũ',
        validUntil: null,
        status: 'active',
        version: 1,
        submittedAt: new Date(Date.now() - 300000),
        biddingRound: {
          id: roundId,
          serviceRequestId: reqId,
          customerId,
          status: 'open',
          closesAt: new Date(Date.now() + 60000),
        },
        revisions: [],
      });
      prismaMock.biddingRound.findUnique = vi.fn().mockResolvedValue({
        id: roundId,
        status: 'open',
        closesAt: new Date(Date.now() + 60000),
      });
      prismaMock.bidRevision.create.mockResolvedValue({ id: randomUUID(), revisionNo: 1 });
      prismaMock.bid.update.mockResolvedValue({
        id: bidId,
        version: 2,
        amount: 280000,
        message: 'Báo giá đã sửa',
        revisions: [{ revisionNo: 1 }],
      });

      let capturedOutboxData: any = null;
      prismaMock.outboxEvent.create.mockImplementation(async (args: any) => {
        capturedOutboxData = args.data;
        return { id: outboxId, ...args.data };
      });

      await service.reviseBid(workerId, bidId, { version: 1, amount: 280000 });

      expect(capturedOutboxData).toBeDefined();
      expect(capturedOutboxData.eventType).toBe('bid.revised');

      const envelope = {
        eventId: outboxId,
        eventType: capturedOutboxData.eventType,
        eventVersion: 1,
        source: 'bidding-service',
        occurredAt: new Date().toISOString(),
        data: capturedOutboxData.payload,
        payload: capturedOutboxData.payload,
      };

      const { validateNotificationEvent } = await import(
        '../../../notification-service/src/events/event-contracts.js'
      );

      const validated = validateNotificationEvent(envelope, 'bid.revised');
      expect(validated.eventId).toBe(outboxId);
      expect(validated.source).toBe('bidding-service');
      expect(validated.data.bidId).toBe(bidId.toLowerCase());
      expect(validated.data.requestId).toBe(reqId.toLowerCase());
      expect(validated.data.customerId).toBe(customerId.toLowerCase());
    });
  });

  describe('Transactional Outbox Reliability (BE-FIX-01)', () => {
    it('should trigger immediate outbox publish post-commit when submitting bid', async () => {
      const mockOutboxPublisher = { triggerPublish: vi.fn() };
      const serviceWithPublisher = new BidsService(
        prismaMock,
        roundsServiceMock as unknown as RoundsService,
        undefined,
        verifierMock,
        undefined,
        undefined,
        mockOutboxPublisher as any,
      );

      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-outbox-1',
        serviceRequestId: 'req-outbox-1',
        status: 'open',
        opensAt: new Date(Date.now() - 3600000),
        closesAt: new Date(Date.now() + 3600000),
        customerId: 'cust-1',
        bidCount: 0,
      });

      prismaMock.bid.findUnique.mockResolvedValue(null);
      prismaMock.biddingRound.update.mockResolvedValue({ id: 'round-outbox-1', bidCount: 1 });
      prismaMock.bid.create.mockResolvedValue({
        id: 'bid-outbox-1',
        biddingRoundId: 'round-outbox-1',
        serviceRequestId: 'req-outbox-1',
        workerId: 'w-1',
        amount: 300000,
        message: null,
        validUntil: null,
        status: 'active',
        version: 1,
        submittedAt: new Date(),
      });
      prismaMock.outboxEvent.create.mockResolvedValue({ id: 'evt-1' });

      await serviceWithPublisher.submitBid('w-1', 'req-outbox-1', { amount: 300000 });

      expect(mockOutboxPublisher.triggerPublish).toHaveBeenCalledTimes(1);
    });

    it('should NOT trigger outbox publish if transaction fails', async () => {
      const mockOutboxPublisher = { triggerPublish: vi.fn() };
      const serviceWithPublisher = new BidsService(
        prismaMock,
        roundsServiceMock as unknown as RoundsService,
        undefined,
        verifierMock,
        undefined,
        undefined,
        mockOutboxPublisher as any,
      );

      prismaMock.biddingRound.findUnique.mockResolvedValue({
        id: 'round-outbox-1',
        serviceRequestId: 'req-outbox-1',
        status: 'open',
        opensAt: new Date(Date.now() - 3600000),
        closesAt: new Date(Date.now() + 3600000),
        customerId: 'cust-1',
        bidCount: 0,
      });

      prismaMock.$transaction.mockRejectedValue(new Error('DB commit failed'));

      await expect(
        serviceWithPublisher.submitBid('w-1', 'req-outbox-1', { amount: 300000 }),
      ).rejects.toThrow('DB commit failed');

      expect(mockOutboxPublisher.triggerPublish).not.toHaveBeenCalled();
    });
  });
});

