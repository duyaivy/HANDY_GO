import { useQuery } from '@tanstack/react-query';
import { KNOWN_SERVICES_BY_ID } from '@/constants/services';
import { CatalogApi } from '../api/catalog.api';
import { catalogSnapshotOptions } from '../catalog-repository';

export function useServiceDetail(id?: string | null, options: { enabled?: boolean } = {}) {
  const isEnabled = Boolean(id) && (options.enabled ?? !KNOWN_SERVICES_BY_ID[id ?? '']);
  const { data: snapshot } = useQuery({ ...catalogSnapshotOptions, enabled: false });
  const saved = isEnabled ? snapshot?.services.find(service => service.id === id) : undefined;

  // Orders can still refer to services that are absent from the active catalog.
  const remote = useQuery({
    queryKey: ['catalog', 'services', id ?? ''],
    queryFn: () => CatalogApi.getServiceById(id!),
    enabled: isEnabled && !saved,
    staleTime: 5 * 60 * 1000,
    select: response => response.data,
  });
  return { ...remote, data: saved ?? remote.data };
}
