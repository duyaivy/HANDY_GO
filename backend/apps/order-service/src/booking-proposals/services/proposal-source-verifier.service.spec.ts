import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { WorkerSelectionSource } from '@prisma/order-client';
import { ProposalSourceVerifierService } from './proposal-source-verifier.service.js';
import type { ConfigService } from '@app/config';

describe('ProposalSourceVerifierService (BE-10)', () => {
  let service: ProposalSourceVerifierService;
  let configMock: {
    get: ReturnType<typeof vi.fn>;
    internalServiceSecret: string;
    isProduction: boolean;
  };

  const originalFetch = globalThis.fetch;
  const mockFetch = vi.fn();

  beforeEach(() => {
    globalThis.fetch = mockFetch;
    configMock = {
      get: vi.fn((key: string) => {
        if (key === 'BIDDING_SERVICE_URL') return 'http://localhost:3003';
        if (key === 'ORDER_ENABLE_MOCK_VERIFIER') return 'false';
        return undefined;
      }),
      internalServiceSecret: 'secret-12345',
      isProduction: false,
    };

    service = new ProposalSourceVerifierService(configMock as unknown as ConfigService);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  describe('Production safety & mock prevention', () => {
    it('throws critical security violation when mock verifier is enabled in production', () => {
      configMock.isProduction = true;
      configMock.get = vi.fn((key: string) => {
        if (key === 'ORDER_ENABLE_MOCK_VERIFIER') return 'true';
        return undefined;
      });

      expect(() => new ProposalSourceVerifierService(configMock as unknown as ConfigService)).toThrow(
        'CRITICAL SECURITY VIOLATION: Mock verifier cannot be enabled in production environments.',
      );
    });

    it('allows mock verifier in non-production when explicitly enabled', async () => {
      configMock.isProduction = false;
      configMock.get = vi.fn((key: string) => {
        if (key === 'ORDER_ENABLE_MOCK_VERIFIER') return 'true';
        return undefined;
      });

      const devService = new ProposalSourceVerifierService(configMock as unknown as ConfigService);
      await expect(
        devService.verifyProposalSource({
          selectionSource: WorkerSelectionSource.bid,
          serviceRequestId: 'req-1',
          workerUserId: 'worker-1',
          sourceBidId: 'bid-dev-mock-1',
        }),
      ).resolves.not.toThrow();
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('Real run: Bid source verification against Bidding Service', () => {
    const validParams = {
      selectionSource: WorkerSelectionSource.bid,
      serviceRequestId: 'req-1111',
      workerUserId: 'worker-2222',
      sourceBidId: 'bid-3333',
    };
    const acceptanceParams = { ...validParams, purpose: 'accept-proposal' as const };

    it('uses the authenticated acceptance policy for a source bid that has expired', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({ data: { eligible: true, bid: { status: 'expired', amount: 150000.5 } } }),
      });

      await expect(service.verifyProposalSource(acceptanceParams)).resolves.toBeUndefined();
      const [url, init] = mockFetch.mock.calls[0];
      expect(new URL(url).searchParams.get('purpose')).toBe('accept-proposal');
      expect(init.headers['x-internal-secret']).toBe('secret-12345');
    });

    it.each([
      [150000.50, HttpStatus.BAD_REQUEST, 'INVALID_STATE_TRANSITION'],
      [10000000000, HttpStatus.BAD_REQUEST, 'INVALID_STATE_TRANSITION'],
      [500, HttpStatus.BAD_REQUEST, 'BID_PRICE_BELOW_MINIMUM'],
      [undefined, HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE'],
    ])('rejects an invalid source amount of %s for a new legacy proposal', async (amount, status, code) => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({ data: { eligible: true, bid: { amount } } }),
      });
      await expect(service.verifyProposalSource(validParams)).rejects.toMatchObject({
        status, response: { code },
      });
    });

    it('passes when Bidding Service returns 200 with eligible=true', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({
          data: {
            eligible: true,
            bid: { id: 'bid-3333', amount: 300000 },
          },
        }),
      });

      await expect(service.verifyProposalSource({ ...validParams, minimumPrice: 150000 })).resolves.not.toThrow();
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3003/api/v1/internal/bids/bid-3333/eligibility?requestId=req-1111&workerId=worker-2222',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'x-internal-secret': 'secret-12345',
          }),
        }),
      );
    });

    it('rejects a bid below the frozen floor even when it is otherwise eligible', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({ data: { eligible: true, bid: { amount: 149999 } } }),
      });
      await expect(service.verifyProposalSource({ ...acceptanceParams, minimumPrice: 150000 })).rejects.toMatchObject({
        status: 400, response: { code: 'BID_PRICE_BELOW_MINIMUM', data: { minimumAllowedPrice: 150000 } },
      });
    });

    it('throws 400 when Bidding Service returns 200 with eligible=false (bid expired or status inactive)', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({
          data: {
            eligible: false,
            reason: 'Báo giá đã hết hạn hiệu lực',
          },
        }),
      });

      await expect(service.verifyProposalSource(validParams)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        message: 'Báo giá đã hết hạn hiệu lực',
      });
    });

    it('throws 400 when Bidding Service returns 404/400 (bid not found or mismatched request/worker)', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 404,
        json: async () => ({
          message: 'Báo giá không tồn tại',
        }),
      });

      await expect(service.verifyProposalSource(validParams)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        message: 'Báo giá không tồn tại',
      });
    });

    it.each([403, 500])('throws 503 when Bidding Service cannot authenticate or respond (%s)', async (status) => {
      mockFetch.mockResolvedValueOnce({
        status,
      });

      await expect(service.verifyProposalSource(validParams)).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
    });

    it('throws 503 fail-closed when Bidding Service call times out or throws network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection timeout'));

      await expect(service.verifyProposalSource(validParams)).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
    });
  });

  describe('Real run: Recommendation source verification (PR42-05)', () => {
    const recommendationParams = {
      selectionSource: WorkerSelectionSource.recommendation,
      serviceRequestId: 'req-1',
      workerUserId: 'worker-1',
      sourceMatchResultId: 'match-1',
    };

    it('passes when Matching Service returns 200 with isEligible=true', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({ isEligible: true }),
      });

      await expect(service.verifyProposalSource(recommendationParams)).resolves.toBeUndefined();
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3004/api/v1/internal/matching/results/match-1/eligibility?serviceRequestId=req-1&workerUserId=worker-1',
        expect.objectContaining({
          method: 'GET',
          headers: { 'x-internal-secret': 'secret-12345' },
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('throws 400 when Matching Service returns 200 with isEligible=false', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 200,
        json: async () => ({ isEligible: false, reason: 'Yêu cầu không còn hiệu lực' }),
      });

      await expect(service.verifyProposalSource(recommendationParams)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        message: expect.stringContaining('Yêu cầu không còn hiệu lực'),
      });
    });

    it('throws 400 when Matching Service returns 404/400', async () => {
      mockFetch.mockResolvedValueOnce({
        status: 404,
        json: async () => ({ message: 'Không tìm thấy kết quả matching' }),
      });

      await expect(service.verifyProposalSource(recommendationParams)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        message: expect.stringContaining('Không tìm thấy kết quả matching'),
      });
    });

    it('strictly fails-closed (503) when Matching Service is unavailable or times out', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection timeout'));

      await expect(service.verifyProposalSource(recommendationParams)).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
    });
  });
});
