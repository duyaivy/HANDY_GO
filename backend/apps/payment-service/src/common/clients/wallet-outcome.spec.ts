import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@app/config';
import { interpretWalletResult } from './wallet-outcome.js';
import { WalletClient } from './wallet.client.js';
import {
  DEFAULT_SETTLEMENT_HOLD_MS,
  resolveSettlementHoldMs,
} from '../domain/settlement-hold.js';
import {
  paymentExtraCostFailedEvent,
  paymentExtraCostSucceededEvent,
  paymentRefundedEvent,
  paymentSettledEvent,
} from '../outbox/payment-events.js';

afterEach(() => vi.unstubAllGlobals());

describe('interpretWalletResult', () => {
  it('preserves the persisted insufficient-funds reason but never trusts an HTTP error message', () => {
    expect(
      interpretWalletResult({
        outcome: 'ok',
        status: 200,
        data: { status: 'failed', failureCode: 'INSUFFICIENT_FUNDS' },
      }),
    ).toEqual({ kind: 'failed', reason: 'INSUFFICIENT_FUNDS' });
    expect(
      interpretWalletResult({
        outcome: 'rejected',
        status: 422,
        message: 'INSUFFICIENT_FUNDS',
      }),
    ).toEqual({ kind: 'unknown' });
  });
  it('treats only a completed operation as success', () => {
    expect(
      interpretWalletResult({
        outcome: 'ok',
        status: 200,
        data: { status: 'completed' },
      }),
    ).toEqual({ kind: 'success' });
    expect(
      interpretWalletResult({
        outcome: 'ok',
        status: 200,
        data: { status: 'pending' },
      }),
    ).toEqual({ kind: 'unknown' });
    expect(
      interpretWalletResult({
        outcome: 'ok',
        status: 200,
        data: { status: 'reversed' },
      }),
    ).toEqual({ kind: 'unknown' });
    expect(
      interpretWalletResult({
        outcome: 'ok',
        status: 200,
        data: { status: 'failed' },
      }),
    ).toMatchObject({ kind: 'failed' });
  });

  it('keeps every unproven HTTP refusal unresolved, including conflict and lookup 404', () => {
    for (const status of [400, 401, 403, 404, 408, 409, 422, 429]) {
      expect(
        interpretWalletResult({ outcome: 'rejected', status, message: 'x' }),
      ).toEqual({ kind: 'unknown' });
    }
  });

  it('keeps timeouts and missing operations unresolved', () => {
    expect(
      interpretWalletResult({ outcome: 'unknown', message: 'timeout' }),
    ).toEqual({ kind: 'unknown' });
    expect(interpretWalletResult({ outcome: 'missing' })).toEqual({
      kind: 'unknown',
    });
  });
});

