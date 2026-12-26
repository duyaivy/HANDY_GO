import { View } from 'react-native';
import { Text } from '@/components/ui/text';
import { formatPointsToVND } from '@/features/wallet/utils/formatters';

type Props = {
  fee: string;
  compact?: boolean;
};

export function InspectionPaymentNotice({ fee, compact = false }: Props) {
  const isFree = /^0+(?:\.0+)?$/.test(fee);

  return (
    <View testID="inspection-payment-notice" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
      <Text className="text-sm font-bold text-amber-950 dark:text-amber-100">
        {isFree ? 'Khảo sát miễn phí' : 'Lưu ý phí khảo sát trước khi thanh toán'}
      </Text>
      <Text className="mt-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
        {`Phí khảo sát: ${formatPointsToVND(fee)} — đã bao gồm trong tổng thanh toán.`}
      </Text>
      <Text className="mt-2 text-xs/5 text-amber-900 dark:text-amber-200">
        Sau khi bạn thanh toán, thợ đến nhà khảo sát và gửi đề xuất giữ giá hoặc tăng giá. Bạn quyết định có tiếp tục sửa chữa; chi phí tăng thêm chỉ được thanh toán khi bạn đồng ý.
      </Text>
      <Text className="mt-2 text-xs/5 text-amber-900 dark:text-amber-200">
        {isFree
          ? 'Thợ sẽ khảo sát trước khi sửa chữa. Bạn không phải trả phí khảo sát.'
          : 'Sau khi có báo cáo khảo sát hợp lệ, nếu bạn từ chối sửa chữa, phí khảo sát sẽ được giữ lại; phần tiền còn lại đủ điều kiện sẽ được hoàn. Phí này không thu thêm ngoài tổng thanh toán.'}
      </Text>
      {!compact && (
        <View className="mt-3 gap-2 border-t border-amber-200 pt-3 dark:border-amber-800">
          <Text className="text-xs/5 text-amber-900 dark:text-amber-200">Hủy trước khi có báo cáo khảo sát hợp lệ: hoàn lại tiền đã thanh toán theo chính sách.</Text>
          <Text className="text-xs/5 text-amber-900 dark:text-amber-200">
            Bạn có 30 phút kể từ khi báo cáo hợp lệ được gửi để phản hồi. Nếu không phản hồi, đơn có thể tự hủy
            {isFree ? '.' : ' và giữ lại phí khảo sát.'}
          </Text>
          <Text className="text-xs/5 text-amber-900 dark:text-amber-200">Nếu không đồng ý với báo cáo hoặc có vấn đề từ phía thợ, hãy mở tranh chấp để được xử lý. Bạn có thể khiếu nại trong 24 giờ sau khi đơn bị hủy có giữ phí.</Text>
        </View>
      )}
    </View>
  );
}
