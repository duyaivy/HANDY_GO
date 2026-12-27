import type { OrderReadRole, OrderReadRow, OrderReadSnapshot } from '../stores/order-read-store';
import { useRouter } from 'expo-router';
import * as React from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { RouteNames } from '@/constants/route-names';
import { isClosedOrder, isCurrentOrderReadPage, isCurrentOrderReadRow } from '../stores/order-read-store';

const statusLabels: Record<OrderReadRow['status'], string> = {
  created: 'Đã tạo',
  confirmed: 'Thợ đã sẵn sàng',
  in_progress: 'Đang thi công',
  awaiting_customer_confirmation: 'Chờ nghiệm thu',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
  disputed: 'Đang khiếu nại',
  open_for_bidding: 'Đang tìm thợ',
  bidding_closed: 'Đã đóng tìm thợ',
  converted_to_order: 'Đã tạo đơn hàng',
  expired: 'Hết hạn',
};
const date = (value: string | number) => new Date(value).toLocaleString('vi-VN');
const searchText = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();
const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const historyTabs = [
  { id: 'all', label: 'Tất cả' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'cancelled', label: 'Đã hủy / hết hạn' },
] as const;

type RefreshProps = { opening: boolean; canRefresh: boolean; reconnect: () => Promise<void>; refetch: () => Promise<unknown> };

function RefreshSavedOrders({ opening, canRefresh, reconnect, refetch }: RefreshProps) {
  const [refreshing, setRefreshing] = React.useState(false);
  if (opening || refreshing) {
    return <ActivityIndicator accessibilityLabel="Đang tải dữ liệu" />;
  }
  if (!canRefresh) {
    return null;
  }
  return (
    <Button
      label="Tải lại từ máy chủ"
      variant="outline"
      onPress={() => {
        setRefreshing(true);
        void reconnect().then(refetch).catch(() => {}).finally(() => setRefreshing(false));
      }}
    />
  );
}

type ListProps = RefreshProps & {
  role: OrderReadRole;
  snapshot?: OrderReadSnapshot;
  history?: boolean;
  embedded?: boolean;
  activeTab?: typeof historyTabs[number]['id'];
  onTabChange?: (tab: typeof historyTabs[number]['id']) => void;
  search?: string;
  onSearchChange?: (value: string) => void;
};

export function SavedOrderList({
  role,
  snapshot,
  history,
  embedded = false,
  activeTab = 'all',
  onTabChange,
  search,
  onSearchChange,
  ...refresh
}: ListProps) {
  const router = useRouter();
  const [localSearch, setLocalSearch] = React.useState('');
  const [localTab, setLocalTab] = React.useState<typeof historyTabs[number]['id']>('all');
  const tab = onTabChange ? activeTab : localTab;
  const query = searchText(search ?? localSearch);
  const pages = Object.entries(snapshot?.pages ?? {}).filter(([, page]) => isCurrentOrderReadPage(page));
  const listed = new Set(pages.flatMap(([, page]) => page.keys));
  const hasCoverage = pages.some(([key]) => {
    const filter = key.split(':')[1];
    const closed = filter.split(',').every(status => ['completed', 'cancelled', 'expired'].includes(status));
    return filter !== 'search' && (filter === '' || closed === Boolean(history));
  });
  const saved = snapshot?.rows.filter(row =>
    listed.has(`${row.kind}:${row.id}`)
    && isCurrentOrderReadRow(row)
    && isClosedOrder(row) === Boolean(history),
  ) ?? [];
  const matched = saved.filter(row => (tab === 'all' || row.status === tab || (tab === 'cancelled' && row.status === 'expired'))
    && searchText(`${row.code} ${row.title}`).includes(query));
  const lastUpdated = saved.length ? Math.max(...saved.map(row => row.fetchedAt)) : undefined;
  const listRoute = role === 'customer' ? RouteNames.CUSTOMER_ORDERS : RouteNames.WORKER_JOBS;
  const historyRoute = role === 'customer' ? RouteNames.CUSTOMER_HISTORY : RouteNames.WORKER_HISTORY;
  const title = role === 'customer'
    ? history ? 'Lịch sử đơn hàng' : 'Hoạt động'
    : history ? 'Lịch sử công việc' : 'Công việc';

  const content = (
    <View className="gap-4 p-4">
      <View accessibilityLiveRegion="polite" className="gap-1 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
        <Text className="font-semibold">Chỉ hiển thị đơn và yêu cầu đã tải</Text>
        {lastUpdated && <Text className="text-sm text-neutral-500">{`Bản lưu cập nhật lúc ${date(lastUpdated)}`}</Text>}
      </View>
      <Button
        label={history ? 'Xem đơn đang thực hiện' : 'Xem lịch sử'}
        variant="outline"
        onPress={() => history ? router.replace(listRoute) : router.push(historyRoute)}
      />
      {role === 'worker' && (
        <Button label="Xem trò chuyện đã lưu" variant="outline" onPress={() => router.push(RouteNames.WORKER_CHAT)} />
      )}
      <TextInput
        accessibilityLabel="Tìm trong dữ liệu đã lưu"
        placeholder="Tìm theo mã hoặc tên dịch vụ"
        value={search ?? localSearch}
        onChangeText={onSearchChange ?? setLocalSearch}
        className="rounded-xl border border-neutral-200 p-3 text-neutral-900 dark:border-neutral-800 dark:text-white"
      />
      {history && (
        <View className="flex-row flex-wrap gap-2">
          {historyTabs.map(filter => (
            <Button
              key={filter.id}
              label={filter.label}
              variant={tab === filter.id ? 'default' : 'outline'}
              accessibilityState={{ selected: tab === filter.id }}
              onPress={() => (onTabChange ?? setLocalTab)(filter.id)}
            />
          ))}
        </View>
      )}
      <RefreshSavedOrders {...refresh} />
      {!refresh.opening && matched.length === 0 && (
        <Text className="text-sm text-neutral-500">
          {saved.length || hasCoverage
            ? 'Không có kết quả phù hợp trong dữ liệu đã lưu.'
            : 'Chưa có đơn đã tải cho mục này.'}
        </Text>
      )}
      {matched.map(row => (
        <View key={`${row.kind}:${row.id}`} className="gap-1 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <Text className="font-semibold">{row.title}</Text>
          <Text className="text-sm">{`#${row.code} · ${statusLabels[row.status]}`}</Text>
          <Text className="text-xs text-neutral-500">{`Cập nhật ${date(row.fetchedAt)}`}</Text>
          {row.scheduledAt && <Text className="text-sm">{`Lịch hẹn ${date(row.scheduledAt)}`}</Text>}
          {row.kind === 'order' && (
            <Button
              label="Xem chi tiết"
              variant="outline"
              onPress={() => router.push(
                role === 'customer' ? RouteNames.CUSTOMER_ORDER_DETAIL(row.id) : RouteNames.WORKER_JOB_DETAIL(row.id),
              )}
            />
          )}
        </View>
      ))}
    </View>
  );

  if (embedded) {
    return content;
  }

  return (
    <Screen scrollable className="bg-neutral-50 dark:bg-neutral-950">
      <AppBar mode="stack" title={title} />
      {content}
    </Screen>
  );
}

