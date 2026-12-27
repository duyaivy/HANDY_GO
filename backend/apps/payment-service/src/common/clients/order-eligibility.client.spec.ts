import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@app/config';
import { OrderEligibilityClient } from './order-eligibility.client.js';

const orderId = randomUUID();
const customerUserId = randomUUID();
const workerUserId = randomUUID();
const validUpfront = {
  orderId,
  customerUserId,
  workerUserId,
  status: 'created',
  completedAt: null,
  settlementEligibleAt: null,
  paymentState: 'unpaid',
  paymentFlow: 'upfront_escrow' as const,
  agreedPrice: '350000.00',
  currency: 'VND',
  isEligibleForPayment: true,
  isEligibleForSettlement: false,
  hasOpenDispute: false,
};

const validSettlement = {
  orderId,
  customerUserId,
  workerUserId,
  status: 'completed',
  completedAt: '2026-11-01T00:00:00.000Z',
  settlementEligibleAt: '2026-11-02T12:00:00.000Z',
  paymentState: 'paid',
  paymentFlow: 'upfront_escrow' as const,
  agreedPrice: '350000.00',
  extraCostsTotal: '50000.00',
  finalTotalAmount: '400000.00',
  unpaidApprovedExtraCostCount: 0,
  currency: 'VND',
  isEligibleForPayment: false,
  paymentReason: "Order status is 'completed', upfront payment is only allowed in 'created' or 'confirmed'",
  isEligibleForSettlement: true,
  hasOpenDispute: false,
};

function client(overrides: Partial<ConfigService> = {}) {
  const config = {
    getUrl: () => 'http://order-service:3004',
    apiPrefix: 'api/v1',
    internalServiceSecret: 'test-secret',
    upstreamTimeoutMs: 1000,
    ...overrides,
  } as ConfigService;
  return new OrderEligibilityClient(config);
}

afterEach(() => vi.unstubAllGlobals());

