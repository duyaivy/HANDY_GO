import type { QueryKey } from '@tanstack/react-query';
import type { OrderPageScope, OrderReadRole } from '../stores/order-read-store';
import type { Order, ServiceRequest } from '../types/order.types';
import { NavigationContext } from '@react-navigation/native';
import * as React from 'react';
import { useConnectivity } from '@/lib/network/connectivity';
import { ApiError } from '@/services/api/api-error';
import { useAuthStore } from '@/stores/use-auth-store';
import { saveOrderPage, useOrderReadStore } from '../stores/order-read-store';
import { getNextPageFromResponse, orderPageItems } from './order-pages';

export function isOrderReadDenied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.statusCode ?? 0);
}

export function isOrderReadUnavailable(error: unknown) {
  return error instanceof ApiError && ['NETWORK_ERROR', 'TIMEOUT_ERROR', 'SERVER_ERROR'].includes(error.kind);
}

function useScreenFocused() {
  const navigation = React.use(NavigationContext);
  const subscribe = React.useCallback((notify: () => void) => {
    const focus = navigation?.addListener('focus', notify);
    const blur = navigation?.addListener('blur', notify);
    return () => {
      focus?.();
      blur?.();
    };
  }, [navigation]);
  return React.useSyncExternalStore(subscribe, () => navigation?.isFocused() ?? true);
}

export function useOrderReadAccess(role: OrderReadRole) {
  const { scope, snapshot, ready } = useOrderReadStore();
  const canRead = scope?.role === role;
  const authenticated = useAuthStore.use.isAuthenticated();
  const connected = useConnectivity(state => state.connected !== false);
  const focused = useScreenFocused();
  const online = canRead && authenticated && connected;
  const canRefresh = canRead && connected;

  function assertOnline() {
    if (!canRead || scope !== useOrderReadStore.getState().scope
      || !useAuthStore.getState().isAuthenticated || useConnectivity.getState().connected === false) {
      throw new ApiError('NETWORK_ERROR', 'Kết nối lại và xác thực để cập nhật đơn.');
    }
  }

  async function request<T>(load: () => Promise<{ data: T }>, signal?: AbortSignal): Promise<T> {
    assertOnline();
    const { data } = await load();
    if (signal?.aborted) {
      throw new ApiError('NETWORK_ERROR', 'Yêu cầu đã được hủy.');
    }
    assertOnline();
    return data;
  }

  async function readPage<T>(
    signal: AbortSignal,
    load: () => Promise<{ data: T }>,
    page: OrderPageScope,
  ) {
    const data = await request(load, signal);
    const items = orderPageItems<Order | ServiceRequest>(data);
    if (items) {
      saveOrderPage(scope, signal, { ...page, items, lastPage: !getNextPageFromResponse(data) });
    }
    return data;
  }

  async function reconnect() {
    if (canRefresh && !useAuthStore.getState().isAuthenticated) {
      await useAuthStore.getState().hydrate();
    }
  }

  return {
    canRefresh,
    reconnect,
    scope: canRead ? scope : null,
    online,
    focused,
    snapshot: canRead ? snapshot : undefined,
    opening: canRead && !ready,
    key: <T extends QueryKey>(key: T) => [...key, role, canRead ? scope.userId : null, canRead ? scope.version : null] as const,
    assertOnline,
    request,
    readPage,
  };
}

export function orderListFallback(
  access: ReturnType<typeof useOrderReadAccess>,
  queries: { error: unknown; data: unknown }[],
  pageKeys: string[],
) {
  if (queries.some(query => isOrderReadDenied(query.error))) {
    return;
  }
  const hasSavedPage = pageKeys.some(key => access.snapshot?.pages[key]?.keys.length);
  if (!access.online || queries.some(query => isOrderReadUnavailable(query.error))
    || (hasSavedPage && queries.some(query => !query.data))) {
    return { snapshot: access.snapshot, opening: access.opening, canRefresh: access.canRefresh, reconnect: access.reconnect };
  }
}
