import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { useConnectivity } from '@/lib/network/connectivity';
import { catalogSnapshotOptions, refreshCatalog } from '../catalog-repository';

export const CATALOG_FIRST_LOAD_MESSAGE = 'Cần kết nối mạng để tải danh mục lần đầu.';

export function useCatalog() {
  const client = useQueryClient();
  const isOffline = useConnectivity(state => state.connected === false);
  const { data, isError, isFetching } = useQuery({ ...catalogSnapshotOptions, enabled: false });
  const refresh = React.useCallback(() => {
    if (useConnectivity.getState().connected !== false) {
      void refreshCatalog(client, true).catch(() => {});
    }
  }, [client]);

  return {
    data,
    isLoading: !data && !isError && !isOffline,
    isUnavailable: !data && (isError || isOffline),
    isRefreshing: isFetching,
    isUsingSavedData: Boolean(data) && (isError || isOffline),
    refresh,
  };
}
