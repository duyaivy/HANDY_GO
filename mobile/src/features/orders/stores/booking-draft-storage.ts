import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync, randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import { createMMKV } from 'react-native-mmkv';
import { z } from 'zod';
import { resolveApiBaseUrl } from '@/services/api/api-client';

const suggestionGroups = z.array(z.object({
  key: z.string(),
  label: z.string(),
  descriptionPrefix: z.string().optional(),
  selectionMode: z.enum(['single', 'multiple']).optional(),
  options: z.array(z.string()),
})).nullable();

export const bookingPhotoSchema = z.object({
  id: z.uuid(),
  fileName: z.string().regex(/^[0-9a-f-]{36}\.(?:jpe?g|png|webp)$/i),
  remoteUrl: z.httpUrl().optional(),
}).refine(photo => photo.fileName.startsWith(`${photo.id}.`));

const savedDraftSchema = z.object({
  localDraftId: z.uuid(),
  updatedAt: z.number(),
  serviceId: z.string(),
  serviceName: z.string(),
  categoryId: z.string(),
  categoryName: z.string(),
  serviceSuggestionGroups: suggestionGroups,
  categorySuggestionGroups: suggestionGroups,
  description: z.string(),
  addressText: z.string(),
  addressVerified: z.boolean(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  scheduledAt: z.string(),
  photos: z.array(bookingPhotoSchema).max(5),
  createdRequestId: z.string().nullable(),
  lastSyncedDraftSnapshot: z.string().nullable(),
  createUncertain: z.boolean(),
  publishPending: z.boolean(),
});

const storedBookingSchema = z.object({
  schemaVersion: z.literal(1),
  draft: savedDraftSchema.nullable(),
  publishedBooking: z.object({
    id: z.string(),
    serviceName: z.string(),
    status: z.enum(['open_for_bidding', 'bidding_closed', 'converted_to_order', 'cancelled', 'expired']),
  }).nullable(),
});

export type StoredBooking = z.infer<typeof storedBookingSchema>;
export type BookingPhoto = z.infer<typeof bookingPhotoSchema>;

const secureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const pendingRemoval = new Map<string, Promise<void>>();
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

async function accountKey(userId: string) {
  const scope = `${resolveApiBaseUrl().replace(/\/+$/, '')}\n${userId}`;
  return `booking.${await digestStringAsync(CryptoDigestAlgorithm.SHA256, scope)}`;
}

function accountDirectory(key: string) {
  return new Directory(Paths.document, 'booking-drafts', key);
}

function prepareRoot() {
  const module = requireOptionalNativeModule<{ prepareDirectory: () => void }>('BookingDraftFiles');
  if (!module) {
    throw new Error('Booking draft file protection is unavailable.');
  }
  module.prepareDirectory();
}

export async function openBookingStorage(userId: string, isCurrent: () => boolean) {
  const key = await accountKey(userId);
  await pendingRemoval.get(userId);
  if (!isCurrent()) {
    return;
  }
  prepareRoot();
  const directory = accountDirectory(key);
  const metadata = new Directory(directory, 'metadata');
  const files = new Directory(directory, 'photos');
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
  files.create({ intermediates: true, idempotent: true });
  const storage = createMMKV({
    id: `customer-booking-${credentials.id}`,
    path: decodeURIComponent(metadata.uri.replace(/^file:\/\//, '')),
    encryptionKey: credentials.encryptionKey,
  });

  return {
    files,
    read(): StoredBooking | undefined {
      const raw = storage.getString('booking');
      return raw ? storedBookingSchema.parse(JSON.parse(raw)) : undefined;
    },
    write(value: StoredBooking) {
      storage.set('booking', JSON.stringify(value));
    },
    prune(photos: BookingPhoto[]) {
      const retained = new Set(photos.map(photo => photo.fileName));
      for (const file of files.list()) {
        if (!retained.has(file.name)) {
          file.delete();
        }
      }
    },
  };
}

export function removeBookingStorage(userId: string) {
  const pending = pendingRemoval.get(userId);
  if (pending) {
    return pending;
  }
  const removal = (async () => {
    const key = await accountKey(userId);
    try {
      const directory = accountDirectory(key);
      if (directory.exists) {
        directory.delete();
      }
    }
    finally {
      await SecureStore.deleteItemAsync(key, secureStoreOptions);
    }
  })().catch(() => {}).finally(() => pendingRemoval.delete(userId));
  pendingRemoval.set(userId, removal);
  return removal;
}

export function bookingPhotoFile(files: Directory, photo: BookingPhoto) {
  return new File(files, photo.fileName);
}
