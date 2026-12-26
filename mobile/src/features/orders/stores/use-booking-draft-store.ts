import type { BookingPhoto, StoredBooking } from './booking-draft-storage';
import type { ServiceSuggestionGroup } from '@/features/catalog/types';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { create } from 'zustand';
import { resolveServiceName } from '@/constants/services';
import { OrdersApi } from '../api/orders.api';
import { bookingPhotoFile, bookingPhotoSchema, openBookingStorage, removeBookingStorage } from './booking-draft-storage';

export type BookingServiceMeta = {
  categoryId?: string | null;
  categoryName?: string | null;
  serviceSuggestionGroups?: ServiceSuggestionGroup[] | null;
  categorySuggestionGroups?: ServiceSuggestionGroup[] | null;
};

export type BookingDraftState = {
  serviceId: string;
  serviceName: string;
  categoryId: string;
  categoryName: string;
  serviceSuggestionGroups: ServiceSuggestionGroup[] | null;
  categorySuggestionGroups: ServiceSuggestionGroup[] | null;
  description: string;
  addressText: string;
  latitude: number | null;
  longitude: number | null;
  addressVerified: boolean;
  scheduledAt: string;
  mediaUrls: string[];
  photos: BookingPhoto[];
  localDraftId: string | null;
  createUncertain: boolean;
  publishPending: boolean;
  publishedBooking: StoredBooking['publishedBooking'];
  storageStatus: 'closed' | 'opening' | 'ready' | 'error';
  storageError: boolean;
  aiRefPriceMin: number;
  aiRefPriceMax: number;
  isEstimatingPrice: boolean;
  priceEstimateReason: string | null;
  selectedWorkerId: string;
  agreedPrice: number;
  createdRequestId: string | null;
  isPriceConfirmed: boolean;
  lastSyncedDraftSnapshot: string | null;

  setService: (id: string, name?: string, meta?: BookingServiceMeta) => void;
  /**
   * Entry point for starting a booking from catalog/home. Atomically resets booking-dependent
   * data (description, media, address, schedule, worker, request...) when the service changes or
   * a previous request was already created, then sets the service and its suggestion metadata.
   */
  startBookingForService: (id: string, name?: string, meta?: BookingServiceMeta) => void;
  setSuggestionMetadata: (meta: BookingServiceMeta) => void;
  setDescription: (desc: string) => void;
  setAddress: (address: string, lat?: number, lng?: number) => void;
  setScheduledAt: (dateIso: string) => void;
  addMediaUrl: (url: string) => void;
  removeMediaUrl: (url: string, photoId?: string) => void;
  replaceMediaUrl: (oldUrl: string, newUrl: string) => void;
  setSelectedWorker: (workerId: string, price?: number) => void;
  setCreatedRequestId: (id: string | null) => void;
  setIsPriceConfirmed: (confirmed: boolean) => void;
  setLastSyncedDraftSnapshot: (snapshot: string | null) => void;
  fetchEstimatedPrice: (serviceId?: string, description?: string) => Promise<void>;
  waitForEstimate: () => Promise<void>;
  acceptServerPrices: (min: number, max: number) => void;
  resetDraft: (publishedBooking?: StoredBooking['publishedBooking']) => void;
};

const DEFAULT_MIN_PRICE = 150000;
const DEFAULT_MAX_PRICE = 350000;

let currentDraftToken = 1;
let latestRequestId = 0;
let activeAbortController: AbortController | null = null;
let activeEstimatePromise: Promise<void> | null = null;
let bookingDraftController = new AbortController();

function newDraft() {
  return {
    serviceId: '',
    serviceName: 'Dịch vụ tiện ích',
    categoryId: '',
    categoryName: '',
    serviceSuggestionGroups: null,
    categorySuggestionGroups: null,
    description: '',
    addressText: '',
    latitude: null,
    longitude: null,
    addressVerified: false,
    scheduledAt: '',
    mediaUrls: [],
    photos: [],
    localDraftId: null,
    createUncertain: false,
    publishPending: false,
    aiRefPriceMin: DEFAULT_MIN_PRICE,
    aiRefPriceMax: DEFAULT_MAX_PRICE,
    isEstimatingPrice: false,
    priceEstimateReason: null,
    selectedWorkerId: '',
    agreedPrice: 300000,
    createdRequestId: null,
    isPriceConfirmed: false,
    lastSyncedDraftSnapshot: null,
  };
}

