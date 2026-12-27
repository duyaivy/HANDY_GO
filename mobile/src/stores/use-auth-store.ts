import type { AuthSessionData, AuthUser, LoginPayload, VerifyOtpPayload } from '@/services/auth/auth-api';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { StorageKeys } from '@/constants/storage-keys';
import { setChatReadAccount } from '@/features/chat/chat-read-store';
import { chatSocket } from '@/features/chat/chat-socket';
import { setOrderReadAccount } from '@/features/orders/stores/order-read-store';
import { setBookingDraftAccount } from '@/features/orders/stores/use-booking-draft-store';
import { queryClient } from '@/lib/api/query-client';
import { getBookingSessionId, getSessionVersion, getToken, hydrateTokens, removeToken, setToken } from '@/lib/auth/utils';
import { storage } from '@/lib/storage';
import { createSelectors } from '@/lib/utils';
import { resolveApiBaseUrl, setOnUnauthorizedCallback } from '@/services/api/api-client';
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
  offlineCustomerId: string | null;
  offlineWorkerId: string | null;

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
let privateAccountId: string | null = null;
let bookingRemoval: Promise<void> | undefined;
let orderReadRemoval: Promise<void> | undefined;
let chatReadRemoval: Promise<void> | undefined;
let offlineExpiry: ReturnType<typeof setTimeout> | undefined;

const sessionVerificationKey = 'handy_go_booking_verification';
const sessionVerificationOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const offlineSessionDuration = 24 * 60 * 60 * 1000;

function readSessionVerification() {
  try {
    const raw = SecureStore.getItem(sessionVerificationKey, sessionVerificationOptions);
    const proof = raw ? JSON.parse(raw) : null;
    if (proof?.environment === resolveApiBaseUrl() && proof.sessionId && proof.sessionId === getBookingSessionId()
      && typeof proof.userId === 'string' && typeof proof.verifiedAt === 'number') {
      return {
        userId: proof.userId as string,
        verifiedAt: proof.verifiedAt as number,
        roles: Array.isArray(proof.roles) ? proof.roles : ['Customer'],
      };
    }
  }
  catch {
    // The user can verify online when local storage is unavailable.
  }
}

function rememberSessionVerification(user: AuthUser) {
  try {
    const sessionId = getBookingSessionId();
    if (sessionId && user.roles.some(role => role === 'Customer' || role === 'Worker')) {
      SecureStore.setItem(sessionVerificationKey, JSON.stringify({
        environment: resolveApiBaseUrl(),
        sessionId,
        userId: user.id,
        verifiedAt: Date.now(),
        roles: user.roles.filter(role => role === 'Customer' || role === 'Worker'),
      }), sessionVerificationOptions);
    }
  }
  catch {
    // The online session remains valid when local storage is unavailable.
  }
}

const noOfflineAccess = { offlineCustomerId: null, offlineWorkerId: null };

function offlineAccess() {
  const proof = readSessionVerification();
  const age = proof ? Date.now() - proof.verifiedAt : -1;
  const mode = proof && getStoredActiveMode(proof.userId);
  if (!proof || age < 0 || age >= offlineSessionDuration || !mode || !proof.roles.includes(mode)) {
    return noOfflineAccess;
  }
  clearTimeout(offlineExpiry);
  offlineExpiry = setTimeout(() => {
    _useAuthStore.setState(noOfflineAccess);
  }, offlineSessionDuration - age);
  return {
    offlineCustomerId: mode === 'Customer' ? proof.userId : null,
    offlineWorkerId: mode === 'Worker' ? proof.userId : null,
  };
}

const privateQueries = { predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => queryKey[0] !== 'catalog' };

