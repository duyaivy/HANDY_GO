import { useCallback } from 'react';
import { getBookingSessionId } from '@/lib/auth/utils';
import { useConnectivity } from '@/lib/network/connectivity';
import { useAuthStore } from '@/stores/use-auth-store';
import { useChatReadStore } from './chat-read-store';

export function chatReader(state: ReturnType<typeof useAuthStore.getState>) {
  return (state.isAuthenticated ? state.user?.id : null) ?? state.offlineCustomerId ?? state.offlineWorkerId;
}

export function useChatReadAccess() {
  const userId = useAuthStore(chatReader);
  const authenticated = useAuthStore(state => state.isAuthenticated);
  const network = useConnectivity(state => state.connected !== false);
  const { scope, ready, denied } = useChatReadStore();
  const session = getBookingSessionId();
  const current = useCallback(() => session === getBookingSessionId()
    && (!scope || scope.userId === userId)
    && scope === useChatReadStore.getState().scope
    && userId === chatReader(useAuthStore.getState()), [session, scope, userId]);
  const canRequest = useCallback(() => current() && useAuthStore.getState().isAuthenticated
    && useConnectivity.getState().connected !== false, [current]);
  return {
    userId,
    online: Boolean(userId && authenticated && network),
    opening: Boolean(scope && scope.userId === userId && !ready),
    scope: scope?.userId === userId ? scope : null,
    denied,
    current,
    canRequest,
  };
}
