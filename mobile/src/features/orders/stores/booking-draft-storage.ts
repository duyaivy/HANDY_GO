import { Directory, File } from 'expo-file-system';
import { z } from 'zod';
import { openPrivateAccountStorage, removePrivateAccountStorage } from '@/lib/private-account-storage';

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

export async function openBookingStorage(userId: string, isCurrent: () => boolean) {
  const opened = await openPrivateAccountStorage('booking', userId, isCurrent);
  if (!opened || !isCurrent()) {
    return;
  }
  const { directory, storage } = opened;
  const files = new Directory(directory, 'photos');
  files.create({ intermediates: true, idempotent: true });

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
  return removePrivateAccountStorage('booking', userId);
}

export function bookingPhotoFile(files: Directory, photo: BookingPhoto) {
  return new File(files, photo.fileName);
}
