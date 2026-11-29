import { useQuery } from '@tanstack/react-query';
import { WorkerBiddingApi } from '@/features/bidding/api/worker-bidding.api';
import { formatPointsToVND, parseOrderVnd } from '@/features/wallet/utils/formatters';
import { ApiError } from '@/services/api/api-error';

export const MAX_VND_AMOUNT = 9_999_999_999;
export const LEGACY_MINIMUM_BID = 1_000;

export function readMinimumPrice(value: string | number | null | undefined) {
  const amount = parseOrderVnd(value);
  return amount !== null && amount > 0n && amount <= BigInt(MAX_VND_AMOUNT) ? Number(amount) : null;
}

export function minimumPriceError(error: unknown) {
  if (!(error instanceof ApiError) || (error.code !== 'BID_PRICE_BELOW_MINIMUM' && error.code !== 'PROPOSAL_PRICE_BELOW_MINIMUM')) {
    return null;
  }
  const amount = error.details?.minimumAllowedPrice;
  return typeof amount === 'number' ? readMinimumPrice(amount) : null;
}

export function belowMinimumMessage(minimum: number) {
  return `Mức báo giá không được thấp hơn giá tối thiểu của dịch vụ (${formatPointsToVND(minimum)}).`;
}

export function useRequestPricing(requestId: string, enabled = true) {
  return useQuery({
    queryKey: ['orders', 'request-pricing', requestId],
    queryFn: async ({ signal }) => {
      const request = await WorkerBiddingApi.getServiceRequest(requestId, signal);
      return {
        minimum: readMinimumPrice(request.minimumBidPriceSnapshot),
        aiMin: readMinimumPrice(request.aiRefPriceMin),
        aiMax: readMinimumPrice(request.aiRefPriceMax),
      };
    },
    enabled: enabled && Boolean(requestId),
    retry: false,
  });
}
