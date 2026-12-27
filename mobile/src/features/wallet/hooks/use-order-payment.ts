import type { OrderPaymentRecord, PaymentMethod } from '../types/payment.types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { ordersQueryKeys } from '@/features/orders/hooks/orders-query-keys';
import { ApiError } from '@/services/api/api-error';
import { PaymentApi } from '../api/payment.api';
import { WalletApi } from '../api/wallet.api';
import { walletQueryKeys } from './wallet-query-keys';

export class InsufficientWalletBalanceError extends Error {
  constructor(readonly shortfall: string) {
    super('Insufficient wallet balance');
    this.name = 'InsufficientWalletBalanceError';
  }
}

export function useOrderPayment(orderId: string, assertOnline?: () => void) {
  const queryClient = useQueryClient();
  const inFlightRef = useRef<Promise<OrderPaymentRecord> | null>(null);
  const payMutation = useMutation({
    networkMode: 'always',
    mutationFn: async ({ method, expectedAmount, isUpfront = false }: { method: PaymentMethod; expectedAmount?: string; isUpfront?: boolean }) => {
      assertOnline?.();
      const payment = (await PaymentApi.openPayment({ orderId, method, ...(expectedAmount == null ? {} : { expectedAmount }) }).catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.statusCode === 409 && cause.message === 'Payment is not ready for this order yet') {
          throw new Error(
            isUpfront
              ? 'Hệ thống chưa sẵn sàng thanh toán cho đơn hàng này. Lần thử này chưa trừ tiền ví. Vui lòng thử lại sau.'
              : 'Đơn đã được nghiệm thu nhưng hệ thống chưa sẵn sàng thanh toán. Lần thử này chưa trừ tiền ví. Vui lòng thử lại sau.',
          );
        }
        if (cause instanceof ApiError && cause.statusCode === 409 && cause.message === 'Payment amount changed') {
          void queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all });
          throw new Error('Chi phí đơn hàng đã thay đổi. Vui lòng kiểm tra lại số tiền trước khi thanh toán.');
        }
        throw cause;
      })).data;
      assertOnline?.();
      if (expectedAmount != null && BigInt(payment.amount) !== BigInt(expectedAmount)) {
        void queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all });
        throw new Error('Chi phí đơn hàng đã thay đổi. Vui lòng tải lại đơn trước khi thanh toán.');
      }
      if (['succeeded', 'processing', 'refunded', 'partially_refunded'].includes(payment.status))
        return payment;
      if (method === 'cash')
        return payment;

      assertOnline?.();
      const wallet = (await WalletApi.getMyWallet()).data;
      if (wallet.status !== 'active')
        throw new Error('Ví hiện không hoạt động. Vui lòng chọn phương thức khác.');
      const shortfall = BigInt(payment.amount) - BigInt(wallet.availableBalance);
      if (shortfall > 0n)
        throw new InsufficientWalletBalanceError(shortfall.toString());

      assertOnline?.();
      const result = (await PaymentApi.payWithPoints(payment.id)).data;
      assertOnline?.();
      return result;
    },
    onSuccess: async (payment) => {
      assertOnline?.();
      queryClient.setQueryData(walletQueryKeys.paymentByOrder(orderId), payment);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: walletQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all }),
      ]);
    },
  });

  const processPayment = async (
    method: PaymentMethod,
    expectedAmount?: string,
    options?: { isUpfront?: boolean },
  ): Promise<OrderPaymentRecord> => {
    if (inFlightRef.current)
      return inFlightRef.current;
    const promise = payMutation.mutateAsync({ method, expectedAmount, isUpfront: options?.isUpfront });
    inFlightRef.current = promise;
    try {
      return await promise;
    }
    finally {
      inFlightRef.current = null;
    }
  };

  return {
    processPayment,
    isPaying: payMutation.isPending,
    paymentError: payMutation.error,
  };
}
