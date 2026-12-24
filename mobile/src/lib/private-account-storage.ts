import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync, randomUUID } from 'expo-crypto';
import { Directory, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import { createMMKV } from 'react-native-mmkv';
import { z } from 'zod';
import { resolveApiBaseUrl } from '@/services/api/api-client';

const secureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const pendingRemoval = new Map<string, Promise<void>>();
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

async function accountKey(namespace: string, userId: string) {
  const scope = `${resolveApiBaseUrl().replace(/\/+$/, '')}\n${userId}`;
  return `${namespace}.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, scope)}`;
}

function accountDirectory(key: string) {
  return new Directory(Paths.document, 'booking-drafts', key);
}

function prepareRoot() {
  const module = requireOptionalNativeModule<{ prepareDirectory: () => void }>('BookingDraftFiles');
  if (!module) {
    throw new Error('Private account file protection is unavailable.');
  }
  module.prepareDirectory();
}

export async function openPrivateAccountStorage(namespace: 'booking' | 'orders', userId: string, isCurrent: () => boolean) {
  const key = await accountKey(namespace, userId);
  await pendingRemoval.get(`${namespace}:${userId}`);
  if (!isCurrent()) {
    return;
  }
  prepareRoot();
  const directory = accountDirectory(key);
  const metadata = new Directory(directory, 'metadata');
  const stored = SecureStore.getItem(key, secureStoreOptions);
  const credentials = stored
    ? z.object({ id: z.uuid(), encryptionKey: z.string().length(16) }).parse(JSON.parse(stored))
    : { id: randomUUID(), encryptionKey: Array.from(await getRandomBytesAsync(16), byte => alphabet[byte & 63]).join('') };
  if (!isCurrent()) {
    return;
  }
  if (!stored) {
    if (directory.exists) {
      directory.delete();
    }
    SecureStore.setItem(key, JSON.stringify(credentials), secureStoreOptions);
  }
  metadata.create({ intermediates: true, idempotent: true });
  const storage = createMMKV({
    id: namespace === 'booking' ? `customer-booking-${credentials.id}` : `orders-${credentials.id}`,
    path: decodeURIComponent(metadata.uri.replace(/^file:\/\//, '')),
    encryptionKey: credentials.encryptionKey,
  });

  return { directory, storage };
}

export function removePrivateAccountStorage(namespace: 'booking' | 'orders', userId: string) {
  const scope = `${namespace}:${userId}`;
  const pending = pendingRemoval.get(scope);
  if (pending) {
    return pending;
  }
  const removal = (async () => {
    const key = await accountKey(namespace, userId);
    try {
      const directory = accountDirectory(key);
      if (directory.exists) {
        directory.delete();
      }
    }
    finally {
      await SecureStore.deleteItemAsync(key, secureStoreOptions);
    }
  })().catch(() => {}).finally(() => pendingRemoval.delete(scope));
  pendingRemoval.set(scope, removal);
  return removal;
}
