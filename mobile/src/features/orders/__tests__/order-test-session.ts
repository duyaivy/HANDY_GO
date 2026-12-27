import type { AppMode } from '@/stores/use-auth-store';
import { useAuthStore } from '@/stores/use-auth-store';
import { setOrderReadAccount } from '../stores/order-read-store';

const initialAuthState = useAuthStore.getState();

export function setOrderTestSession(role: AppMode = 'Customer', id = role === 'Customer' ? 'cust-1' : 'worker-1') {
  useAuthStore.setState({
    user: { id, phone: null, email: null, roles: [role], permissions: [] },
    activeMode: role,
    isAuthenticated: true,
    isHydrated: true,
  });
}

export function resetOrderTestSession() {
  const id = useAuthStore.getState().user?.id;
  useAuthStore.setState(initialAuthState, true);
  return setOrderReadAccount(null, null, id);
}
