import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { formatPointsToVND, parseOrderVnd } from '@/features/wallet/utils/formatters';
import { ApiError } from '@/services/api/api-error';

export const MAX_VND_AMOUNT = 9_999_999_999;
const LEGACY_MINIMUM_BID = 1_000;

function parsePrice(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? parseOrderVnd(value) : null;
}

function readMinimumPrice(value: unknown) {
  const amount = parsePrice(value);
  return amount !== null && amount > 0n && amount <= BigInt(MAX_VND_AMOUNT) ? Number(amount) : null;
}

function minimumPriceError(error: unknown) {
  if (!(error instanceof ApiError) || (error.code !== 'BID_PRICE_BELOW_MINIMUM' && error.code !== 'PROPOSAL_PRICE_BELOW_MINIMUM')) {
    return null;
  }
  return readMinimumPrice(error.details?.minimumAllowedPrice);
}

export function belowMinimumMessage(minimum: number) {
  return `Mức báo giá không được thấp hơn giá tối thiểu của dịch vụ (${formatPointsToVND(minimum)}).`;
}

export function priceValidationError(value: unknown, minimum: number | null) {
  const amount = parsePrice(value);
  if (amount === null || amount <= 0n)
    return 'Mức giá phải là số nguyên VNĐ lớn hơn 0.';
  if (amount > BigInt(MAX_VND_AMOUNT))
    return `Số tiền tối đa là ${formatPointsToVND(MAX_VND_AMOUNT)}`;
  return minimum !== null && amount < BigInt(minimum) ? belowMinimumMessage(minimum) : null;
}

export function useRequestPricing(requestId: string, enabled = true) {
  const query = useQuery({
    queryKey: ['orders', 'request-pricing', requestId],
    queryFn: async ({ signal }) => (await OrdersApi.getRequestDetail(requestId, signal)).data ?? null,
    enabled: enabled && Boolean(requestId),
    retry: false,
  });
  const [confirmed, setConfirmed] = useState<{ requestId: string; minimum: number } | null>(null);
  const inspectionEnabled = query.data?.inspectionPolicyVersion != null;
  const snapshot = inspectionEnabled ? query.data?.minimumAllowedPrice : query.data?.minimumBidPriceSnapshot;
  const snapshotMinimum = snapshot === null && !inspectionEnabled ? LEGACY_MINIMUM_BID : readMinimumPrice(snapshot);
  const status = query.isError
    ? 'error'
    : query.isPending || (query.isFetching && snapshotMinimum === null)
      ? 'loading'
      : snapshot === undefined
        ? 'missing'
        : snapshot === null && !inspectionEnabled
          ? 'legacy'
          : snapshotMinimum === null ? 'malformed' : 'ready';

  return {
    request: query.data,
    inspectionFee: inspectionEnabled ? query.data?.inspectionFee : null,
    minimum: confirmed?.requestId === requestId ? Math.max(confirmed.minimum, snapshotMinimum ?? 0) : snapshotMinimum,
    canSubmit: enabled && (status === 'ready' || status === 'legacy'),
    status,
    aiMin: readMinimumPrice(query.data?.aiRefPriceMin),
    aiMax: readMinimumPrice(query.data?.aiRefPriceMax),
    refetch: query.refetch,
    applyMinimumError(error: unknown) {
      const minimum = minimumPriceError(error);
      if (minimum !== null) {
        setConfirmed({ requestId, minimum });
        void query.refetch();
      }
      return minimum;
    },
  };
}
