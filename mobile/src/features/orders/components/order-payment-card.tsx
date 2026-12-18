import type { PaymentState } from '../types/order.types';
import * as React from 'react';
import { View } from 'react-native';
import { WalletIcon } from '@/components/ui/icons/handy-icons';
import { Text } from '@/components/ui/text';
import { formatPointsToVND, parseOrderVnd } from '@/features/wallet/utils/formatters';

export type OrderPaymentCardProps = {
  agreedPrice: number | string | undefined | null;
  paymentState?: PaymentState | string | null;
  paymentMethod?: string | null;
  refundedAmount?: number | string | null;
  helperText?: string | null;
};

function formatVND(amount: number | string | undefined | null): string {
  const parsed = parseOrderVnd(amount);
  return parsed == null ? 'Chưa xác định' : formatPointsToVND(parsed.toString());
}

function getPaymentStateBadge(state?: string | null) {
  switch (state) {
    case 'paid':
      return {
        label: 'Đã thanh toán',
        bg: 'bg-emerald-100 dark:bg-emerald-950/40',
        text: 'text-emerald-800 dark:text-emerald-300',
      };
    case 'pending':
      return {
        label: 'Chờ xác nhận',
        bg: 'bg-blue-100 dark:bg-blue-950/40',
        text: 'text-blue-800 dark:text-blue-300',
      };
    case 'partially_refunded':
      return {
        label: 'Hoàn tiền một phần',
        bg: 'bg-purple-100 dark:bg-purple-950/40',
        text: 'text-purple-800 dark:text-purple-300',
      };
    case 'refunded':
      return {
        label: 'Đã hoàn tiền',
        bg: 'bg-purple-100 dark:bg-purple-950/40',
        text: 'text-purple-800 dark:text-purple-300',
      };
    case 'failed':
      return {
        label: 'Thất bại',
        bg: 'bg-rose-100 dark:bg-rose-950/40',
        text: 'text-rose-800 dark:text-rose-300',
      };
    case 'unpaid':
    default:
      return {
        label: 'Chờ thanh toán',
        bg: 'bg-amber-100 dark:bg-amber-950/40',
        text: 'text-amber-800 dark:text-amber-300',
      };
  }
}

export function OrderPaymentCard({
  agreedPrice,
  paymentState,
  paymentMethod,
  refundedAmount,
  helperText,
}: OrderPaymentCardProps) {
  const badge = getPaymentStateBadge(paymentState);
  const formattedTotal = formatVND(agreedPrice);
  const parsedRefunded = parseOrderVnd(refundedAmount);
  const hasRefundedAmount = parsedRefunded != null && parsedRefunded > 0;

  return (
    <View className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
      <View className="flex-row items-center justify-between border-b border-neutral-100 pb-3 dark:border-neutral-800">
        <View className="flex-row items-center gap-2">
          <View className="size-8 items-center justify-center rounded-xl bg-primary/10">
            <WalletIcon size={18} color="#F5A524" />
          </View>
          <Text className="text-sm font-bold text-neutral-900 dark:text-white">
            Chi phí & Thanh toán
          </Text>
        </View>

        <View className={`rounded-full px-2.5 py-0.5 ${badge.bg}`}>
          <Text className={`text-[11px] font-bold ${badge.text}`}>
            {badge.label}
          </Text>
        </View>
      </View>

      <View className="mt-3 gap-2">
        <View className="flex-row items-center justify-between">
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Giá dịch vụ thỏa thuận
          </Text>
          <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            {formattedTotal}
          </Text>
        </View>

        <View className="flex-row items-center justify-between">
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Phương thức thanh toán
          </Text>
          <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            {paymentMethod === 'point' ? 'Điểm ví HandyGo' : paymentMethod === 'cash' ? 'Tiền mặt' : paymentMethod ?? 'Chưa chọn phương thức'}
          </Text>
        </View>

        {hasRefundedAmount && (
          <View
            testID="payment-card-refunded-row"
            className="flex-row items-center justify-between"
          >
            <Text className="text-xs text-purple-700 dark:text-purple-300">
              Số tiền đã hoàn
            </Text>
            <Text className="text-xs font-bold text-purple-800 dark:text-purple-200">
              {formatPointsToVND(parsedRefunded.toString())}
            </Text>
          </View>
        )}

        {/* Total summary */}
        <View className="mt-2 flex-row items-center justify-between border-t border-dashed border-neutral-200 pt-3 dark:border-neutral-700">
          <View>
            <Text className="text-xs font-bold text-neutral-900 dark:text-white">
              TỔNG THANH TOÁN
            </Text>
            <Text className="text-[10px] text-neutral-400">
              (Đã bao gồm VAT & vật tư thỏa thuận)
            </Text>
          </View>
          <Text className="text-base font-extrabold text-primary">
            {formattedTotal}
          </Text>
        </View>

        {helperText
          ? (
              <Text
                testID="payment-card-helper-text"
                className="mt-1 text-xs/4 text-amber-700 dark:text-amber-300"
              >
                {helperText}
              </Text>
            )
          : null}
      </View>
    </View>
  );
}
