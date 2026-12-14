import type { NetworkState } from 'expo-network';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import * as React from 'react';
import { AppState } from 'react-native';
import { useConnectivity } from '@/lib/network/connectivity';
import { expireOfflineBookingAccess, useAuthStore } from '@/stores/use-auth-store';
import { catalogSnapshotKey, catalogSnapshotOptions, refreshCatalog } from './catalog-repository';

export function CatalogLifecycle() {
  const client = useQueryClient();
  // Keep the shared request alive between screen transitions.
  useQuery({ ...catalogSnapshotOptions, enabled: false, notifyOnChangeProps: [] });

  React.useEffect(() => {
    let disposed = false;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    let networkEvents = 0;
    let reconnectPending = false;

    const sync = () => {
      if (disposed) {
        return;
      }
      expireOfflineBookingAccess();
      const offline = useConnectivity.getState().connected === false;
      const auth = useAuthStore.getState();
      const customerLostConnection = offline && auth.isAuthenticated && auth.activeMode === 'Customer' && !auth.isLoading;
      if (!auth.isHydrated || customerLostConnection || (foreground && !offline && auth.hydrationError)) {
        void auth.hydrate(offline).then(() => {
          // The connection may return while the initial SecureStore read is in progress.
          const current = useAuthStore.getState();
          if (!disposed && offline && foreground && useConnectivity.getState().connected === true && current.hydrationError) {
            void current.hydrate();
          }
          if (!disposed && !offline && useConnectivity.getState().connected === false
            && current.isAuthenticated && current.activeMode === 'Customer') {
            void current.hydrate(true);
          }
        });
      }
      if (foreground && !offline) {
        const force = reconnectPending;
        reconnectPending = false;
        void refreshCatalog(client, force).catch(() => {});
      }
    };

    const updateNetwork = ({ isConnected }: NetworkState) => {
      const previous = useConnectivity.getState().connected;
      useConnectivity.setState({ connected: isConnected });
      if (isConnected === false) {
        void client.cancelQueries({ queryKey: catalogSnapshotKey });
        if (previous === true) {
          sync();
        }
      }
      if (previous === false && isConnected === true) {
        reconnectPending = true;
        sync();
      }
    };

    const network = addNetworkStateListener((state) => {
      const firstEvent = networkEvents++ === 0;
      updateNetwork(state);
      if (firstEvent) {
        sync();
      }
    });

    const checkNetwork = () => {
      const eventsBeforeCheck = networkEvents;
      void getNetworkStateAsync().then((state) => {
        if (!disposed && eventsBeforeCheck === networkEvents) {
          updateNetwork(state);
        }
        sync();
      }, sync);
    };
    checkNetwork();

    const appState = AppState.addEventListener('change', (state) => {
      const wasForeground = foreground;
      foreground = state === 'active';
      if (foreground && !wasForeground) {
        checkNetwork();
      }
    });
    const unsubscribeAuth = useAuthStore.subscribe((state, previous) => {
      if (state.activeMode !== previous.activeMode && state.activeMode === 'Customer'
        && useConnectivity.getState().connected === false) {
        sync();
      }
    });

    return () => {
      disposed = true;
      network.remove();
      appState.remove();
      unsubscribeAuth();
    };
  }, [client]);

  return null;
}
