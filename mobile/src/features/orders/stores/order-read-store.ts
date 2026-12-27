import type { Order, OrderStatusHistoryItem, ServiceRequest } from '../types/order.types';
import { z } from 'zod';
import { create } from 'zustand';
import { resolveServiceName } from '@/constants/services';
import { getSavedCatalog } from '@/features/catalog/catalog-repository';
import { openPrivateAccountStorage, removePrivateAccountStorage } from '@/lib/private-account-storage';

export type OrderReadRole = 'customer' | 'worker';
type Scope = { userId: string; role: OrderReadRole; version: number };
export type OrderPageScope = { kind: 'order' | 'request'; filter: string; page: number; search?: string };
const MAX_ORDERS = 30;
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const MAX_TIMELINE_EVENTS = 50;
const orderStatus = z.enum(['created', 'confirmed', 'in_progress', 'awaiting_customer_confirmation', 'completed', 'cancelled', 'disputed']);
const requestStatus = z.enum(['open_for_bidding', 'bidding_closed', 'converted_to_order', 'cancelled', 'expired']);
const eventSchema = z.object({ id: z.string(), toStatus: orderStatus, createdAt: z.iso.datetime({ offset: true }) });
const rowSchema = z.object({
  kind: z.enum(['order', 'request']),
  id: z.string().min(1),
  code: z.string().max(100),
  title: z.string().max(200),
  status: z.union([orderStatus, requestStatus]),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }).nullish(),
  scheduledAt: z.iso.datetime({ offset: true }).nullish(),
  completedAt: z.iso.datetime({ offset: true }).nullish(),
  cancelledAt: z.iso.datetime({ offset: true }).nullish(),
  price: z.number().nonnegative().optional(),
  fetchedAt: z.number(),
  detailAt: z.number().optional(),
  timeline: z.object({ events: eventSchema.array().max(MAX_TIMELINE_EVENTS), fetchedAt: z.number() }).optional(),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  rows: rowSchema.array().max(MAX_ORDERS),
  pages: z.record(z.string(), z.object({ keys: z.string().array().max(MAX_ORDERS), fetchedAt: z.number() })),
});

export type OrderReadRow = z.infer<typeof rowSchema>;
export type OrderReadSnapshot = z.infer<typeof snapshotSchema>;
const empty: OrderReadSnapshot = { schemaVersion: 1, rows: [], pages: {} };
const keyOf = (row: Pick<OrderReadRow, 'kind' | 'id'>) => `${row.kind}:${row.id}`;
export const isClosedOrder = (row: OrderReadRow) => ['completed', 'cancelled', 'expired'].includes(row.status);

export const useOrderReadStore = create<{
  scope: Scope | null;
  snapshot: OrderReadSnapshot;
  ready: boolean;
}>(() => ({ scope: null, snapshot: empty, ready: false }));

let version = 0;
let storage: NonNullable<Awaited<ReturnType<typeof openPrivateAccountStorage>>>['storage'] | undefined;
let opening: Promise<void> | undefined;

function activityTime(row: OrderReadRow) {
  return Date.parse(row.completedAt ?? row.cancelledAt ?? row.updatedAt ?? row.createdAt);
}

export function isCurrentOrderReadPage(page: { fetchedAt: number }, now = Date.now()) {
  return now - page.fetchedAt < MAX_AGE;
}

export function isCurrentOrderReadRow(row: OrderReadRow, now = Date.now()) {
  return now - (isClosedOrder(row) ? activityTime(row) : row.fetchedAt) < MAX_AGE;
}

function prune(snapshot: OrderReadSnapshot, now = Date.now()): OrderReadSnapshot {
  const pages = Object.entries(snapshot.pages).filter(([, page]) => isCurrentOrderReadPage(page, now));
  const listed = new Set(pages.flatMap(([, page]) => page.keys));
  const rows = snapshot.rows
    .filter(row => isCurrentOrderReadRow(row, now) && (row.detailAt || listed.has(keyOf(row))))
    .sort((a, b) => activityTime(b) - activityTime(a))
    .slice(0, MAX_ORDERS);
  const kept = new Set(rows.map(keyOf));
  return {
    ...snapshot,
    rows,
    pages: Object.fromEntries(pages.flatMap(([pageKey, page]) => {
      const keys = page.keys.filter(key => kept.has(key));
      return keys.length || pageKey.endsWith(':1') ? [[pageKey, { ...page, keys }]] : [];
    })),
  };
}

export function setOrderReadAccount(userId: string | null, role: OrderReadRole | null, endedUserId?: string | null) {
  const current = useOrderReadStore.getState().scope;
  if (!endedUserId && (current?.userId ?? null) === userId && (current?.role ?? null) === role) {
    return;
  }
  const scope = userId && role ? { userId, role, version: ++version } : null;
  storage = undefined;
  opening = undefined;
  useOrderReadStore.setState({ scope, snapshot: empty, ready: false });
  const removal = endedUserId ? removePrivateAccountStorage('orders', endedUserId) : undefined;
  if (scope) {
    const isCurrent = () => useOrderReadStore.getState().scope === scope;
    opening = openPrivateAccountStorage('orders', scope.userId, isCurrent).then((opened) => {
      if (!opened || !isCurrent()) {
        return;
      }
      storage = opened.storage;
      const raw = storage.getString(scope.role);
      const snapshot = raw ? snapshotSchema.safeParse(JSON.parse(raw)).data : undefined;
      const retained = prune(snapshot ?? empty);
      if (raw && JSON.stringify(retained) !== raw) {
        storage.set(scope.role, JSON.stringify(retained));
      }
      useOrderReadStore.setState({ snapshot: retained, ready: true });
    }).catch(() => {
      if (isCurrent()) {
        useOrderReadStore.setState({ ready: true });
      }
    });
  }
  return removal;
}

