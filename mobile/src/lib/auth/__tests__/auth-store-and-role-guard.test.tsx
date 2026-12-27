import type { AuthUser } from '@/services/auth/auth-api';
import { Directory } from 'expo-file-system';
import * as React from 'react';
import { Text } from 'react-native';
import { useChatReadStore } from '@/features/chat/chat-read-store';
import { walletQueryKeys } from '@/features/wallet/hooks/wallet-query-keys';
import { queryClient } from '@/lib/api/query-client';
import { openPrivateAccountStorage, removePrivateAccountStorage } from '@/lib/private-account-storage';
import { cleanup, render, screen } from '@/lib/test-utils';
import { ApiError } from '@/services/api/api-error';
import { AuthApi } from '@/services/auth/auth-api';
import { Logger } from '@/services/logger/logger';
import { setNotificationLogoutHook } from '@/services/notifications/logout-hook';
import { expireOfflineReadAccess, useAuthStore } from '@/stores/use-auth-store';
import { RoleGuard } from '../role-guard';
import { getSessionVersion, getToken, removeToken, setToken } from '../utils';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
  })),
  useRootNavigationState: () => ({
    key: 'root-test',
  }),
}));

afterEach(async () => {
  queryClient.cancelQueries();
  queryClient.clear();
  cleanup();
  jest.clearAllMocks();
  setNotificationLogoutHook(undefined);
  await removeToken();
  useAuthStore.setState({
    user: null,
    isAuthenticated: false,
    isHydrated: false,
    hydrationError: null,
    offlineCustomerId: null,
    offlineWorkerId: null,
  });
});

