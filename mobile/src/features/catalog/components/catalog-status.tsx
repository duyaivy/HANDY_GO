import { View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

type Props = {
  isRefreshing: boolean;
  isUsingSavedData: boolean;
  onRetry: () => void;
};

export function CatalogStatus({ isRefreshing, isUsingSavedData, onRetry }: Props) {
  if (!isRefreshing && !isUsingSavedData) {
    return null;
  }

  return (
    <View className="flex-row items-center justify-between gap-2 px-4 py-2">
      <Text accessibilityLiveRegion="polite" className="flex-1 text-sm text-neutral-600 dark:text-neutral-300">
        {isRefreshing ? 'Đang làm mới danh mục…' : 'Đang xem danh mục đã lưu'}
      </Text>
      {isUsingSavedData && !isRefreshing && <Button label="Thử lại" size="sm" variant="outline" onPress={onRetry} />}
    </View>
  );
}
