import type { AuthSessionData, AuthUser, LoginPayload, VerifyOtpPayload } from '@/services/auth/auth-api';
import { create } from 'zustand';
import { StorageKeys } from '@/constants/storage-keys';
import { chatSocket } from '@/features/chat/chat-socket';
import { queryClient } from '@/lib/api/query-client';
import { getToken, hydrateTokens, removeToken, setToken } from '@/lib/auth/utils';
import { storage } from '@/lib/storage';
import { createSelectors } from '@/lib/utils';
import { setOnUnauthorizedCallback } from '@/services/api/api-client';
import { ApiError } from '@/services/api/api-error';
import { AuthApi } from '@/services/auth/auth-api';
import { cleanupNotificationsBeforeLogout } from '@/services/notifications/logout-hook';

export type AppMode = 'Customer' | 'Worker';

export const getActiveModeKey = (userId: string) => `handy_go_active_mode_${userId}`;

export function getStoredActiveMode(userId: string): AppMode | null {
  try {
    const raw = storage.getString(getActiveModeKey(userId));
    if (raw === 'Customer' || raw === 'Worker') {
      return raw;
    }
    return null;
  }
  catch {
    return null;
  }
}

export function setStoredActiveMode(userId: string, mode: AppMode): void {
  try {
    storage.set(getActiveModeKey(userId), mode);
  }
  catch {
    // ignore
  }
}

export function getStoredGuestRole(): AppMode | null {
  try {
    const raw = storage.getString(StorageKeys.GUEST_SELECTED_ROLE);
    if (raw === 'Customer' || raw === 'Worker') {
      return raw;
    }
    return null;
  }
  catch {
    return null;
  }
}

export function setStoredGuestRole(role: AppMode | null): void {
  try {
    if (role) {
      storage.set(StorageKeys.GUEST_SELECTED_ROLE, role);
    }
    else {
      storage.remove(StorageKeys.GUEST_SELECTED_ROLE);
    }
  }

  catch {
    // ignore
  }
}

export function resolveActiveMode(
  user: AuthUser | null,
  preferredRole?: AppMode | null,
): AppMode | null {
  if (!user || !user.roles || user.roles.length === 0) {
    return null;
  }

  // 1. Explicit preferred role (e.g. from Welcome selection or guest state)
  if (preferredRole && user.roles.includes(preferredRole)) {
    return preferredRole;
  }

  // 2. Previously stored mode for this specific user account
  const stored = getStoredActiveMode(user.id);
  // Stored mode is only used if user currently has that role
  if (stored && user.roles.includes(stored)) {
    return stored;
  }

  // 3. Guest selected role from device storage
  const guestRole = getStoredGuestRole();
  if (guestRole && user.roles.includes(guestRole)) {
    return guestRole;
  }

  // Fallback: Default to Customer if account has Customer role (or both)
  if (user.roles.includes('Customer')) {
    return 'Customer';
  }

  if (user.roles.includes('Worker')) {
    return 'Worker';
  }

  return null;
}

type AuthState = {
  user: AuthUser | null;
  activeMode: AppMode | null;
  guestRole: AppMode | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  isLoading: boolean;
  error: string | null;
  hydrationError: string | null;

  login: (payload: LoginPayload) => Promise<AuthSessionData>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<AuthSessionData>;
  logout: () => Promise<void>;
  hydrate: (isOffline?: boolean) => Promise<void>;
  clearError: () => void;
  setUser: (user: AuthUser | null) => void;
  setActiveMode: (mode: AppMode) => void;
  setGuestRole: (role: AppMode | null) => void;
  switchRole: () => void;
};

let authAttempt = 0;
let hydration: Promise<void> | undefined;

const privateQueries = { predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => queryKey[0] !== 'catalog' };

function clearPrivateSession() {
  chatSocket.clear();
  void queryClient.cancelQueries(privateQueries);
  queryClient.removeQueries(privateQueries);
  setStoredGuestRole(null);
  return {
    user: null,
    activeMode: null,
    guestRole: null,
    isAuthenticated: false,
    isHydrated: true,
    isLoading: false,
    error: null,
    hydrationError: null,
  };
}