describe('secure Token Storage & Auth Store', () => {
  it('stores tokens in SecureStore and retrieves via in-memory sync cache', async () => {
    await setToken({ access: 'access_123', refresh: 'refresh_456' });
    const tokens = getToken();
    expect(tokens).toEqual({ access: 'access_123', refresh: 'refresh_456' });

    await removeToken();
    expect(getToken()).toBeNull();
  });

  it('hydrates tokens and verifies user profile from backend on app launch', async () => {
    await setToken({ access: 'access_123', refresh: 'refresh_456' });

    jest.spyOn(AuthApi, 'getMe').mockResolvedValue({
      statusCode: 200,
      message: 'OK',
      data: {
        id: 'user-1',
        phone: '+84912345678',
        email: 'customer@example.com',
        roles: ['Customer'],
        permissions: ['profile:read'],
      },
    });

    await useAuthStore.getState().hydrate();

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.roles).toContain('Customer');
  });

  it('clears rejected session and private data when the server returns 401', async () => {
    await setToken({ access: 'expired_access', refresh: 'expired_refresh' });
    queryClient.setQueryData(walletQueryKeys.me(), { balance: '50000' });
    jest.spyOn(AuthApi, 'getMe').mockRejectedValue(new ApiError('AUTH_ERROR', 'Unauthorized', { statusCode: 401 }));

    await useAuthStore.getState().hydrate();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().hydrationError).toBeNull();
    expect(getToken()).toBeNull();
    expect(queryClient.getQueryData(walletQueryKeys.me())).toBeUndefined();
  });

  it('grants offline booking access for 24 hours only in Customer mode', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      await setToken({ access: 'booking-access', refresh: 'booking-refresh' });
      jest.spyOn(AuthApi, 'getMe').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: { id: 'booking-customer', phone: '', email: '', roles: ['Customer', 'Worker'], permissions: [] },
      });
      await useAuthStore.getState().hydrate();
      await useAuthStore.getState().hydrate(true);
      expect(useAuthStore.getState().offlineCustomerId).toBe('booking-customer');
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useChatReadStore.getState().scope?.userId).toBe('booking-customer');
      now.mockReturnValue(1_800_000_000_000 + 24 * 60 * 60 * 1000);
      expireOfflineReadAccess();
      expect(useAuthStore.getState().offlineCustomerId).toBeNull();
      expect(useChatReadStore.getState().scope).toBeNull();
      await useAuthStore.getState().hydrate();
      useAuthStore.getState().setActiveMode('Worker');
      await useAuthStore.getState().hydrate(true);
      expect(useAuthStore.getState().offlineCustomerId).toBeNull();
      expect(useAuthStore.getState().offlineWorkerId).toBe('booking-customer');
      expect(useChatReadStore.getState().scope?.userId).toBe('booking-customer');
      render(
        <RoleGuard allowedRoles={['Worker']} offlineReadRole="Worker">
          <Text>Đơn đã lưu của thợ</Text>
        </RoleGuard>,
      );
      expect(screen.getByText('Đơn đã lưu của thợ')).toBeOnTheScreen();
    }
    finally {
      now.mockRestore();
    }
  });

  it('keeps the token on a timeout and verifies it once the server is reachable', async () => {
    await setToken({ access: 'access', refresh: 'refresh' });
    jest.spyOn(AuthApi, 'getMe')
      .mockRejectedValueOnce(new ApiError('TIMEOUT_ERROR', 'Timed out'))
      .mockResolvedValueOnce({
        statusCode: 200,
        message: 'OK',
        data: { id: 'recovered-user', phone: '', email: '', roles: ['Customer'], permissions: [] },
      });

    await useAuthStore.getState().hydrate();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().hydrationError).toBe('NETWORK_ERROR');
    expect(getToken()?.refresh).toBe('refresh');

    await useAuthStore.getState().hydrate();

    expect(useAuthStore.getState().user?.id).toBe('recovered-user');
    expect(useAuthStore.getState().hydrationError).toBeNull();
  });

  it('clears the session and revokes the token rotated during notification cleanup', async () => {
    queryClient.setQueryData(walletQueryKeys.me(), { balance: '50000' });
    queryClient.setQueryData(walletQueryKeys.topupDetail('topup-1'), { status: 'completed' });
    await setToken({ access: 'access', refresh: 'refresh' });
    useAuthStore.setState({
      isAuthenticated: true,
      isHydrated: true,
      user: {
        id: 'u1',
        phone: '0912345678',
        email: 'u1@example.com',
        roles: ['Customer'],
        permissions: [],
      },
    });
    setNotificationLogoutHook(async () => {
      await setToken({ access: 'rotated-access', refresh: 'rotated-refresh' }, getSessionVersion());
    });
    const revoke = jest.spyOn(AuthApi, 'logout').mockResolvedValue({
      statusCode: 200,
      message: 'Logged out',
      data: undefined as any,
    });

    await useAuthStore.getState().logout();

    expect(revoke).toHaveBeenCalledWith('rotated-refresh');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useChatReadStore.getState().scope).toBeNull();
    expect(getToken()).toBeNull();
    expect(queryClient.getQueryData(walletQueryKeys.me())).toBeUndefined();
    expect(queryClient.getQueryData(walletQueryKeys.topupDetail('topup-1'))).toBeUndefined();
  });

  it('reports offline cleanup failure, finishes logout and isolates the next login', async () => {
    const oldUser: AuthUser = { id: 'cleanup-old', phone: '', email: '', roles: ['Customer'], permissions: [] };
    useAuthStore.getState().setUser(oldUser);
    const old = await openPrivateAccountStorage('orders', oldUser.id, () => true);
    old!.storage.set('private', 'old account cache');
    const deletion = jest.spyOn(Directory.prototype, 'delete').mockImplementation(() => {
      throw new Error('disk unavailable');
    });
    const logged = jest.spyOn(Logger, 'error').mockImplementation(() => {});
    try {
      await expect(useAuthStore.getState().logout()).rejects.toThrow('disk unavailable');
      expect(useAuthStore.getState()).toMatchObject({ user: null, isAuthenticated: false, isLoading: false });
      expect(getToken()).toBeNull();
      expect(logged).toHaveBeenCalled();
      const user = { ...oldUser, id: 'cleanup-new' };
      jest.spyOn(AuthApi, 'login').mockResolvedValueOnce({
        statusCode: 200,
        message: 'OK',
        data: { user, accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 300 },
      });
      jest.spyOn(AuthApi, 'getMyProfile').mockRejectedValueOnce(new Error('Profile unavailable'));
      await useAuthStore.getState().login({ phone: '0912345678', password: 'Password123' });
      const next = await openPrivateAccountStorage('orders', user.id, () => true);
      expect(next!.storage.getString('private')).toBeUndefined();
      expect(useAuthStore.getState().user?.id).toBe(user.id);
    }
    finally {
      deletion.mockRestore();
      logged.mockRestore();
      await Promise.all([removePrivateAccountStorage('booking', oldUser.id), removePrivateAccountStorage('orders', oldUser.id)]);
    }
  });

  it('does not revoke or remove a new login after notification cleanup', async () => {
    await setToken({ access: 'old-access', refresh: 'old-refresh' });
    const user: AuthUser = { id: 'same-user', phone: '', email: '', roles: ['Customer'], permissions: [] };
    useAuthStore.getState().setUser(user);
    let finishCleanup!: () => void;
    setNotificationLogoutHook(() => new Promise((resolve) => {
      finishCleanup = resolve;
    }));
    const revoke = jest.spyOn(AuthApi, 'logout');
    jest.spyOn(AuthApi, 'login').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        user,
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresIn: 300,
      },
    });
    jest.spyOn(AuthApi, 'getMyProfile').mockRejectedValueOnce(new Error('Profile unavailable'));

    const logout = useAuthStore.getState().logout();
    await useAuthStore.getState().login({ phone: '0912345678', password: 'Password123' });
    finishCleanup();
    await logout;

    expect(revoke).not.toHaveBeenCalled();
    expect(getToken()?.refresh).toBe('new-refresh');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('does not store tokens in RAM if SecureStore write fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const SecureStore = require('expo-secure-store');
    SecureStore.setItemAsync.mockRejectedValueOnce(new Error('Disk write failure'));

    await expect(
      setToken({ access: 'fail_access', refresh: 'fail_refresh' }),
    ).rejects.toThrow('Không thể lưu trữ phiên đăng nhập an toàn trên thiết bị.');

    expect(getToken()).toBeNull();
    errorSpy.mockRestore();
  });

  it('does not store tokens in RAM if SecureStore is not available', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const SecureStore = require('expo-secure-store');
    SecureStore.isAvailableAsync.mockResolvedValueOnce(false);

    await expect(
      setToken({ access: 'fail_access', refresh: 'fail_refresh' }),
    ).rejects.toThrow('Không thể lưu trữ phiên đăng nhập an toàn trên thiết bị.');

    expect(getToken()).toBeNull();
    errorSpy.mockRestore();
  });

  it('handles login with dual roles, defaults activeMode to Customer, and triggers getMyProfile prefetch', async () => {
    const getMyProfileSpy = jest.spyOn(AuthApi, 'getMyProfile').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        id: 'u-dual',
        fullName: 'Dual Role User',
        avatarUrl: null,
        status: 'active',
        customerProfile: { id: 'cp-1', userId: 'u-dual', bio: null, createdAt: '', updatedAt: '' },
        workerProfile: { id: 'wp-1', userId: 'u-dual', status: 'draft', averageRating: '0', ratingCount: 0, completedOrderCount: 0, orderCountTotal: 0, verifiedAt: null, approvedAt: null, createdAt: '', updatedAt: '' },
        createdAt: '',
        updatedAt: '',
      },
    });

    jest.spyOn(AuthApi, 'login').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        accessToken: 'access_dual',
        refreshToken: 'refresh_dual',
        expiresIn: 300,
        user: {
          id: 'u-dual',
          phone: '+84912345678',
          email: 'dual@example.com',
          roles: ['Customer', 'Worker'],
          permissions: [],
        },
      },
    });

    const session = await useAuthStore.getState().login({ phone: '0912345678', password: 'Password123' });
    expect(session.user.roles).toEqual(['Customer', 'Worker']);

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.activeMode).toBe('Customer');
    expect(getToken()?.access).toBe('access_dual');
    expect(getMyProfileSpy).toHaveBeenCalled();
  });

  it('handles login with dual roles and honors Worker preferredMode/guestRole', async () => {
    useAuthStore.getState().setGuestRole('Worker');

    jest.spyOn(AuthApi, 'getMyProfile').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        id: 'u-dual-worker',
        fullName: 'Dual Worker User',
        avatarUrl: null,
        status: 'active',
        customerProfile: null,
        workerProfile: null,
        createdAt: '',
        updatedAt: '',
      },
    });

    jest.spyOn(AuthApi, 'login').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        accessToken: 'access_worker',
        refreshToken: 'refresh_worker',
        expiresIn: 300,
        user: {
          id: 'u-dual-worker',
          phone: '+84988888888',
          email: 'worker@example.com',
          roles: ['Customer', 'Worker'],
          permissions: [],
        },
      },
    });

    const session = await useAuthStore.getState().login({ phone: '0988888888', password: 'Password123' });
    expect(session.user.roles).toEqual(['Customer', 'Worker']);

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.activeMode).toBe('Worker');
  });

  it('retains authenticated session even if getMyProfile throws during login', async () => {
    jest.spyOn(AuthApi, 'getMyProfile').mockRejectedValueOnce(new Error('Network error loading profile'));

    jest.spyOn(AuthApi, 'login').mockResolvedValueOnce({
      statusCode: 200,
      message: 'OK',
      data: {
        accessToken: 'access_ok',
        refreshToken: 'refresh_ok',
        expiresIn: 300,
        user: {
          id: 'u-net-err',
          phone: '+84912345678',
          email: 'net@example.com',
          roles: ['Customer', 'Worker'],
          permissions: [],
        },
      },
    });

    await useAuthStore.getState().login({ phone: '0912345678', password: 'Password123' });

    // Session remains completely authenticated despite profile load error
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.id).toBe('u-net-err');
    expect(getToken()?.access).toBe('access_ok');
  });
});