describe('OrderEligibilityClient', () => {
  it('preserves zero, policy version and acknowledgement in trusted eligibility', async () => {
    const terms = { inspectionFeeSnapshot: '0', inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: false };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      data: { ...validUpfront, isEligibleForPayment: false, ...terms },
    })));
    await expect(client().getEligibility(orderId)).resolves.toMatchObject({ ...terms, inspectionFeeSnapshot: 0n });
  });

  it.each([
    { inspectionFeeSnapshot: '0', inspectionAcknowledged: true },
    { inspectionFeeSnapshot: '0', inspectionPolicyVersion: 'inspection-v1' },
    { inspectionFeeSnapshot: '0.5', inspectionPolicyVersion: 'inspection-v1', inspectionAcknowledged: true },
  ])('rejects invalid inspection fields in the Order response (%j)', async (terms) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: { ...validUpfront, ...terms } })));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
  });
  it('uses the trusted internal endpoint and parses upfront payment eligibility on created/confirmed orders', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: validUpfront }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(client().getEligibility(orderId)).resolves.toMatchObject({
      orderId,
      customerUserId,
      workerUserId,
      status: 'created',
      paymentState: 'unpaid',
      amount: 350000n,
      isEligibleForPayment: true,
      isEligibleForSettlement: false,
      hasOpenDispute: false,
      completedAt: null,
      settlementEligibleAt: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(`http://order-service:3004/api/v1/internal/orders/${orderId}/payment-eligibility`),
      expect.objectContaining({ method: 'GET', headers: { 'x-internal-secret': 'test-secret' } }),
    );
  });

  it('parses 36h settlement eligibility, dispute flag, and optional extra-cost totals when completed and paid', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: validSettlement }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(client().getEligibility(orderId)).resolves.toMatchObject({
      orderId,
      status: 'completed',
      paymentState: 'paid',
      amount: 350000n,
      isEligibleForPayment: false,
      isEligibleForSettlement: true,
      hasOpenDispute: false,
      completedAt: new Date(validSettlement.completedAt),
      settlementEligibleAt: new Date(validSettlement.settlementEligibleAt),
      extraCostsTotal: 50000n,
      finalTotalAmount: 400000n,
      unpaidApprovedExtraCostCount: 0,
    });
  });

  it('does not duplicate the API prefix in configured URLs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: validUpfront }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await client({ getUrl: () => 'http://order-service:3004/api/v1/' }).getEligibility(orderId);
    expect(fetchMock.mock.calls[0][0].toString()).toContain('/api/v1/internal/orders/');
    expect(fetchMock.mock.calls[0][0].toString()).not.toContain('/api/v1/api/v1/');
  });

  it.each([
    { ...validUpfront, orderId: randomUUID() },
    { ...validUpfront, customerUserId: workerUserId },
    { ...validUpfront, agreedPrice: '1.50' },
    { ...validUpfront, currency: 'USD' },
    { ...validUpfront, isEligibleForPayment: 'true' },
    { ...validUpfront, isEligibleForSettlement: 'false' },
    { ...validUpfront, hasOpenDispute: 'false' },
    { ...validUpfront, status: 'in_progress', isEligibleForPayment: true },
    { ...validUpfront, paymentFlow: 'unknown_flow' },
    { ...validUpfront, paymentFlow: '' },
    { ...validUpfront, paymentFlow: 123 },
    { ...validUpfront, paymentFlow: undefined, status: 'cancelled', isEligibleForPayment: true },
    { ...validUpfront, paymentState: 'paid', isEligibleForPayment: true },
    { ...validSettlement, status: 'created', isEligibleForSettlement: true },
    { ...validSettlement, paymentState: 'unpaid', isEligibleForSettlement: true },
    { ...validSettlement, hasOpenDispute: true, isEligibleForSettlement: true },
    { ...validSettlement, settlementEligibleAt: 'not-a-date' },
    { ...validSettlement, extraCostsTotal: '-10' },
    { ...validSettlement, finalTotalAmount: '0' },
    { ...validSettlement, unpaidApprovedExtraCostCount: -1 },
  ])('fails closed on invalid Order response', async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data }), { status: 200 })));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
  });

  it('preserves an explicit ineligible result without treating it as success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              ...validUpfront,
              status: 'cancelled',
              isEligibleForPayment: false,
              isEligibleForSettlement: false,
            },
          }),
          { status: 200 },
        ),
      ),
    );
    await expect(client().getEligibility(orderId)).resolves.toMatchObject({
      status: 'cancelled',
      isEligibleForPayment: false,
      isEligibleForSettlement: false,
    });
  });

  it('fails closed when the secret is missing, upstream errors or the response is malformed', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(client({ internalServiceSecret: '' }).getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
    fetchMock.mockRejectedValueOnce(new Error('network error'));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
  });

  it('distinguishes an unknown order and rejects invalid input', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 404 });
    await expect(client().getEligibility('not-a-uuid')).rejects.toMatchObject({ status: 400 });
  });

  describe('getExtraCost', () => {
    const extraCostId = randomUUID();
    const validExtraCost = {
      orderId,
      orderStatus: 'in_progress',
      customerUserId,
      workerUserId,
      extraCostId,
      itemName: 'Thay tụ điều hòa',
      amount: '150000.00',
      status: 'approved',
      paymentState: 'unpaid',
      approvedAt: '2026-11-29T10:00:00.000Z',
    };

    it('fetches and parses approved extra cost details from the trusted internal endpoint', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ data: validExtraCost }), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(client().getExtraCost(orderId, extraCostId)).resolves.toEqual({
        orderId,
        orderStatus: 'in_progress',
        customerUserId,
        workerUserId,
        extraCostId,
        itemName: 'Thay tụ điều hòa',
        amount: 150000n,
        status: 'approved',
        paymentState: 'unpaid',
        approvedAt: new Date('2026-11-29T10:00:00.000Z'),
      });
      expect(fetchMock).toHaveBeenCalledWith(
        new URL(`http://order-service:3004/api/v1/internal/orders/${orderId}/extra-costs/${extraCostId}`),
        expect.objectContaining({ method: 'GET', headers: { 'x-internal-secret': 'test-secret' } }),
      );
    });

    it('rejects invalid UUID inputs with 400 and maps upstream 404 to Not Found', async () => {
      await expect(client().getExtraCost('bad-order', extraCostId)).rejects.toMatchObject({ status: 400 });
      await expect(client().getExtraCost(orderId, 'bad-extra')).rejects.toMatchObject({ status: 400 });

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
      await expect(client().getExtraCost(orderId, extraCostId)).rejects.toMatchObject({ status: 404 });
    });

    it.each([
      { ...validExtraCost, orderId: randomUUID() },
      { ...validExtraCost, extraCostId: randomUUID() },
      { ...validExtraCost, customerUserId: workerUserId },
      { ...validExtraCost, amount: '0' },
      { ...validExtraCost, amount: '1200.50' },
      { ...validExtraCost, status: 'unknown_status' },
      { ...validExtraCost, paymentState: '' },
      { ...validExtraCost, approvedAt: 'invalid-date' },
    ])('fails closed with 503 when Order extra cost contract is invalid', async (data) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data }), { status: 200 })));
      await expect(client().getExtraCost(orderId, extraCostId)).rejects.toMatchObject({ status: 503 });
    });
  });

  describe('PR #116 contracts: legacy_postpaid eligibility, extra-cost reservation, and settlement-claim', () => {
    const extraCostId = randomUUID();
    const paymentId = randomUUID();

    it('accepts completed/in_progress payable orders when paymentFlow=legacy_postpaid and rejects them for upfront_escrow', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                orderId,
                customerUserId,
                workerUserId,
                status: 'completed',
                paymentState: 'unpaid',
                paymentFlow: 'legacy_postpaid',
                agreedPrice: '200000.00',
                currency: 'VND',
                isEligibleForPayment: true,
                isEligibleForSettlement: false,
                hasOpenDispute: false,
                completedAt: '2026-11-28T10:00:00.000Z',
                settlementEligibleAt: '2026-11-28T10:00:00.000Z',
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().getEligibility(orderId)).resolves.toMatchObject({
        paymentFlow: 'legacy_postpaid',
        status: 'completed',
        isEligibleForPayment: true,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                orderId,
                customerUserId,
                workerUserId,
                status: 'completed',
                paymentState: 'unpaid',
                paymentFlow: 'upfront_escrow',
                agreedPrice: '200000.00',
                currency: 'VND',
                isEligibleForPayment: true,
                isEligibleForSettlement: false,
                hasOpenDispute: false,
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
    });

    it.each([
      { omittedAs: 'undefined', paymentFlow: undefined, status: 'in_progress' },
      { omittedAs: 'undefined', paymentFlow: undefined, status: 'awaiting_customer_confirmation' },
      { omittedAs: 'undefined', paymentFlow: undefined, status: 'completed' },
      { omittedAs: 'null', paymentFlow: null, status: 'in_progress' },
      { omittedAs: 'null', paymentFlow: null, status: 'awaiting_customer_confirmation' },
      { omittedAs: 'null', paymentFlow: null, status: 'completed' },
    ])(
      'falls back to legacy_postpaid when pre-HG-99 order-service omits paymentFlow ($omittedAs) for $status legacy orders',
      async ({ paymentFlow, status }) => {
        const { paymentFlow: _unused, ...withoutFlow } = validUpfront;
        const payload =
          paymentFlow === undefined
            ? { ...withoutFlow, status, isEligibleForPayment: true }
            : { ...withoutFlow, paymentFlow: null, status, isEligibleForPayment: true };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: payload }), { status: 200 })));

        await expect(client().getEligibility(orderId)).resolves.toMatchObject({
          orderId,
          status,
          paymentFlow: 'legacy_postpaid',
          isEligibleForPayment: true,
        });
      },
    );

    it('restricts explicit upfront_escrow payable orders strictly to created and confirmed statuses', async () => {
      for (const status of ['created', 'confirmed'] as const) {
        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue(
            new Response(
              JSON.stringify({
                data: {
                  ...validUpfront,
                  paymentFlow: 'upfront_escrow',
                  status,
                  isEligibleForPayment: true,
                },
              }),
              { status: 200 },
            ),
          ),
        );
        await expect(client().getEligibility(orderId)).resolves.toMatchObject({
          paymentFlow: 'upfront_escrow',
          status,
          isEligibleForPayment: true,
        });
      }

      for (const status of ['in_progress', 'awaiting_customer_confirmation', 'completed'] as const) {
        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue(
            new Response(
              JSON.stringify({
                data: {
                  ...validUpfront,
                  paymentFlow: 'upfront_escrow',
                  status,
                  isEligibleForPayment: true,
                },
              }),
              { status: 200 },
            ),
          ),
        );
        await expect(client().getEligibility(orderId)).rejects.toMatchObject({ status: 503 });
      }
    });

    it('maps reserveExtraCostPayment reserved, rejected (409), and unknown (5xx) outcomes cleanly', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                outcome: 'reserved',
                orderId,
                orderStatus: 'in_progress',
                customerUserId,
                workerUserId,
                extraCostId,
                amount: '100000.00',
                status: 'approved',
                paymentState: 'pending',
                activePaymentAttemptId: 'att-1',
                approvedAt: '2026-12-02T01:00:00.000Z',
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().reserveExtraCostPayment(orderId, extraCostId, 'att-1')).resolves.toMatchObject({
        outcome: 'reserved',
        extraCost: { amount: 100000n, paymentState: 'pending', activePaymentAttemptId: 'att-1' },
      });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ code: 'INVALID_STATE_TRANSITION', message: "Extra cost status is 'cancelled'" }), {
            status: 409,
          }),
        ),
      );
      await expect(client().reserveExtraCostPayment(orderId, extraCostId, 'att-1')).resolves.toMatchObject({
        outcome: 'rejected',
        status: 409,
      });

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
      await expect(client().reserveExtraCostPayment(orderId, extraCostId, 'att-1')).resolves.toMatchObject({
        outcome: 'unknown',
      });
    });

    it('maps claimSettlement claimed, denied (DISPUTE_ACTIVE), and unknown outcomes cleanly', async () => {
      const claimId = `settlement-claim:${paymentId}:1`;
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                outcome: 'claimed',
                orderId,
                status: 'completed',
                paymentState: 'paid',
                paymentFlow: 'upfront_escrow',
                hasOpenDispute: false,
                claimId,
                settlementEligibleAt: '2026-12-02T00:00:00.000Z',
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().claimSettlement(orderId, { paymentId, claimId })).resolves.toMatchObject({
        outcome: 'claimed',
        claimId,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                outcome: 'denied',
                orderId,
                status: 'disputed',
                paymentState: 'paid',
                paymentFlow: 'upfront_escrow',
                hasOpenDispute: true,
                denyCode: 'DISPUTE_ACTIVE',
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().claimSettlement(orderId, { paymentId, claimId })).resolves.toMatchObject({
        outcome: 'denied',
        denyCode: 'DISPUTE_ACTIVE',
        hasOpenDispute: true,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              data: {
                outcome: 'denied',
                orderId,
                status: 'completed',
                paymentState: 'paid',
                paymentFlow: 'upfront_escrow',
                hasOpenDispute: false,
                denyCode: 'CLAIM_RELEASED',
                reason: 'Settlement claim ID was already released',
              },
            }),
            { status: 200 },
          ),
        ),
      );
      await expect(client().claimSettlement(orderId, { paymentId, claimId })).resolves.toMatchObject({
        outcome: 'denied',
        denyCode: 'CLAIM_RELEASED',
        hasOpenDispute: false,
      });

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
      await expect(client().claimSettlement(orderId, { paymentId, claimId })).resolves.toMatchObject({
        outcome: 'unknown',
      });
    });
  });
});
