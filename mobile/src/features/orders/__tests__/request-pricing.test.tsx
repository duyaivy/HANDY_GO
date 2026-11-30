import type { PropsWithChildren } from 'react';
import type { ServiceRequest } from '@/features/orders/types/order.types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { priceValidationError, useRequestPricing } from '@/features/orders/hooks/use-request-pricing';
import { ApiError } from '@/services/api/api-error';

const request: ServiceRequest = {
  id: 'request-a',
  requestCode: 'REQ',
  customerUserId: 'customer',
  status: 'open_for_bidding',
  createdAt: '2026-11-16T10:00:00Z',
};

function response(data: ServiceRequest) {
  return { statusCode: 200, message: 'OK', data };
}

let client: QueryClient;
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient();
  jest.spyOn(OrdersApi, 'getRequestDetail').mockResolvedValue(response(request));
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

it.each([
  [undefined, 'missing', null],
  [null, 'legacy', 1000],
  ['150000.00', 'ready', 150000],
  ['150000.50', 'malformed', null],
  ['', 'malformed', null],
  [10_000_000_000, 'malformed', null],
] as const)('resolves snapshot %p as %s', async (snapshot, status, minimum) => {
  jest.mocked(OrdersApi.getRequestDetail).mockResolvedValue(response({ ...request, minimumBidPriceSnapshot: snapshot }));
  const { result } = renderHook(() => useRequestPricing(request.id), { wrapper });
  expect(result.current.status).toBe('loading');
  expect(result.current.canSubmit).toBe(false);
  await waitFor(() => expect(result.current.status).toBe(status));
  expect(result.current.minimum).toBe(minimum);
  expect(result.current.canSubmit).toBe(minimum !== null);
});

it('keeps a server-confirmed floor request-specific and fails closed when refreshing fails', async () => {
  jest.mocked(OrdersApi.getRequestDetail).mockImplementation(async id =>
    response({ ...request, id, minimumBidPriceSnapshot: id === 'request-a' ? null : '2000' }));
  const { result, rerender } = renderHook((id: string) => useRequestPricing(id), { wrapper, initialProps: 'request-a' });
  await waitFor(() => expect(result.current.minimum).toBe(1000));

  jest.mocked(OrdersApi.getRequestDetail).mockRejectedValueOnce(new Error('Network unavailable'));
  act(() => {
    result.current.applyMinimumError(new ApiError('VALIDATION_ERROR', 'Below minimum', {
      code: 'PROPOSAL_PRICE_BELOW_MINIMUM',
      details: { minimumAllowedPrice: 3000 },
    }));
  });
  await waitFor(() => expect(result.current.status).toBe('error'));
  expect(result.current.minimum).toBe(3000);
  expect(result.current.canSubmit).toBe(false);

  rerender('request-b');
  expect(result.current.minimum).toBeNull();
  expect(result.current.canSubmit).toBe(false);
  await waitFor(() => expect(result.current.minimum).toBe(2000));
  expect(result.current.canSubmit).toBe(true);
});

it.each([999, 1000.5, '1000,5', 10_000_000_000])('rejects unsupported amount %p', (amount) => {
  expect(priceValidationError(amount, 1000)).not.toBeNull();
});

it.each([1000, 1001, 9_999_999_999])('accepts whole-VND amount %p at or above the floor', (amount) => {
  expect(priceValidationError(amount, 1000)).toBeNull();
});