describe('roleGuard', () => {
  it('redirects unauthenticated user to login screen', () => {
    useAuthStore.setState({ isAuthenticated: false, user: null, isHydrated: true });

    render(
      <RoleGuard allowedRoles={['Customer']}>
        <Text>Protected Customer Content</Text>
      </RoleGuard>,
    );

    expect(screen.queryByText('Protected Customer Content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  it('renders protected content when user has the allowed role', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      isHydrated: true,
      user: {
        id: 'u1',
        phone: '0912345678',
        email: 'c@example.com',
        roles: ['Customer'],
        permissions: ['profile:read'],
      },
    });

    render(
      <RoleGuard allowedRoles={['Customer']}>
        <Text>Protected Customer Content</Text>
      </RoleGuard>,
    );

    expect(screen.getByText('Protected Customer Content')).toBeOnTheScreen();
  });

  it('redirects Worker trying to access Customer route to worker home', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      isHydrated: true,
      user: {
        id: 'worker-1',
        phone: '0987654321',
        email: 'w@example.com',
        roles: ['Worker'],
        permissions: [],
      },
    });

    render(
      <RoleGuard allowedRoles={['Customer']}>
        <Text>Customer Only Content</Text>
      </RoleGuard>,
    );

    expect(screen.queryByText('Customer Only Content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/worker');
  });

  it('renders content for unauthenticated guest when allowGuest is true and guestRole is allowed', () => {
    useAuthStore.setState({
      isAuthenticated: false,
      user: null,
      isHydrated: true,
      guestRole: 'Customer',
    });

    render(
      <RoleGuard allowedRoles={['Customer']} allowGuest>
        <Text>Guest Customer Content</Text>
      </RoleGuard>,
    );

    expect(screen.getByText('Guest Customer Content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('redirects to welcome screen when allowGuest is true but guest has not selected a role', () => {
    useAuthStore.setState({
      isAuthenticated: false,
      user: null,
      isHydrated: true,
      guestRole: null,
    });

    render(
      <RoleGuard allowedRoles={['Customer']} allowGuest>
        <Text>Guest Content</Text>
      </RoleGuard>,
    );

    expect(screen.queryByText('Guest Content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/welcome');
  });

  it('redirects to worker home when guest has Worker role but route is Customer only', () => {
    useAuthStore.setState({
      isAuthenticated: false,
      user: null,
      isHydrated: true,
      guestRole: 'Worker',
    });

    render(
      <RoleGuard allowedRoles={['Customer']} allowGuest>
        <Text>Customer Only</Text>
      </RoleGuard>,
    );

    expect(screen.queryByText('Customer Only')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/worker');
  });

  it('routes an unverified session to public browsing before mounting a role screen', () => {
    useAuthStore.setState({
      isHydrated: true,
      hydrationError: 'NETWORK_ERROR',
      guestRole: 'Worker',
    });

    render(
      <RoleGuard allowedRoles={['Worker']} allowGuest>
        <Text>Private worker screen</Text>
      </RoleGuard>,
    );

    expect(screen.queryByText('Private worker screen')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/browse');
  });

  it('supports setting guest role and switching roles seamlessly in auth store', () => {
    useAuthStore.setState({ isAuthenticated: false, user: null, guestRole: null });

    useAuthStore.getState().setGuestRole('Customer');
    expect(useAuthStore.getState().guestRole).toBe('Customer');

    useAuthStore.getState().switchRole();
    expect(useAuthStore.getState().guestRole).toBe('Worker');

    useAuthStore.getState().switchRole();
    expect(useAuthStore.getState().guestRole).toBe('Customer');
  });
});
