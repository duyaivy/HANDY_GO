import type { BookingProposal, Order, ServiceRequest } from '../types/order.types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as React from 'react';
import { useConnectivity } from '@/lib/network/connectivity';
import { fireEvent, render, screen } from '@/lib/test-utils';
import { ApiError } from '@/services/api/api-error';
import { OrdersApi } from '../api/orders.api';
import { SavedOrderList } from '../components/saved-order-read';
import { useCustomerOrderHistory } from '../hooks/use-customer-order-history';
import { useCustomerOrderDetail } from '../hooks/use-customer-orders';
import { useWorkerJobDetail } from '../hooks/use-worker-jobs';
import { saveOrderDetail, saveOrderPage, setOrderReadAccount, useOrderReadStore } from '../stores/order-read-store';
import { WorkerJobsScreen } from '../worker/screens/worker-jobs-screen';
import { resetOrderTestSession, setOrderTestSession } from './order-test-session';

jest.mock('expo-file-system', () => require('../../../../__mocks__/booking-draft-files'));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));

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

function response<T>(data: T) {
  return { data, statusCode: 200, message: 'OK' };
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

it('falls back on Wi-Fi timeout and airplane mode, blocks offline cancellation, and evicts a revoked order', async () => {
  setOrderTestSession();
  useConnectivity.setState({ connected: true });
  const saved = order('one', 'confirmed');
  const getOrderDetail = jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue(response(saved));
  const history = jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue(response([
    { id: 'confirmed', orderId: saved.id, fromStatus: 'created', toStatus: 'confirmed', createdAt: now() },
  ]));
  jest.spyOn(OrdersApi, 'getWorkerProfile').mockRejectedValue(new Error('Fixture has no worker profile'));
  jest.spyOn(OrdersApi, 'getCandidates').mockResolvedValue(response({ requestId: saved.serviceRequestId, requestStatus: 'converted_to_order' }));
  jest.spyOn(OrdersApi, 'getRequestBids').mockResolvedValue(response([]));
  const cancel = jest.spyOn(OrdersApi, 'cancelOrder');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { result, unmount } = renderHook(() => useCustomerOrderDetail(saved.id), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });

  await waitFor(() => expect(result.current.statusHistory).toHaveLength(1));
  await waitFor(() => expect(readState().snapshot.rows[0]?.timeline?.events).toHaveLength(1));
  getOrderDetail.mockRejectedValue(new ApiError('TIMEOUT_ERROR', 'API timeout'));
  await act(async () => {
    await result.current.refetch();
  });
  expect(result.current.savedDetail?.row?.status).toBe('confirmed');

  act(() => useConnectivity.setState({ connected: false }));
  await act(async () => {
    await expect(result.current.cancelOrder(undefined)).rejects.toThrow('Kết nối lại');
  });
  expect(cancel).not.toHaveBeenCalled();

  getOrderDetail.mockResolvedValue(response({ ...saved, status: 'in_progress' }));
  act(() => useConnectivity.setState({ connected: true }));
  await waitFor(() => expect(result.current.order?.status).toBe('in_progress'));
  expect(history).toHaveBeenCalled();

  getOrderDetail.mockRejectedValue(new ApiError('AUTH_ERROR', 'Access removed', { statusCode: 403 }));
  await act(async () => {
    await result.current.refetch();
  });
  await waitFor(() => expect(readState().snapshot.rows).toHaveLength(0));
  expect(result.current.savedDetail?.denied).toBe(true);
  expect(result.current.savedDetail?.row).toBeUndefined();
  unmount();
  client.clear();
});