function update(scope: Scope | null, signal: AbortSignal, replace: (snapshot: OrderReadSnapshot) => OrderReadSnapshot) {
  if (!scope) {
    return;
  }
  void Promise.resolve(opening).then(() => {
    const state = useOrderReadStore.getState();
    if (state.scope !== scope || signal.aborted || !storage) {
      return;
    }
    const snapshot = prune(replace(state.snapshot));
    storage.set(scope.role, JSON.stringify(snapshot));
    useOrderReadStore.setState({ snapshot });
  }).catch(() => {});
}

function readRow(kind: 'order' | 'request', item: Order | ServiceRequest, now: number) {
  const order = kind === 'order' ? item as Order : undefined;
  const request = kind === 'request' ? item as ServiceRequest : undefined;
  const price = order?.agreedPrice;
  const name = request?.service?.name ?? request?.serviceName
    ?? getSavedCatalog()?.services.find(service => service.id === item.serviceId)?.name;
  return rowSchema.safeParse({
    kind,
    id: item.id,
    code: (order?.orderCode || request?.requestCode || item.id).slice(0, 100),
    title: resolveServiceName(item.serviceId, name).slice(0, 200),
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    scheduledAt: item.scheduledAt,
    completedAt: order?.completedAt,
    cancelledAt: item.cancelledAt,
    price: price != null && price !== '' && Number.isFinite(Number(price)) ? Number(price) : undefined,
    fetchedAt: now,
  }).data;
}

function mergeRow(rows: Map<string, OrderReadRow>, row: OrderReadRow) {
  const key = keyOf(row);
  const previous = rows.get(key);
  if (!previous || activityTime(row) >= activityTime(previous)) {
    rows.set(key, { ...previous, ...row });
  }
}

export function saveOrderPage(
  scope: Scope | null,
  signal: AbortSignal,
  { kind, filter, page, search, items, lastPage }: OrderPageScope & {
    items: (Order | ServiceRequest)[];
    lastPage: boolean;
  },
) {
  const fetchedAt = Date.now();
  const loaded = items.flatMap((item) => {
    if (!item || typeof item.id !== 'string' || item.status === 'draft') {
      return [];
    }
    const owner = kind === 'request' || scope?.role === 'customer'
      ? item.customerUserId
      : (item as Order).workerUserId;
    const row = owner === scope?.userId && scope ? readRow(kind, item, fetchedAt) : undefined;
    return row ? [row] : [];
  });
  update(scope, signal, (snapshot) => {
    const rows = new Map(snapshot.rows.map(row => [keyOf(row), row]));
    loaded.forEach(row => mergeRow(rows, row));
    const pages = { ...snapshot.pages };
    const prefix = `${kind}:${search ? 'search' : filter}:`;
    const pageKey = `${prefix}${search ? 1 : page}`;
    if (!search && lastPage) {
      for (const key of Object.keys(pages)) {
        if (key.startsWith(prefix) && Number(key.slice(prefix.length)) > page) {
          delete pages[key];
        }
      }
    }
    const keys = loaded.map(keyOf);
    pages[pageKey] = {
      keys: search ? [...new Set([...keys, ...(pages[pageKey]?.keys ?? [])])] : keys,
      fetchedAt,
    };
    return { ...snapshot, rows: [...rows.values()], pages };
  });
}

function safeTimeline(events: OrderStatusHistoryItem[]) {
  return {
    events: events.flatMap((event) => {
      const parsed = eventSchema.safeParse(event);
      return parsed.success ? [parsed.data] : [];
    }).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).slice(-MAX_TIMELINE_EVENTS),
    fetchedAt: Date.now(),
  };
}

export function saveOrderDetail(scope: Scope | null, signal: AbortSignal, order: Order) {
  if (!scope || (scope.role === 'customer' ? order.customerUserId : order.workerUserId) !== scope.userId) {
    return;
  }
  const row = readRow('order', order, Date.now());
  if (!row) {
    return;
  }
  update(scope, signal, (snapshot) => {
    const rows = new Map(snapshot.rows.map(item => [keyOf(item), item]));
    mergeRow(rows, {
      ...row,
      detailAt: row.fetchedAt,
      ...(Array.isArray(order.statusHistory) ? { timeline: safeTimeline(order.statusHistory) } : {}),
    });
    return { ...snapshot, rows: [...rows.values()] };
  });
}

export function saveOrderTimeline(scope: Scope | null, signal: AbortSignal, { id, events }: { id: string; events: OrderStatusHistoryItem[] }) {
  update(scope, signal, snapshot => ({
    ...snapshot,
    rows: snapshot.rows.map(row => row.kind === 'order' && row.id === id ? { ...row, timeline: safeTimeline(events) } : row),
  }));
}

export function evictOrderRead(scope: Scope | null, signal: AbortSignal, id: string) {
  update(scope, signal, snapshot => ({ ...snapshot, rows: snapshot.rows.filter(row => row.kind !== 'order' || row.id !== id) }));
}
