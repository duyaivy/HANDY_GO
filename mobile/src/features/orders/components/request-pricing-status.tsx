import type { useRequestPricing } from '@/features/orders/hooks/use-request-pricing';
import { View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { formatPointsToVND } from '@/features/wallet/utils/formatters';

export function RequestPricingStatus({ pricing }: { pricing: ReturnType<typeof useRequestPricing> }) {
  return (
    <View>
      {pricing.minimum !== null && <Text>{`Giá báo tối thiểu ${formatPointsToVND(pricing.minimum)}`}</Text>}
      {pricing.inspectionFee != null ? <Text>{`Phí khảo sát đã gồm trong giá báo: ${formatPointsToVND(pricing.inspectionFee)}`}</Text> : null}
      {!pricing.canSubmit && (
        pricing.status === 'loading'
          ? <Text>Đang kiểm tra giá của yêu cầu…</Text>
          : (
              <>
                <Text>Không thể xác minh giá tối thiểu của yêu cầu.</Text>
                <Button accessibilityRole="button" label="Tải lại giá" size="sm" variant="outline" onPress={() => void pricing.refetch()} />
              </>
            )
      )}
    </View>
  );
}