export const useBookingDraftStore = create<BookingDraftState>((set, get) => ({
  ...newDraft(),
  publishedBooking: null,
  storageStatus: 'closed',
  storageError: false,
  setService: (serviceId, serviceName, meta) => {
    const prevServiceId = get().serviceId;
    const isSwitchingService = Boolean(prevServiceId && serviceId && serviceId !== prevServiceId);

    if (serviceId !== prevServiceId) {
      latestRequestId++;
      if (activeAbortController) {
        try {
          activeAbortController.abort();
        }
        catch {
          // ignore
        }
        activeAbortController = null;
      }
      activeEstimatePromise = null;

      set((state) => {
        const fallbackPreviousName = !isSwitchingService && state.serviceName !== 'Dịch vụ tiện ích'
          ? state.serviceName
          : undefined;
        return {
          serviceId,
          localDraftId: state.localDraftId ?? (serviceId ? randomUUID() : null),
          serviceName: resolveServiceName(
            serviceId,
            serviceName || fallbackPreviousName,
          ),
          categoryId:
            meta?.categoryId !== undefined
              ? (meta.categoryId ?? '')
              : (isSwitchingService ? '' : state.categoryId),
          categoryName:
            meta?.categoryName !== undefined
              ? (meta.categoryName ?? '')
              : (isSwitchingService ? '' : state.categoryName),
          serviceSuggestionGroups:
            meta?.serviceSuggestionGroups !== undefined
              ? (meta.serviceSuggestionGroups ?? null)
              : (isSwitchingService ? null : state.serviceSuggestionGroups),
          categorySuggestionGroups:
            meta?.categorySuggestionGroups !== undefined
              ? (meta.categorySuggestionGroups ?? null)
              : (isSwitchingService ? null : state.categorySuggestionGroups),
          aiRefPriceMin: DEFAULT_MIN_PRICE,
          aiRefPriceMax: DEFAULT_MAX_PRICE,
          isEstimatingPrice: false,
          priceEstimateReason: null,
          isPriceConfirmed: false,
        };
      });
    }
    else {
      set(state => ({
        serviceId,
        serviceName: resolveServiceName(
          serviceId,
          serviceName || (state.serviceName !== 'Dịch vụ tiện ích' ? state.serviceName : undefined),
        ),
        ...(meta?.categoryId !== undefined ? { categoryId: meta.categoryId ?? '' } : {}),
        ...(meta?.categoryName !== undefined ? { categoryName: meta.categoryName ?? '' } : {}),
        ...(meta?.serviceSuggestionGroups !== undefined
          ? { serviceSuggestionGroups: meta.serviceSuggestionGroups ?? null }
          : {}),
        ...(meta?.categorySuggestionGroups !== undefined
          ? { categorySuggestionGroups: meta.categorySuggestionGroups ?? null }
          : {}),
      }));
    }
  },

  startBookingForService: (serviceId, serviceName, meta) => {
    const state = get();
    const shouldReset = Boolean(
      state.createdRequestId
      || (state.serviceId && serviceId && serviceId !== state.serviceId),
    );
    if (shouldReset) {
      get().resetDraft();
    }
    get().setService(serviceId, serviceName, meta);
  },

  setSuggestionMetadata: meta =>
    set(state => ({
      categoryId: meta.categoryId !== undefined ? (meta.categoryId ?? '') : state.categoryId,
      categoryName: meta.categoryName !== undefined ? (meta.categoryName ?? '') : state.categoryName,
      serviceSuggestionGroups:
        meta.serviceSuggestionGroups !== undefined
          ? (meta.serviceSuggestionGroups ?? null)
          : state.serviceSuggestionGroups,
      categorySuggestionGroups:
        meta.categorySuggestionGroups !== undefined
          ? (meta.categorySuggestionGroups ?? null)
          : state.categorySuggestionGroups,
    })),

  setDescription: (description) => {
    const prevDescription = get().description;
    const normalizedNew = description.trim();
    const normalizedPrev = prevDescription.trim();

    if (normalizedNew === normalizedPrev) {
      set({ description });
      return;
    }

    latestRequestId++;
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      }
      catch {
        // ignore
      }
      activeAbortController = null;
    }
    activeEstimatePromise = null;

    set({
      description,
      aiRefPriceMin: DEFAULT_MIN_PRICE,
      aiRefPriceMax: DEFAULT_MAX_PRICE,
      isEstimatingPrice: false,
      priceEstimateReason: null,
      isPriceConfirmed: false,
    });
  },

  setAddress: (addressText, latitude, longitude) =>
    set({
      addressText,
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      addressVerified: Boolean(addressText.trim()) && latitude !== undefined && longitude !== undefined,
    }),

  setScheduledAt: scheduledAt => set({ scheduledAt }),

  addMediaUrl: url =>
    set(state => ({ mediaUrls: [...state.mediaUrls, url] })),

  removeMediaUrl: (url, photoId) =>
    set(state => ({
      mediaUrls: photoId
        ? state.mediaUrls.filter((_, index) => index !== state.mediaUrls.indexOf(url))
        : state.mediaUrls.filter(item => item !== url),
      photos: state.photos.filter(photo => photoId
        ? photo.id !== photoId
        : photo.remoteUrl !== url && getBookingPhotoFile(photo)?.uri !== url),
    })),

  replaceMediaUrl: (oldUrl, newUrl) => {
    set(state => ({
      mediaUrls: state.mediaUrls.map(item => (item === oldUrl ? newUrl : item)),
      photos: state.photos.map(photo => getBookingPhotoFile(photo)?.uri === oldUrl
        ? bookingPhotoSchema.parse({ ...photo, remoteUrl: newUrl })
        : photo),
    }));
  },

  setSelectedWorker: (selectedWorkerId, agreedPrice = 300000) =>
    set({ selectedWorkerId, agreedPrice }),

  setCreatedRequestId: createdRequestId => set({ createdRequestId }),

  setIsPriceConfirmed: isPriceConfirmed => set({ isPriceConfirmed }),

  setLastSyncedDraftSnapshot: lastSyncedDraftSnapshot => set({ lastSyncedDraftSnapshot }),

  acceptServerPrices: (min, max) => {
    latestRequestId++;
    activeAbortController?.abort();
    activeAbortController = null;
    activeEstimatePromise = null;
    set({
      aiRefPriceMin: min,
      aiRefPriceMax: max,
      isEstimatingPrice: false,
      priceEstimateReason: null,
    });
  },

  fetchEstimatedPrice: async (overrideServiceId?: string, overrideDescription?: string) => {
    const currentServiceId = overrideServiceId ?? get().serviceId;
    const currentDescription = overrideDescription ?? get().description;
    if (!currentServiceId) {
      return;
    }

    if (activeAbortController) {
      try {
        activeAbortController.abort();
      }
      catch {
        // ignore
      }
    }
    const controller = new AbortController();
    activeAbortController = controller;

    const thisDraftToken = currentDraftToken;
    const thisRequestId = ++latestRequestId;
    const thisServiceId = currentServiceId;
    const thisDescription = currentDescription.trim();

    set({ isEstimatingPrice: true });

    const promise = (async () => {
      try {
        const res = await OrdersApi.estimatePrice(
          {
            serviceId: currentServiceId,
            description: currentDescription,
          },
          { signal: controller.signal },
        );

        if (thisDraftToken !== currentDraftToken || thisRequestId !== latestRequestId) {
          return;
        }

        const currentState = get();
        if (
          (currentState.serviceId && currentState.serviceId !== thisServiceId)
          || (currentState.description && currentState.description.trim() !== thisDescription)
        ) {
          return;
        }

        if (res?.data && typeof res.data.aiRefPriceMin === 'number' && typeof res.data.aiRefPriceMax === 'number') {
          set({
            aiRefPriceMin: res.data.aiRefPriceMin,
            aiRefPriceMax: res.data.aiRefPriceMax,
            priceEstimateReason: res.data.matchedReason || null,
          });
        }
      }
      catch {
        // Keep the current reference range when estimation is unavailable.
      }
      finally {
        if (thisDraftToken === currentDraftToken && thisRequestId === latestRequestId) {
          set({ isEstimatingPrice: false });
          activeEstimatePromise = null;
        }
      }
    })();

    activeEstimatePromise = promise;
    return promise;
  },

  waitForEstimate: async () => {
    if (activeEstimatePromise) {
      try {
        await activeEstimatePromise;
      }
      catch {
        // ignore
      }
    }
  },

  resetDraft: (publishedBooking = get().publishedBooking) => {
    currentDraftToken++;
    bookingDraftController.abort();
    bookingDraftController = new AbortController();
    latestRequestId++;
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      }
      catch {
        // ignore
      }
      activeAbortController = null;
    }
    activeEstimatePromise = null;

    set({ ...newDraft(), publishedBooking });
  },
}));