it('drops an order page response that arrives after the account changes', async () => {
  setOrderTestSession();
  const page = response([order('previous-user')]);
  let finish!: (value: typeof page) => void;
  const getOrders = jest.spyOn(OrdersApi, 'getMyOrders')
    .mockImplementationOnce(() => new Promise<typeof page>((resolve) => { finish = resolve; }))
    .mockResolvedValue(response([]));
  jest.spyOn(OrdersApi, 'getMyRequests').mockResolvedValue(response([]));
  jest.spyOn(OrdersApi, 'getOrderSummary').mockResolvedValue(response({ completedCount: 0, cancelledCount: 0, totalCompletedAmount: 0 }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { result, unmount } = renderHook(() => useCustomerOrderHistory(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(getOrders).toHaveBeenCalledTimes(1));

  await act(async () => {
    setOrderTestSession('Customer', 'other-customer');
    finish(page);
  });
  await waitFor(() => expect(getOrders).toHaveBeenCalledTimes(2));
  expect(result.current.orders).toHaveLength(0);
  expect(readState().snapshot.rows).toHaveLength(0);
  unmount();
  client.clear();
});

it('keeps proposals actionable when worker orders time out and uses saved data in the orders tab', async () => {
  setOrderTestSession('Worker');
  await waitFor(() => expect(readState().ready).toBe(true));
  saveOrderPage(readState().scope, signal, {
    kind: 'order',
    filter: 'created,confirmed,in_progress,awaiting_customer_confirmation,disputed',
    page: 1,
    items: [order('saved-job', 'in_progress')],
    lastPage: true,
  });
  const proposal: BookingProposal = {
    id: 'live-proposal',
    serviceRequestId: 'req-01',
    customerUserId: 'cust-1',
    workerUserId: 'worker-1',
    revisionNo: 1,
    selectionSource: 'bid',
    agreedPrice: '100000',
    agreedScope: 'Lời mời sửa máy lạnh',
    status: 'proposed',
    createdAt: now(),
    expiresAt: now(),
  };
  const getOrders = jest.spyOn(OrdersApi, 'getMyOrders').mockRejectedValue(new ApiError('TIMEOUT_ERROR', 'Timed out'));
  jest.spyOn(OrdersApi, 'getMyWorkerProposals').mockResolvedValue(response([proposal]));
  jest.spyOn(OrdersApi, 'getProposalDetail').mockResolvedValue(response(proposal));
  const accept = jest.spyOn(OrdersApi, 'acceptProposal').mockResolvedValue(response(order('accepted-job', 'created')));

  render(<WorkerJobsScreen />);
  const button = await screen.findByTestId('accept-job-btn');
  expect(getOrders).toHaveBeenCalled();
  expect(button).toBeEnabled();
  expect(screen.queryByText(/ORD-saved-job/)).toBeNull();
  fireEvent.press(button);
  await waitFor(() => expect(accept).toHaveBeenCalledWith(proposal.id));
  fireEvent.press(screen.getByTestId('worker-jobs-tab-active'));
  expect(await screen.findByText(/ORD-saved-job/)).toBeOnTheScreen();
  fireEvent.press(screen.getByTestId('worker-jobs-tab-proposals'));
  expect(screen.getByTestId('accept-job-btn')).toBeOnTheScreen();
});

it('filters saved history locally by accent-insensitive service name or order code', async () => {
  setOrderTestSession();
  await waitFor(() => expect(readState().ready).toBe(true));
  saveOrderPage(readState().scope, signal, {
    kind: 'order',
    filter: 'completed,cancelled',
    page: 1,
    items: [order('searchable'), { ...order('cancelled', 'cancelled'), serviceId: 'srv-electric' }],
    lastPage: true,
  });
  await waitFor(() => expect(readState().snapshot.rows).toHaveLength(2));
  render(
    <SavedOrderList
      role="customer"
      history
      opening={false}
      canRefresh={false}
      reconnect={async () => {}}
      refetch={async () => {}}
      snapshot={readState().snapshot}
    />,
  );
  const input = screen.getByLabelText('Tìm trong dữ liệu đã lưu');
  fireEvent.changeText(input, 'sua may lanh');
  expect(screen.getByText('Sửa máy lạnh')).toBeOnTheScreen();
  expect(screen.queryByText('Thợ sửa điện')).toBeNull();
  fireEvent.changeText(input, 'ord-cancelled');
  expect(screen.getByText('Thợ sửa điện')).toBeOnTheScreen();
  fireEvent.press(screen.getByText('Hoàn tất'));
  expect(screen.getByText('Không có kết quả phù hợp trong dữ liệu đã lưu.')).toBeOnTheScreen();
});

it('reconnects an inspection order, rejects a stale pre-report cancellation and never caches inspection media or money', async () => {
  setOrderTestSession();
  useConnectivity.setState({ connected: true });
  const saved: Order = {
    ...order('inspection', 'confirmed'),
    inspectionPolicyVersion: 'inspection-v1',
    inspectionFeeSnapshot: '50000',
    updatedAt: '2026-12-24T00:00:00Z',
    canStartRepair: false,
  };
  const report = {
    reportId: 'report-current',
    actualCondition: 'Private inspection report',
    recommendation: 'retain_price' as const,
    submittedAt: now(),
    decisionDeadlineAt: '2099-12-24T00:30:00Z',
    decision: null,
    decisionId: null,
    decidedAt: null,
    extraCostId: null,
    photos: [{ id: 'p', mediaUrl: 'https://private.test/inspection-image' }],
  };
  const refreshed = { ...saved, inspection: report };
  const get = jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue(response(saved));
  const cancel = jest.spyOn(OrdersApi, 'cancelOrder').mockResolvedValue(response({ ...refreshed, status: 'cancelled' }));
  jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue(response([]));
  jest.spyOn(OrdersApi, 'getWorkerProfile').mockRejectedValue(new Error('No worker fixture'));
  jest.spyOn(OrdersApi, 'getCandidates').mockResolvedValue(response({ requestId: saved.serviceRequestId, requestStatus: 'converted_to_order' }));
  jest.spyOn(OrdersApi, 'getRequestBids').mockResolvedValue(response([]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { result, unmount } = renderHook(() => useCustomerOrderDetail(saved.id), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.order?.id).toBe(saved.id));
  // Another worker submitted the report without changing parent updatedAt.
  get.mockResolvedValue(response(refreshed));
  await act(async () => {
    await expect(result.current.cancelOrder('Stale cancel')).rejects.toThrow('Đơn đã thay đổi');
  });
  expect(cancel).not.toHaveBeenCalled();
  await waitFor(() => expect(result.current.order?.inspection?.reportId).toBe('report-current'));
  expect(JSON.stringify(readState().snapshot)).not.toMatch(/Private inspection report|inspection-image|inspectionFeeSnapshot|report-current/);
  act(() => useConnectivity.setState({ connected: false }));
  await act(async () => {
    await expect(result.current.cancelOrder({ reason: 'Offline cancellation', inspectionReportId: 'report-current' })).rejects.toThrow('Kết nối lại');
  });
  expect(cancel).not.toHaveBeenCalled();
  expect(result.current.savedDetail?.row?.id).toBe(saved.id);
  act(() => useConnectivity.setState({ connected: true }));
  await waitFor(() => expect(result.current.order?.inspection?.reportId).toBe('report-current'));
  await act(async () => {
    await result.current.cancelOrder({ reason: 'Explicit cancellation', inspectionReportId: 'report-current' });
  });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledWith(saved.id, 'Explicit cancellation', 'report-current');
  unmount();
  client.clear();
});

it('keeps worker start verification alive when realtime refreshes the screen query', async () => {
  setOrderTestSession('Worker');
  setOrderReadAccount('worker-1', 'worker');
  useConnectivity.setState({ connected: true });
  const saved = order('start-race', 'confirmed');
  const get = jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue(response(saved));
  jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue(response([]));
  const start = jest.spyOn(OrdersApi, 'startOrder').mockResolvedValue(response({ ...saved, status: 'in_progress' }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const { result, unmount } = renderHook(() => useWorkerJobDetail(saved.id), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.order?.id).toBe(saved.id));
  let finishVerification!: (value: { data: Order; statusCode: number; message: string }) => void;
  get.mockImplementationOnce(() => new Promise((resolve) => {
    finishVerification = resolve;
  }));
  const previousCalls = get.mock.calls.length;
  let action!: Promise<unknown>;
  act(() => {
    action = result.current.startOrder();
  });
  await waitFor(() => expect(get).toHaveBeenCalledTimes(previousCalls + 1));
  await act(async () => {
    await result.current.refetch();
  });
  await act(async () => {
    finishVerification(response(saved));
    await expect(action).resolves.toMatchObject({ status: 'in_progress' });
  });
  expect(start).toHaveBeenCalledTimes(1);
  unmount();
  client.clear();
});