const _useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  activeMode: null,
  guestRole: getStoredGuestRole(),
  isAuthenticated: false,
  isHydrated: false,
  isLoading: false,
  error: null,
  hydrationError: null,

  clearError: () => set({ error: null }),

  setUser: (user) => {
    const preferredMode = get().guestRole || getStoredGuestRole();
    const activeMode = resolveActiveMode(user, preferredMode);
    if (user && activeMode) {
      setStoredActiveMode(user.id, activeMode);
    }
    set({ user, activeMode, isAuthenticated: Boolean(user) });
  },

  setActiveMode: (mode: AppMode) => {
    const currentUser = get().user;
    if (!currentUser) {
      setStoredGuestRole(mode);
      set({ guestRole: mode, activeMode: mode });
      return;
    }
    if (!currentUser.roles?.includes(mode)) {
      return;
    }
    setStoredActiveMode(currentUser.id, mode);
    set({ activeMode: mode });
  },

  setGuestRole: (role: AppMode | null) => {
    setStoredGuestRole(role);
    set({ guestRole: role, activeMode: role });
  },

  switchRole: () => {
    const { isAuthenticated, user, activeMode, guestRole } = get();
    if (isAuthenticated && user) {
      const targetMode: AppMode = activeMode === 'Customer' ? 'Worker' : 'Customer';
      if (user.roles?.includes(targetMode)) {
        setStoredActiveMode(user.id, targetMode);
        set({ activeMode: targetMode });
      }
    }
    else {
      const targetGuestRole: AppMode = guestRole === 'Customer' ? 'Worker' : 'Customer';
      setStoredGuestRole(targetGuestRole);
      set({ guestRole: targetGuestRole, activeMode: targetGuestRole });
    }
  },

  login: async (payload: LoginPayload) => {
    authAttempt++;
    set({ isLoading: true, error: null });
    try {
      const response = await AuthApi.login(payload);
      const session = response.data;

      await setToken({
        access: session.accessToken,
        refresh: session.refreshToken,
      });

      const preferredMode = get().guestRole || getStoredGuestRole();
      const activeMode = resolveActiveMode(session.user, preferredMode);
      if (activeMode) {
        setStoredActiveMode(session.user.id, activeMode);
      }

      set({
        user: session.user,
        activeMode,
        isAuthenticated: true,
        isHydrated: true,
        isLoading: false,
        error: null,
        hydrationError: null,
      });

      // Prefetch profile immediately using React Query (failure does not cancel auth session)
      queryClient.prefetchQuery({
        queryKey: ['user-profile', session.user.id],
        queryFn: async () => {
          const res = await AuthApi.getMyProfile();
          return res.data;
        },
      }).catch(() => {});

      return session;
    }
    catch (err: any) {
      const errorMessage = err?.message || 'Đăng nhập không thành công. Vui lòng thử lại.';
      set({ isLoading: false, error: errorMessage });
      throw err;
    }
  },

  verifyOtp: async (payload: VerifyOtpPayload) => {
    authAttempt++;
    set({ isLoading: true, error: null });
    try {
      const response = await AuthApi.verifyOtp(payload);
      const session = response.data;

      await setToken({
        access: session.accessToken,
        refresh: session.refreshToken,
      });

      const preferredMode = get().guestRole || getStoredGuestRole();
      const activeMode = resolveActiveMode(session.user, preferredMode);
      if (activeMode) {
        setStoredActiveMode(session.user.id, activeMode);
      }

      set({
        user: session.user,
        activeMode,
        isAuthenticated: true,
        isHydrated: true,
        isLoading: false,
        error: null,
        hydrationError: null,
      });

      // Prefetch profile immediately using React Query (failure does not cancel auth session)
      queryClient.prefetchQuery({
        queryKey: ['user-profile', session.user.id],
        queryFn: async () => {
          const res = await AuthApi.getMyProfile();
          return res.data;
        },
      }).catch(() => {});

      return session;
    }
    catch (err: any) {
      const errorMessage = err?.message || 'Xác thực OTP không thành công.';
      set({ isLoading: false, error: errorMessage });
      throw err;
    }
  },

  logout: async () => {
    authAttempt++;
    chatSocket.clear();
    set({ isLoading: true });
    try {
      await cleanupNotificationsBeforeLogout(get().user?.id).catch(() => {});
      const tokens = getToken();
      if (tokens?.refresh) {
        await AuthApi.logout(tokens.refresh).catch(() => {});
      }
    }
    finally {
      await removeToken();
      set(clearPrivateSession());
    }
  },

  hydrate: (isOffline = false) => {
    if (hydration) {
      return hydration;
    }
    const attempt = authAttempt;
    hydration = (async () => {
      const tokens = getToken() ?? await hydrateTokens();
      if (attempt !== authAttempt) {
        return;
      }
      if (!tokens || isOffline) {
        set({
          isHydrated: true,
          isAuthenticated: false,
          user: null,
          activeMode: null,
          hydrationError: tokens ? 'NETWORK_ERROR' : null,
        });
        return;
      }

      try {
        // The API client refreshes an expired access token on a 401.
        const { data: user } = await AuthApi.getMe();
        if (attempt !== authAttempt) {
          return;
        }
        const activeMode = resolveActiveMode(user);
        if (activeMode) {
          setStoredActiveMode(user.id, activeMode);
        }
        set({ user, activeMode, isAuthenticated: true, isHydrated: true, hydrationError: null });
      }
      catch (error) {
        if (attempt !== authAttempt) {
          return;
        }
        if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
          // removeToken clears the in-memory credentials before its first await.
          const removal = removeToken();
          set(clearPrivateSession());
          await removal;
          return;
        }
        set({
          user: null,
          activeMode: null,
          isAuthenticated: false,
          isHydrated: true,
          hydrationError: 'NETWORK_ERROR',
        });
      }
    })().finally(() => {
      hydration = undefined;
    });
    return hydration;
  },
}));

setOnUnauthorizedCallback(() => {
  authAttempt++;
  _useAuthStore.setState(clearPrivateSession());
});

export const useAuthStore = createSelectors(_useAuthStore);