let storage: Awaited<ReturnType<typeof openBookingStorage>>;
let storageOwner: string | null = null;
let scopeVersion = 0;
let lastSaved: string | undefined;

export function getBookingDraftScope() {
  return scopeVersion;
}

export function getBookingDraftSignal() {
  return bookingDraftController.signal;
}

export function getBookingPhotoFile(photo: BookingPhoto) {
  return storage ? bookingPhotoFile(storage.files, photo) : undefined;
}

export function attachBookingPhoto(uri: string) {
  const { photos, localDraftId, mediaUrls } = useBookingDraftStore.getState();
  if (!storage || !localDraftId || photos.length >= 5) {
    throw new Error('Booking draft storage is unavailable.');
  }
  const source = new File(uri);
  const id = randomUUID();
  const extension = source.extension.toLowerCase();
  const photo = bookingPhotoSchema.parse({ id, fileName: id + extension });
  const destination = bookingPhotoFile(storage.files, photo);
  const maxPhotoSize = 10 * 1024 * 1024;
  if (!source.exists || source.size <= 0 || source.size > maxPhotoSize) {
    throw new Error('Invalid booking photo size.');
  }
  try {
    source.copy(destination);
  }
  catch (error) {
    try {
      if (destination.exists) {
        destination.delete();
      }
    }
    catch {
      // Opening the draft prunes files without a saved reference.
    }
    throw error;
  }
  useBookingDraftStore.setState({ photos: [...photos, photo], mediaUrls: [...mediaUrls, destination.uri] });
  return { ...photo, uri: destination.uri };
}

