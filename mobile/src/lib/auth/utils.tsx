import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Logger } from '@/services/logger/logger';

const AUTH_TOKENS_KEY = 'handy_go_auth_tokens';

export type TokenType = {
  access: string;
  refresh: string;
};

// In-memory cache for synchronous read by Axios interceptor
let memoryTokens: TokenType | null = null;
let sessionVersion = 0;
let bookingSessionId: string | null = null;
let secureWrite = Promise.resolve();

export function getBookingSessionId() {
  return bookingSessionId;
}

export function getToken(): TokenType | null {
  return memoryTokens;
}

export function getSessionVersion(): number {
  return sessionVersion;
}

async function isSecureStoreAvailable(): Promise<boolean> {
  if (typeof SecureStore.isAvailableAsync === 'function') {
    return SecureStore.isAvailableAsync();
  }
  return true;
}

export async function setToken(value: TokenType, refreshVersion?: number): Promise<void> {
  const version = sessionVersion;
  const isAvailable = await isSecureStoreAvailable();
  if (!isAvailable) {
    Logger.error('SECURE_STORE_UNAVAILABLE', 'SecureStore is not available on this device');
    throw new Error('Không thể lưu trữ phiên đăng nhập an toàn trên thiết bị.');
  }

  try {
    const write = secureWrite.then(async () => {
      if (sessionVersion !== (refreshVersion ?? version)) {
        throw new Error('Session changed.');
      }
      const nextBookingSessionId = refreshVersion !== undefined ? bookingSessionId ?? randomUUID() : randomUUID();
      await SecureStore.setItemAsync(AUTH_TOKENS_KEY, JSON.stringify({ ...value, bookingSessionId: nextBookingSessionId }));
      if (sessionVersion !== version) {
        throw new Error('Session changed.');
      }
      bookingSessionId = nextBookingSessionId;
      memoryTokens = value;
      sessionVersion++;
    });
    secureWrite = write.catch(() => {});
    await write;
  }
  catch (error) {
    Logger.error('SECURE_STORE_WRITE_ERROR', 'Failed to persist auth tokens securely', error);
    throw new Error('Không thể lưu trữ phiên đăng nhập an toàn trên thiết bị.');
  }
}

export async function removeToken(): Promise<void> {
  memoryTokens = null;
  bookingSessionId = null;
  sessionVersion++;

  try {
    const removal = secureWrite.then(async () => {
      if (await isSecureStoreAvailable()) {
        await SecureStore.deleteItemAsync(AUTH_TOKENS_KEY);
      }
    });
    secureWrite = removal.catch(() => {});
    await removal;
  }
  catch (error) {
    Logger.error('SECURE_STORE_DELETE_ERROR', 'Failed to remove auth tokens from storage', error);
  }
}

/**
 * Hydrates tokens from SecureStore on application startup.
 */
export async function hydrateTokens(): Promise<TokenType | null> {
  const version = sessionVersion;
  try {
    const isAvailable = await isSecureStoreAvailable();
    if (isAvailable) {
      const stored = await SecureStore.getItemAsync(AUTH_TOKENS_KEY);
      if (version !== sessionVersion) {
        return memoryTokens;
      }
      if (stored) {
        const parsed = JSON.parse(stored) as TokenType & { bookingSessionId?: string };
        if (parsed?.access && parsed?.refresh) {
          memoryTokens = { access: parsed.access, refresh: parsed.refresh };
          bookingSessionId = typeof parsed.bookingSessionId === 'string' ? parsed.bookingSessionId : null;
          return memoryTokens;
        }
      }
    }
  }
  catch (error) {
    Logger.error('SECURE_STORE_READ_ERROR', 'Failed to read auth tokens from secure storage', error);
  }

  if (version === sessionVersion) {
    memoryTokens = null;
    bookingSessionId = null;
  }
  return memoryTokens;
}
