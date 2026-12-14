import type { Order, ServiceRequest } from '../types/order.types';
import { waitFor } from '@testing-library/react-native';
import { useConnectivity } from '@/lib/network/connectivity';
import { saveOrderDetail, saveOrderPage, setOrderReadAccount, useOrderReadStore } from '../stores/order-read-store';
import { resetOrderTestSession } from './order-test-session';

jest.mock('expo-file-system', () => require('../../../../__mocks__/booking-draft-files'));

const signal = new AbortController().signal;
const readState = useOrderReadStore.getState;
const now = () => new Date().toISOString();

function order(id: string, status: Order['status'] = 'completed'): Order {
  return {
    id,
    status,
    orderCode: `ORD-${id}`,
    serviceId: 'srv-ac',
    customerUserId: 'cust-1',
    workerUserId: 'worker-1',
    serviceRequestId: 'req-01',
    bookingProposalId: 'prop-01',
    agreedPrice: '100000',
    agreedScope: 'Private description',
    addressText: 'Private address',
    paymentState: 'paid',
    createdAt: now(),
    evidences: [{ id: 'evidence-1', orderId: id, mediaType: 'image', mediaUrl: 'https://private.test/file', createdAt: now() }],
  };
}

afterEach(async () => {
  await resetOrderTestSession();
  useConnectivity.setState({ connected: undefined });
  jest.restoreAllMocks();
});

it('replaces only the refreshed page and restores a bounded, role-scoped snapshot without private fields', async () => {
  setOrderReadAccount('cust-1', 'customer');
  await waitFor(() => expect(readState().ready).toBe(true));
  const scope = readState().scope;
  const request: ServiceRequest = { id: 'same-id', requestCode: 'REQ-01', customerUserId: 'cust-1', status: 'expired', createdAt: now() };
  const saved = order('same-id');
  saveOrderPage(scope, signal, { kind: 'order', filter: 'completed', page: 1, items: [order('old')], lastPage: false });
  saveOrderPage(scope, signal, { kind: 'order', filter: 'completed', page: 2, items: [saved], lastPage: true });
  saveOrderPage(scope, signal, { kind: 'request', filter: 'cancelled,expired', page: 1, items: [request], lastPage: true });
  saveOrderPage(scope, signal, { kind: 'order', filter: 'completed', page: 1, items: [order('new')], lastPage: false });
  saveOrderDetail(scope, signal, {
    ...saved,
    statusHistory: [{ id: 'evt-1', orderId: saved.id, fromStatus: 'in_progress', toStatus: 'completed', reason: 'Private note', createdAt: now() }],
  });
  await waitFor(() => expect(readState().snapshot.rows).toHaveLength(3));

  setOrderReadAccount('cust-1', 'worker');
  await waitFor(() => expect(readState().ready).toBe(true));
  expect(readState().snapshot.rows).toHaveLength(0);
  setOrderReadAccount(null, null);
  setOrderReadAccount('cust-1', 'customer');
  await waitFor(() => expect(readState().ready).toBe(true));
  const restored = readState().snapshot.rows;
  expect(restored.map(row => `${row.kind}:${row.id}`)).toEqual(expect.arrayContaining(['order:new', 'order:same-id', 'request:same-id']));
  expect(restored).toHaveLength(3);
  expect(restored.find(row => row.kind === 'order' && row.id === saved.id)?.timeline?.events).toEqual([
    { id: 'evt-1', toStatus: 'completed', createdAt: expect.any(String) },
  ]);
  expect(JSON.stringify(restored)).not.toMatch(/Private|private.test|paymentState/);

  const current = readState().scope;
  const old = { ...order('older-than-30-days'), createdAt: new Date(Date.now() - 31 * 86400000).toISOString() };
  saveOrderPage(current, signal, {
    kind: 'order',
    filter: 'completed',
    page: 1,
    items: [old, ...Array.from({ length: 31 }, (_, index) => order(`recent-${index}`))],
    lastPage: true,
  });
  await waitFor(() => expect(readState().snapshot.rows).toHaveLength(30));
  expect(readState().snapshot.rows.some(row => row.id === old.id)).toBe(false);

  saveOrderDetail(current, signal, order('late'));
  await setOrderReadAccount(null, null, 'cust-1');
  setOrderReadAccount('cust-1', 'customer');
  await waitFor(() => expect(readState().ready).toBe(true));
  expect(readState().snapshot.rows).toHaveLength(0);
});
