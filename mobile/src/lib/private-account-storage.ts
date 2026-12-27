import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync, randomUUID } from 'expo-crypto';
import { Directory, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import { createMMKV } from 'react-native-mmkv';
import { z } from 'zod';
import { resolveApiBaseUrl } from '@/services/api/api-client';
import { Logger } from '@/services/logger/logger';

const secureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const pendingRemoval = new Map<string, Promise<void>>();
const failedRemoval = new Set<string>();
const removalVersions = new Map<string, number>();
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function removalScope(namespace: string, userId: string) {
  return `${resolveApiBaseUrl().replace(/\/+$/, '')}\n${namespace}\n${userId}`;
}

export async function privateAccountKey(namespace: string, userId: string) {
  const scope = `${resolveApiBaseUrl().replace(/\/+$/, '')}\n${userId}`;
  return `${namespace}.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, scope)}`;
}

export function privateAccountDirectory(key: string) {
  return new Directory(Paths.document, 'booking-drafts', key);
}

export function preparePrivateAccountRoot() {
  const module = requireOptionalNativeModule<{ prepareDirectory: () => void }>('BookingDraftFiles');
  if (!module) {
    throw new Error('Private account file protection is unavailable.');
  }
  module.prepareDirectory();
}

export async function openPrivateAccountStorage(namespace: 'booking' | 'orders', userId: string, isCurrent: () => boolean) {
  const scope = removalScope(namespace, userId);
  let version = removalVersions.get(scope);
  const key = await privateAccountKey(namespace, userId);
  await pendingRemoval.get(scope);
  if (failedRemoval.has(scope) || SecureStore.getItem(`${key}.pending-removal`, secureStoreOptions)) {
    await removePrivateAccountStorage(namespace, userId);
    version = removalVersions.get(scope);
  }
  if (!isCurrent() || removalVersions.get(scope) !== version) {
    return;
  }
  preparePrivateAccountRoot();
  const directory = privateAccountDirectory(key);
  const metadata = new Directory(directory, 'metadata');
  const stored = SecureStore.getItem(key, secureStoreOptions);
  const credentials = stored
    ? z.object({ id: z.uuid(), encryptionKey: z.string().length(16) }).parse(JSON.parse(stored))
    : { id: randomUUID(), encryptionKey: Array.from(await getRandomBytesAsync(16), byte => alphabet[byte & 63]).join('') };
  if (!isCurrent() || removalVersions.get(scope) !== version) {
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
  const scope = removalScope(namespace, userId);
  const pending = pendingRemoval.get(scope);
  if (pending) {
    return pending;
  }
  failedRemoval.add(scope);
  removalVersions.set(scope, (removalVersions.get(scope) ?? 0) + 1);
  const removal = (async () => {
    const key = await privateAccountKey(namespace, userId);
    // Persist intent before touching files or credentials so reopening after restart
    // retries cleanup instead of reusing a credential whose deletion failed.
    try {
      SecureStore.setItem(`${key}.pending-removal`, '1', secureStoreOptions);
      const directory = privateAccountDirectory(key);
      if (directory.exists) {
        directory.delete();
      }
    }
    finally {
      await SecureStore.deleteItemAsync(key, secureStoreOptions);
    }
    await SecureStore.deleteItemAsync(`${key}.pending-removal`, secureStoreOptions);
    failedRemoval.delete(scope);
  })().finally(() => pendingRemoval.delete(scope));
  // Observe fire-and-forget account switches while preserving rejection for callers.
  // Provider errors can contain paths or account data; log only a fixed message.
  void removal.catch(() => Logger.error('PrivateAccountStorage', 'Offline cleanup failed; access blocked until cleanup succeeds.', { namespace }));
  pendingRemoval.set(scope, removal);
  return removal;
}