describe('WalletClient & HG-99 event/hold helpers', () => {
  const config = {
    getUrl: () => 'http://wallet-service:3011',
    apiPrefix: 'api/v1',
    internalServiceSecret: 'wallet-secret',
    upstreamTimeoutMs: 1000,
  } as unknown as ConfigService;

  it('posts extra-cost debit metadata and settlement disbursement to internal wallet endpoints', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ data: { status: 'completed', transferId: 'tx-1' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const wallet = new WalletClient(config);

    await wallet.debitPayment('cust-1', {
      paymentId: 'pay-1',
      attemptId: 'att-1',
      workerUserId: 'work-1',
      grossAmount: '50000',
      isExtraCost: true,
      extraCostId: 'extra-1',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://wallet-service:3011/api/v1/internal/wallets/cust-1/debit-payment'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          paymentId: 'pay-1',
          attemptId: 'att-1',
          workerUserId: 'work-1',
          grossAmount: '50000',
          isExtraCost: true,
          extraCostId: 'extra-1',
        }),
      }),
    );

    await wallet.disburseSettlement({
      paymentId: 'pay-1',
      attemptNo: 1,
      workerUserId: 'work-1',
      grossAmount: '350000',
      workerEarning: '315000',
      platformFee: '35000',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      new URL('http://wallet-service:3011/api/v1/internal/wallets/settlements/disburse'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          paymentId: 'pay-1',
          attemptNo: 1,
          workerUserId: 'work-1',
          grossAmount: '350000',
          workerEarning: '315000',
          platformFee: '35000',
        }),
      }),
    );

    await wallet.cancelSettlementOperation({
      paymentId: 'pay-1',
      operationId: 'settlement:pay-1:1',
      grossAmount: '350000',
      reason: 'Fence missing settlement lookup',
      failureCode: 'CANCELLED_FOR_RECOVERY',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      new URL('http://wallet-service:3011/api/v1/internal/wallets/settlements/cancel'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          paymentId: 'pay-1',
          operationId: 'settlement:pay-1:1',
          grossAmount: '350000',
          reason: 'Fence missing settlement lookup',
          failureCode: 'CANCELLED_FOR_RECOVERY',
        }),
      }),
    );
  });

  it('builds paymentStatus on payment.refunded plus settled and extra-cost outbox events', () => {
    const subject = {
      id: 'pay-1',
      orderId: 'ord-1',
      customerUserId: 'cust-1',
      workerUserId: 'work-1',
      amount: 400000n,
      platformFee: 40000n,
      workerEarning: 360000n,
      method: 'point',
      paidAt: new Date('2026-11-29T00:00:00.000Z'),
      status: 'refunded',
    };

    expect(
      paymentRefundedEvent(subject, { id: 'ref-1', amountVnd: 400000n }),
    ).toMatchObject({
      eventType: 'payment.refunded',
      payload: {
        paymentId: 'pay-1',
        orderId: 'ord-1',
        refundId: 'ref-1',
        refundAmount: '400000',
        paymentStatus: 'refunded',
      },
    });

    expect(paymentRefundedEvent(subject, { id: 'ref-1', amountVnd: 400000n }).payload).not.toHaveProperty('purpose');
    expect(paymentRefundedEvent(subject, { id: 'ref-1', amountVnd: 400000n }, 'inspection-decision').payload)
      .toMatchObject({ purpose: 'inspection', decisionId: 'inspection-decision' });

    expect(
      paymentSettledEvent(subject, {
        id: 'set-1',
        grossAmount: 400000n,
        platformFee: 40000n,
        workerEarning: 360000n,
        walletTransferId: 'wtx-1',
        settledAt: new Date('2026-11-30T12:00:00.000Z'),
      }),
    ).toMatchObject({
      eventType: 'payment.settled',
      payload: {
        settlementId: 'set-1',
        grossAmount: '400000',
        platformFee: '40000',
        workerEarning: '360000',
        walletTransferId: 'wtx-1',
      },
    });

    expect(
      paymentExtraCostSucceededEvent(subject, {
        id: 'ec-charge-1',
        extraCostId: 'ec-1',
        amount: 50000n,
        paidAt: new Date('2026-11-29T01:00:00.000Z'),
      }),
    ).toMatchObject({
      eventType: 'payment.extra_cost.succeeded',
      payload: {
        extraChargeId: 'ec-charge-1',
        extraCostId: 'ec-1',
        extraAmount: '50000',
        totalAmount: '400000',
      },
    });

    expect(
      paymentExtraCostFailedEvent(
        subject,
        { id: 'ec-charge-1', extraCostId: 'ec-1', amount: 50000n },
        'INSUFFICIENT_FUNDS',
      ),
    ).toMatchObject({
      eventType: 'payment.extra_cost.failed',
      payload: {
        extraChargeId: 'ec-charge-1',
        extraCostId: 'ec-1',
        extraAmount: '50000',
        failureReason: 'INSUFFICIENT_FUNDS',
      },
    });

    expect(resolveSettlementHoldMs({})).toBe(DEFAULT_SETTLEMENT_HOLD_MS);
    expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: '10000' })).toBe(10000);
    expect(resolveSettlementHoldMs({ SETTLEMENT_HOLD_MS: '-5' })).toBe(DEFAULT_SETTLEMENT_HOLD_MS);
  });
});