function clearPrivateSession() {
  clearTimeout(offlineExpiry);
  bookingRemoval = setBookingDraftAccount(null, privateAccountId) ?? bookingRemoval;
  orderReadRemoval = setOrderReadAccount(null, null, privateAccountId) ?? orderReadRemoval;
  chatReadRemoval = setChatReadAccount(null, privateAccountId) ?? chatReadRemoval;
  privateAccountId = null;
  try {
    SecureStore.setItem(sessionVerificationKey, '', sessionVerificationOptions);
  }
  catch {
    // Verification remains bound to the credential record removed at logout.
  }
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
    ...noOfflineAccess,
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
  ...noOfflineAccess,

  clearError: () => set({ error: null }),

  setUser: (user) => {
    const preferredMode = get().guestRole || getStoredGuestRole();
    const activeMode = resolveActiveMode(user, preferredMode);
    if (user && activeMode) {
      setStoredActiveMode(user.id, activeMode);
    }
    set({ user, activeMode, isAuthenticated: Boolean(user), ...noOfflineAccess });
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
    const attempt = ++authAttempt;
    set({ isLoading: true, error: null });
    try {
      const response = await AuthApi.login(payload);
      const session = response.data;
      if (attempt !== authAttempt) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }

      await setToken({
        access: session.accessToken,
        refresh: session.refreshToken,
      });
      if (attempt !== authAttempt) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }
      rememberSessionVerification(session.user);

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
        ...noOfflineAccess,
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
      if (attempt === authAttempt) {
        set({ isLoading: false, error: errorMessage });
      }
      throw err;
    }
  },

  verifyOtp: async (payload: VerifyOtpPayload) => {
    const attempt = ++authAttempt;
    set({ isLoading: true, error: null });
    try {
      const response = await AuthApi.verifyOtp(payload);
      const session = response.data;
      if (attempt !== authAttempt) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }

      await setToken({
        access: session.accessToken,
        refresh: session.refreshToken,
      });
      if (attempt !== authAttempt) {
        throw new Error('Phiên đăng nhập đã thay đổi.');
      }
      rememberSessionVerification(session.user);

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
        ...noOfflineAccess,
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
      if (attempt === authAttempt) {
        set({ isLoading: false, error: errorMessage });
      }
      throw err;
    }
  },

  logout: async () => {
    const attempt = ++authAttempt;
    const userId = get().user?.id ?? privateAccountId;
    const notifications = cleanupNotificationsBeforeLogout(userId ?? undefined).catch(() => {});
    set({ ...clearPrivateSession(), isLoading: true });
    await notifications;
    const ownsSession = attempt === authAttempt;
    const tokens = ownsSession ? getToken() : null;
    const revoke = tokens?.refresh ? AuthApi.logout(tokens.refresh).catch(() => {}) : undefined;
    const tokenRemoval = ownsSession ? removeToken() : undefined;
    try {
      await Promise.all([revoke, tokenRemoval, bookingRemoval, orderReadRemoval, chatReadRemoval]);
    }
    finally {
      if (attempt === authAttempt) {
        set({ isLoading: false });
      }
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
      privateAccountId ??= readSessionVerification()?.userId ?? null;
      if (!tokens || isOffline) {
        set({
          isHydrated: true,
          isAuthenticated: false,
          user: null,
          activeMode: null,
          hydrationError: tokens ? 'NETWORK_ERROR' : null,
          ...(tokens ? offlineAccess() : noOfflineAccess),
        });
        return;
      }

      try {
        // The API client refreshes an expired access token on a 401.
        const { data: user } = await AuthApi.getMe();
        if (attempt !== authAttempt) {
          return;
        }
        if (!getBookingSessionId() && getToken()) {
          await setToken(getToken()!, getSessionVersion()).catch(() => {});
        }
        if (attempt !== authAttempt) {
          return;
        }
        clearTimeout(offlineExpiry);
        rememberSessionVerification(user);
        const activeMode = resolveActiveMode(user);
        if (activeMode) {
          setStoredActiveMode(user.id, activeMode);
        }
        set({ user, activeMode, isAuthenticated: true, isHydrated: true, hydrationError: null, ...noOfflineAccess });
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
          ...offlineAccess(),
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

export function expireOfflineReadAccess() {
  const { offlineCustomerId, offlineWorkerId } = _useAuthStore.getState();
  if (offlineCustomerId || offlineWorkerId) {
    const current = offlineAccess();
    if (current.offlineCustomerId !== offlineCustomerId || current.offlineWorkerId !== offlineWorkerId) {
      _useAuthStore.setState(current);
    }
  }
}

_useAuthStore.subscribe((state) => {
  const userId = state.user?.id ?? state.offlineCustomerId ?? state.offlineWorkerId;
  const endedUserId = userId && privateAccountId !== userId ? privateAccountId : null;
  privateAccountId = userId ?? privateAccountId;
  const mode = state.offlineCustomerId ? 'Customer' : state.offlineWorkerId ? 'Worker' : state.activeMode;
  const readable = state.isHydrated && !state.isLoading && (state.isAuthenticated || state.offlineCustomerId || state.offlineWorkerId);
  setBookingDraftAccount(readable && mode === 'Customer' ? userId ?? null : null, endedUserId);
  setOrderReadAccount(
    readable && mode ? userId ?? null : null,
    readable && mode ? mode === 'Customer' ? 'customer' : 'worker' : null,
    endedUserId,
  );
  setChatReadAccount(readable ? userId ?? null : null, endedUserId);
});

export async function verifyBookingCustomer() {
  const { user, isAuthenticated, activeMode } = _useAuthStore.getState();
  const attempt = authAttempt;
  if (!user || !isAuthenticated || activeMode !== 'Customer') {
    return false;
  }
  const { data } = await AuthApi.getMe();
  const current = _useAuthStore.getState();
  if (attempt !== authAttempt || data.id !== user.id || current.user?.id !== user.id
    || current.activeMode !== 'Customer' || !data.roles.includes('Customer')) {
    return false;
  }
  rememberSessionVerification(data);
  return true;
}