export function flushBookingDraft() {
  if (!storage) {
    return false;
  }
  const {
    localDraftId,
    serviceId,
    serviceName,
    categoryId,
    categoryName,
    serviceSuggestionGroups,
    categorySuggestionGroups,
    description,
    addressText,
    addressVerified,
    latitude,
    longitude,
    scheduledAt,
    photos,
    createdRequestId,
    lastSyncedDraftSnapshot,
    createUncertain,
    publishPending,
    publishedBooking,
  } = useBookingDraftStore.getState();
  const draft = localDraftId
    ? {
        localDraftId,
        serviceId,
        serviceName,
        categoryId,
        categoryName,
        serviceSuggestionGroups,
        categorySuggestionGroups,
        description,
        addressText,
        addressVerified,
        latitude,
        longitude,
        scheduledAt,
        photos,
        createdRequestId,
        lastSyncedDraftSnapshot,
        createUncertain,
        publishPending,
      }
    : null;
  const snapshot = JSON.stringify({ draft, publishedBooking });
  if (snapshot === lastSaved) {
    return true;
  }

  try {
    storage.write({ schemaVersion: 1, draft: draft ? { ...draft, updatedAt: Date.now() } : null, publishedBooking });
    lastSaved = snapshot;
  }
  catch {
    return false;
  }
  return true;
}

export function discardBookingDraft(publishedBooking?: BookingDraftState['publishedBooking']) {
  const previous = useBookingDraftStore.getState();
  previous.resetDraft(publishedBooking);
  if (previous.storageStatus === 'closed' || flushBookingDraft()) {
    return true;
  }
  useBookingDraftStore.setState({ ...previous, storageError: true });
  return false;
}

export function setBookingDraftAccount(userId: string | null, endedUserId?: string | null) {
  if (storageOwner === userId && !endedUserId) {
    return;
  }
  const version = ++scopeVersion;
  storageOwner = userId;
  storage = undefined;
  lastSaved = undefined;
  useBookingDraftStore.getState().resetDraft(null);
  useBookingDraftStore.setState({ storageStatus: userId ? 'opening' : 'closed', storageError: false });
  const removal = endedUserId ? removeBookingStorage(endedUserId) : undefined;
  if (!userId) {
    return removal;
  }

  const isCurrent = () => version === scopeVersion;
  void openBookingStorage(userId, isCurrent).then((opened) => {
    if (!opened || !isCurrent()) {
      return;
    }
    const saved = opened.read();
    const photos = saved?.draft?.photos ?? [];
    opened.prune(photos);
    useBookingDraftStore.setState({
      ...saved?.draft,
      publishedBooking: saved?.publishedBooking ?? null,
      mediaUrls: photos.map(photo => photo.remoteUrl ?? bookingPhotoFile(opened.files, photo).uri),
      storageStatus: 'ready',
    });
    storage = opened;
  }).catch(() => {
    if (isCurrent()) {
      useBookingDraftStore.setState({ storageStatus: 'error' });
    }
  });
  return removal;
}

useBookingDraftStore.subscribe((state, previous) => {
  if (!storage || state.storageError !== previous.storageError) {
    return;
  }
  const saved = flushBookingDraft();
  if (state.storageError === saved) {
    useBookingDraftStore.setState({ storageError: !saved });
  }
  if (saved && state.photos !== previous.photos) {
    try {
      storage.prune(state.photos);
    }
    catch {
      // Retry orphan cleanup when opening the draft again.
    }
  }
});
