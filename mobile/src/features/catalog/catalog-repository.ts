import type { QueryClient } from '@tanstack/react-query';
import type { PaginationMetaDto } from './types';
import { z } from 'zod';
import { resolveApiBaseUrl } from '@/services/api/api-client';
import { StorageService } from '@/services/storage/storage-service';
import { CatalogApi } from './api/catalog.api';

const SCHEMA_VERSION = 1;
const PAGE_SIZE = 100;
const FRESHNESS_MS = 24 * 60 * 60 * 1000;
const storageKey = `catalog:${encodeURIComponent(resolveApiBaseUrl().replace(/\/+$/, ''))}:v${SCHEMA_VERSION}`;

const suggestionGroups = z.array(z.object({
  key: z.string(),
  label: z.string(),
  descriptionPrefix: z.string().optional(),
  selectionMode: z.enum(['single', 'multiple']).optional(),
  options: z.array(z.string()),
})).nullish();

const itemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  isActive: z.boolean(),
  suggestionGroups,
  createdAt: z.string(),
  updatedAt: z.string(),
});

const categorySchema = itemSchema.extend({
  parentId: z.string().min(1).nullable(),
  imageUrl: z.string().nullable(),
});

const serviceSchema = itemSchema.extend({
  isActive: z.literal(true),
  categoryId: z.string().min(1),
  iconUrl: z.string().nullable(),
  category: categorySchema.pick({ id: true, name: true, imageUrl: true, suggestionGroups: true }),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  syncedAt: z.number().int().positive(),
  categories: z.array(categorySchema.extend({ isActive: z.literal(true) })),
  services: z.array(serviceSchema),
}).refine(({ categories, services }) => {
  const categoryIds = new Set(categories.map(category => category.id));
  return categoryIds.size === categories.length
    && new Set(services.map(service => service.id)).size === services.length
    && services.every(service => categoryIds.has(service.categoryId) && service.category.id === service.categoryId);
});

export type CatalogSnapshot = z.infer<typeof snapshotSchema>;

let savedCatalog: CatalogSnapshot | undefined;
let restored = false;

export function getSavedCatalog(): CatalogSnapshot | undefined {
  if (!restored) {
    restored = true;
    const result = snapshotSchema.safeParse(StorageService.getItem(storageKey));
    savedCatalog = result.data;
  }
  return savedCatalog;
}

type CatalogPage<T> = { data: { data: T[]; meta: PaginationMetaDto } };

async function loadAllPages<T extends { id: string }>(load: (page: number) => Promise<CatalogPage<T>>, signal: AbortSignal) {
  const items = new Map<string, T>();
  let total = 0;
  let totalPages = 1;

  for (let page = 1; page <= Math.max(1, totalPages); page++) {
    if (signal.aborted) {
      throw new Error('Catalog refresh canceled');
    }
    const response = await load(page);
    const rows = response?.data?.data;
    const meta = response?.data?.meta;
    if (!meta || !Array.isArray(rows) || meta.page !== page || meta.limit !== PAGE_SIZE
      || !Number.isSafeInteger(meta.total) || meta.total < 0
      || meta.totalPages !== Math.ceil(meta.total / PAGE_SIZE)
      || rows.length !== Math.min(PAGE_SIZE, Math.max(0, meta.total - (page - 1) * PAGE_SIZE))
      || (page > 1 && meta.total !== total)) {
      throw new Error('Catalog pagination changed during refresh');
    }
    total = meta.total;
    totalPages = meta.totalPages;
    for (const item of rows) {
      if (!item || typeof item.id !== 'string' || items.has(item.id)) {
        throw new Error('Invalid or duplicate catalog ID');
      }
      items.set(item.id, item);
    }
  }

  return [...items.values()];
}

export const catalogSnapshotKey = ['catalog', 'snapshot', storageKey] as const;

export const catalogSnapshotOptions = {
  queryKey: catalogSnapshotKey,
  initialData: getSavedCatalog,
  initialDataUpdatedAt: () => getSavedCatalog()?.syncedAt,
  gcTime: Infinity,
  retry: false,
  networkMode: 'always' as const,
  queryFn: async ({ signal }: { signal: AbortSignal }) => {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel);
    try {
      // Categories can be disabled independently of their children and services.
      const [categoryRows, serviceRows] = await Promise.all([
        loadAllPages(page => CatalogApi.getCategories({ limit: PAGE_SIZE, page }, controller.signal), controller.signal),
        loadAllPages(page => CatalogApi.getServices({ limit: PAGE_SIZE, isActive: true, page }, controller.signal), controller.signal),
      ]);
      const categories = categorySchema.array().parse(categoryRows);
      const services = serviceSchema.array().parse(serviceRows);
      const categoryIds = new Set(categories.map(category => category.id));
      if (categories.some(category => category.parentId && (category.parentId === category.id || !categoryIds.has(category.parentId)))
        || services.some(service => service.categoryId !== service.category.id || !categoryIds.has(service.categoryId))) {
        throw new Error('Invalid catalog category reference');
      }
      const activeCategories = categories.filter(category => category.isActive);
      const activeIds = new Set(activeCategories.map(category => category.id));
      const snapshot = snapshotSchema.parse({
        schemaVersion: SCHEMA_VERSION,
        syncedAt: Date.now(),
        categories: activeCategories,
        services: services.filter(service => activeIds.has(service.categoryId)),
      });
      if (signal.aborted) {
        throw new Error('Catalog refresh canceled');
      }
      StorageService.setItemOrThrow(storageKey, snapshot);
      savedCatalog = snapshot;
      return snapshot;
    }
    finally {
      cancel();
      signal.removeEventListener('abort', cancel);
    }
  },
};

export function refreshCatalog(client: QueryClient, force = false) {
  return client.fetchQuery({ ...catalogSnapshotOptions, staleTime: force ? 0 : FRESHNESS_MS });
}
