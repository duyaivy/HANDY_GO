import type { CategoryResponseDto, GetServicesParams, ServiceResponseDto } from '../types';
import { QueryClient } from '@tanstack/react-query';
import { storage } from '@/lib/storage';
import { CatalogApi } from '../api/catalog.api';
import { catalogSnapshotKey, getSavedCatalog, refreshCatalog } from '../catalog-repository';

const category: CategoryResponseDto = {
  id: 'cat-1',
  parentId: null,
  name: 'Điện lạnh',
  description: null,
  imageUrl: null,
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const service: ServiceResponseDto = {
  id: 'service-1',
  name: 'Điều hòa',
  description: null,
  iconUrl: null,
  isActive: true,
  categoryId: category.id,
  category: { id: category.id, name: category.name, imageUrl: null },
  createdAt: '',
  updatedAt: '',
  suggestionGroups: [{ key: 'issue', label: 'Tình trạng', options: ['Không lạnh'] }],
};

function response<T>(rows: T[], page = 1) {
  return {
    statusCode: 200,
    message: 'OK',
    data: {
      data: rows.slice((page - 1) * 100, page * 100),
      meta: { page, limit: 100, total: rows.length, totalPages: Math.ceil(rows.length / 100) },
    },
  };
}

const services = Array.from({ length: 201 }, (_, index) => ({
  ...service,
  id: `service-${index + 1}`,
}));
const client = new QueryClient();

let serviceRequest: jest.SpiedFunction<typeof CatalogApi.getServices>;

beforeEach(() => {
  jest.spyOn(CatalogApi, 'getCategories').mockResolvedValue(response([category]));
  serviceRequest = jest.spyOn(CatalogApi, 'getServices').mockImplementation(async ({ page } = {}) => response(services, page));
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

it('commits all pages in server order and shares the refresh between callers', async () => {
  const [first, second] = await Promise.all([refreshCatalog(client, true), refreshCatalog(client, true)]);
  expect(first).toBe(second);
  expect(first.services).toHaveLength(201);
  expect(first.services[200]).toEqual(services[200]);
  expect(serviceRequest.mock.calls.map(([params]) => params?.page)).toEqual([1, 2, 3]);
  expect(JSON.parse(storage.getString(catalogSnapshotKey[2])!)).toEqual(first);

  jest.isolateModules(() => {
    const coldRepository = require('../catalog-repository') as { getSavedCatalog: typeof getSavedCatalog };
    expect(coldRepository.getSavedCatalog()).toEqual(first);
  });

  await refreshCatalog(client);
  expect(serviceRequest).toHaveBeenCalledTimes(3);
});

it('ignores a saved snapshot with a dangling service reference', () => {
  const key = catalogSnapshotKey[2];
  const stored = storage.getString(key);
  storage.set(key, JSON.stringify({ schemaVersion: 1, syncedAt: 1, categories: [], services: [service] }));
  try {
    jest.isolateModules(() => {
      const coldRepository = require('../catalog-repository') as { getSavedCatalog: typeof getSavedCatalog };
      expect(coldRepository.getSavedCatalog()).toBeUndefined();
    });
  }
  finally {
    if (stored === undefined) {
      storage.remove(key);
    }
    else {
      storage.set(key, stored);
    }
  }
});

it('preserves the complete snapshot on a timeout on page two and on a disk write failure', async () => {
  const previous = await refreshCatalog(client, true);
  const persisted = storage.getString(catalogSnapshotKey[2]);
  serviceRequest.mockImplementation(async ({ page } = {}) => {
    if (page === 2) {
      throw new Error('Timeout');
    }
    return response(services, page);
  });

  await expect(refreshCatalog(client, true)).rejects.toThrow('Timeout');
  expect(client.getQueryData(catalogSnapshotKey)).toEqual(previous);
  expect(getSavedCatalog()?.syncedAt).toBe(previous.syncedAt);
  expect(storage.getString(catalogSnapshotKey[2])).toBe(persisted);

  serviceRequest.mockResolvedValue(response([]));
  jest.mocked(storage.set).mockImplementationOnce(() => {
    throw new Error('Storage unavailable');
  });
  await expect(refreshCatalog(client, true)).rejects.toThrow('Storage unavailable');
  expect(client.getQueryData(catalogSnapshotKey)).toEqual(previous);
  expect(getSavedCatalog()?.syncedAt).toBe(previous.syncedAt);
  expect(storage.getString(catalogSnapshotKey[2])).toBe(persisted);

  expect((await refreshCatalog(client, true)).services).toEqual([]);
});

it('rejects a missing category and accepts a disabled category with existing services', async () => {
  serviceRequest.mockResolvedValue(response([service]));
  jest.mocked(CatalogApi.getCategories).mockResolvedValueOnce(response([]));
  await expect(refreshCatalog(client, true)).rejects.toThrow('Invalid catalog category reference');

  jest.mocked(CatalogApi.getCategories).mockResolvedValueOnce(response([{ ...category, isActive: false }]));
  const snapshot = await refreshCatalog(client, true);
  expect(snapshot.categories).toEqual([]);
  expect(snapshot.services).toEqual([]);
});

it('ignores a canceled response that resolves after a newer refresh', async () => {
  let respondToOldRequest!: (value: ReturnType<typeof response<ServiceResponseDto>>) => void;
  serviceRequest.mockImplementationOnce((_params?: GetServicesParams) => new Promise((resolve) => {
    respondToOldRequest = resolve;
  })).mockResolvedValueOnce(response([]));

  const first = refreshCatalog(client, true);
  const canceled = first.catch(() => undefined);
  await client.cancelQueries({ queryKey: catalogSnapshotKey });
  await canceled;
  const newer = await refreshCatalog(client, true);
  respondToOldRequest(response([service]));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(getSavedCatalog()).toEqual(newer);
  expect(JSON.parse(storage.getString(catalogSnapshotKey[2])!)).toEqual(newer);
});