export function SavedOrderTimeline({ timeline }: { timeline: NonNullable<OrderReadRow['timeline']> }) {
  return (
    <View className="gap-2">
      <Text className="font-semibold">Tiến trình đã lưu</Text>
      <Text className="text-xs text-neutral-500">{`Cập nhật ${date(timeline.fetchedAt)}`}</Text>
      {timeline.events.length === 0 && <Text>Chưa có mốc trạng thái.</Text>}
      {timeline.events.map(event => (
        <Text key={event.id} className="text-sm">
          {`${statusLabels[event.toStatus]} · ${date(event.createdAt)}`}
        </Text>
      ))}
    </View>
  );
}

export function SavedOrderDetail({
  row,
  denied,
  onBack,
  ...refresh
}: RefreshProps & { row?: OrderReadRow; denied: boolean; onBack?: () => void }) {
  return (
    <Screen scrollable className="bg-neutral-50 dark:bg-neutral-950">
      <AppBar mode="stack" title="Chi tiết đơn hàng" onBack={onBack} />
      <View className="gap-4 p-4">
        {row && (
          <>
            <View className="gap-2 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
              <Text className="text-xs font-semibold text-neutral-500">{`Bản lưu cập nhật lúc ${date(row.fetchedAt)}`}</Text>
              <Text className="text-lg font-bold">{row.title}</Text>
              <Text>{`#${row.code} · ${statusLabels[row.status]}`}</Text>
              <Text className="text-sm">{`Ngày tạo ${date(row.createdAt)}`}</Text>
              {row.scheduledAt && <Text className="text-sm">{`Lịch hẹn ${date(row.scheduledAt)}`}</Text>}
              {row.price !== undefined && <Text className="text-sm">{`Giá đã lưu ${currency.format(row.price)}`}</Text>}
            </View>
            {!row.detailAt && <Text className="text-sm">Chưa tải chi tiết của đơn này.</Text>}
            {row.timeline
              ? <SavedOrderTimeline timeline={row.timeline} />
              : <Text className="text-sm">Chưa tải tiến trình của đơn này.</Text>}
            <Text className="text-sm text-neutral-500">Ảnh, chứng cứ và theo dõi trực tiếp cần kết nối mạng.</Text>
          </>
        )}
        {!row && !refresh.opening && (
          <Text className="text-sm">
            {denied ? 'Đơn này không còn khả dụng trong vai trò hiện tại.' : 'Chưa có dữ liệu đã tải cho đơn này.'}
          </Text>
        )}
        <RefreshSavedOrders {...refresh} />
      </View>
    </Screen>
  );
}
