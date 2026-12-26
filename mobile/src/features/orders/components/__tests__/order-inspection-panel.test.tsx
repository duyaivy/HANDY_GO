import type { Order } from '../../types/order.types';
import * as ImagePicker from 'expo-image-picker';
import { PaymentApi } from '@/features/wallet/api/payment.api';
import { fireEvent, render, screen, waitFor } from '@/lib/test-utils';
import { OrdersApi } from '../../api/orders.api';
import { OrderInspectionPanel } from '../order-inspection-panel';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'stable-id' }));

const order = {
  id: 'order',
  status: 'confirmed',
  paymentState: 'paid',
  inspectionPolicyVersion: 'inspection-v1',
  inspectionFeeSnapshot: '50000',
  canStartRepair: false,
} as Order;

const report = {
  reportId: 'report',
  submittedAt: '2026-12-24T00:00:00Z',
  decisionDeadlineAt: '2099-12-24T00:30:00Z',
  actualCondition: 'Hỏng máy bơm',
  recommendation: 'retain_price' as const,
  extraCostId: null,
  photos: [],
  decision: null,
  decisionId: null,
  decidedAt: null,
};

afterEach(() => jest.restoreAllMocks());

it('keeps legacy orders unchanged', () => {
  render(<OrderInspectionPanel order={{ ...order, inspectionPolicyVersion: null }} role="worker" onRefresh={jest.fn()} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.queryByTestId('inspection-panel')).toBeNull();
});

it('requires a verified upload and uses the same report ID when retrying', async () => {
  jest.spyOn(ImagePicker, 'launchImageLibraryAsync').mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///photo.jpg' }] } as any);
  jest.spyOn(OrdersApi, 'uploadImageDetailed').mockResolvedValueOnce({ url: 'https://example.com/photo.jpg' }).mockResolvedValueOnce({ url: 'https://example.com/photo.jpg', publicId: 'images/photo', uploadReceipt: 'a'.repeat(64) });
  const submit = jest.spyOn(OrdersApi, 'submitInspection').mockRejectedValueOnce(new Error('Mất mạng')).mockResolvedValueOnce({ statusCode: 201, message: 'OK', data: report });
  render(<OrderInspectionPanel order={order} role="worker" onRefresh={jest.fn().mockResolvedValue(undefined)} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  fireEvent.press(screen.getByRole('button', { name: 'Khảo sát tại nhà khách' }));
  fireEvent.press(screen.getByRole('checkbox'));
  fireEvent.changeText(screen.getByLabelText('Hiện trạng thực tế'), 'Hỏng máy bơm');
  fireEvent.press(screen.getByText('Thêm ảnh khảo sát (1–5)'));
  await screen.findByText('Ảnh chưa được xác minh. Vui lòng tải lại.');
  expect(screen.getByRole('button', { name: 'Gửi báo cáo khảo sát' })).toBeDisabled();
  fireEvent.press(screen.getByText('Thêm ảnh khảo sát (1–5)'));
  await screen.findByText('Xóa ảnh');
  fireEvent.press(screen.getByText('Gửi báo cáo khảo sát'));
  await screen.findByText('Mất mạng');
  fireEvent.press(screen.getByText('Gửi báo cáo khảo sát'));
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  expect(submit.mock.calls[0]).toEqual(submit.mock.calls[1]);
  expect(submit).toHaveBeenCalledWith('order', expect.objectContaining({ clientReportId: 'stable-id', photos: [{ publicId: 'images/photo', uploadReceipt: 'a'.repeat(64) }] }));
});

it('only offers original price acceptance for retain-price reports', async () => {
  const decide = jest.spyOn(OrdersApi, 'decideInspection').mockResolvedValue({ statusCode: 200, message: 'OK', data: report });
  render(<OrderInspectionPanel order={{ ...order, inspection: report }} role="customer" onRefresh={jest.fn().mockResolvedValue(undefined)} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Từ chối sửa chữa và hủy đơn' })).toBeDisabled();
  fireEvent.press(screen.getByText('Đồng ý giá ban đầu'));
  await waitFor(() => expect(decide).toHaveBeenCalledWith('order', { reportId: 'report', requestId: 'stable-id', decision: 'accept_original' }));
});

it('allows declining the original price only after explicit consent to the exact inspection fee', async () => {
  const decide = jest.spyOn(OrdersApi, 'decideInspection').mockResolvedValue({ statusCode: 200, message: 'OK', data: report });
  render(<OrderInspectionPanel order={{ ...order, inspection: report }} role="customer" onRefresh={jest.fn().mockResolvedValue(undefined)} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.getByRole('checkbox')).toHaveTextContent(/50\.000 đ/);
  fireEvent.press(screen.getByText('Từ chối sửa chữa và hủy đơn'));
  expect(decide).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('checkbox'));
  fireEvent.press(screen.getByText('Từ chối sửa chữa và hủy đơn'));
  await waitFor(() => expect(decide).toHaveBeenCalledWith('order', {
    reportId: 'report',
    requestId: 'stable-id',
    decision: 'reject_repair',
    inspectionPerformed: true,
  }));
});

it('waits for upfront payment before offering the worker a survey', () => {
  const { rerender } = render(<OrderInspectionPanel order={{ ...order, paymentState: 'unpaid' }} role="worker" onRefresh={jest.fn()} onDispute={jest.fn()} verifyCurrentOrder={jest.fn()} assertOnline={jest.fn()} />);
  expect(screen.getByText('Chờ khách hàng thanh toán trước khi thợ đến khảo sát.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Khảo sát tại nhà khách' })).toBeNull();
  rerender(<OrderInspectionPanel order={order} role="worker" onRefresh={jest.fn()} onDispute={jest.fn()} verifyCurrentOrder={jest.fn()} assertOnline={jest.fn()} />);
  fireEvent.press(screen.getByRole('button', { name: 'Khảo sát tại nhà khách' }));
  expect(screen.getByLabelText('Hiện trạng thực tế')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Gửi báo cáo khảo sát' })).toBeDisabled();
});

it('does not display a calculated refund while financial processing is pending', () => {
  render(<OrderInspectionPanel order={{ ...order, status: 'cancelled', inspectionFinancialStatus: 'pending' }} role="customer" onRefresh={jest.fn()} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.getByText(/Số tiền cuối cùng chưa được xác minh/)).toBeOnTheScreen();
  expect(screen.queryByText(/Hoàn tiền lần này:/)).toBeNull();
});

it('requires explicit confirmation for rejection and sends the valid inspection decision', async () => {
  const decide = jest.spyOn(OrdersApi, 'decideInspection').mockResolvedValue({ statusCode: 200, message: 'OK', data: report });
  const extraOrder: Order = {
    ...order,
    inspection: { ...report, recommendation: 'additional_cost', extraCostId: 'extra' },
    extraCosts: [{ id: 'extra', itemName: 'Máy bơm', reason: 'Cần thay', amount: '150000', status: 'pending_approval', paymentState: 'unpaid' }],
  };
  render(<OrderInspectionPanel order={extraOrder} role="customer" onRefresh={jest.fn().mockResolvedValue(undefined)} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.queryByText('Đồng ý giá ban đầu')).toBeNull();
  expect(screen.getByRole('button', { name: 'Từ chối sửa chữa và hủy đơn' })).toBeDisabled();
  fireEvent.press(screen.getByRole('checkbox'));
  fireEvent.press(screen.getByText('Từ chối sửa chữa và hủy đơn'));
  await waitFor(() => expect(decide).toHaveBeenCalledWith('order', { reportId: 'report', requestId: 'stable-id', decision: 'reject_repair', inspectionPerformed: true }));
});

it('only offers payment for the linked approved extra cost, and blocks rejection while pending', async () => {
  const pay = jest.spyOn(PaymentApi, 'payExtraCostWithPoints').mockResolvedValue({ statusCode: 200, message: 'OK', data: {} } as any);
  const extraOrder: Order = {
    ...order,
    inspection: { ...report, recommendation: 'additional_cost', extraCostId: 'extra', decision: 'accept_extra_cost' },
    extraCosts: [{ id: 'extra', itemName: 'Máy bơm', reason: 'Cần thay', amount: '150000', status: 'approved', paymentState: 'unpaid' }],
  };
  const refresh = jest.fn().mockResolvedValue(undefined);
  const { rerender } = render(<OrderInspectionPanel order={extraOrder} role="customer" paymentId="payment" onRefresh={refresh} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  fireEvent.press(screen.getByText('Thanh toán phát sinh 150.000 đ'));
  await waitFor(() => expect(pay).toHaveBeenCalledWith('payment', 'extra'));
  rerender(<OrderInspectionPanel order={{ ...extraOrder, extraCosts: [{ ...extraOrder.extraCosts![0], paymentState: 'pending' }] }} role="customer" paymentId="payment" onRefresh={refresh} onDispute={jest.fn()} verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)} assertOnline={jest.fn()} />);
  expect(screen.queryByText('Từ chối sửa chữa và hủy đơn')).toBeNull();
  expect(screen.queryByText('Thanh toán phát sinh 150.000 đ')).toBeNull();
});

it('blocks inspection decision on stale or offline order, never queues it', async () => {
  const decide = jest.spyOn(OrdersApi, 'decideInspection');
  const verify = jest.fn().mockRejectedValue(new Error('Đơn đã thay đổi. Vui lòng kiểm tra và xác nhận lại.'));
  render(<OrderInspectionPanel order={{ ...order, inspection: report }} role="customer" onRefresh={jest.fn().mockResolvedValue(undefined)} onDispute={jest.fn()} verifyCurrentOrder={verify} assertOnline={jest.fn()} />);
  fireEvent.press(screen.getByText('Đồng ý giá ban đầu'));
  expect(await screen.findByText('Đơn đã thay đổi. Vui lòng kiểm tra và xác nhận lại.')).toBeOnTheScreen();
  expect(decide).not.toHaveBeenCalled();
});

it('blocks linked extra payment if connection/account changes after fresh read', async () => {
  const pay = jest.spyOn(PaymentApi, 'payExtraCostWithPoints');
  const extraOrder: Order = {
    ...order,
    inspection: { ...report, recommendation: 'additional_cost', extraCostId: 'extra', decision: 'accept_extra_cost' },
    extraCosts: [{ id: 'extra', itemName: 'Máy bơm', reason: 'Cần thay', amount: '150000', status: 'approved', paymentState: 'unpaid' }],
  };
  render(
    <OrderInspectionPanel
      order={extraOrder}
      role="customer"
      paymentId="payment"
      onRefresh={jest.fn().mockResolvedValue(undefined)}
      onDispute={jest.fn()}
      verifyCurrentOrder={jest.fn().mockResolvedValue(undefined)}
      assertOnline={() => {
        throw new Error('Kết nối lại');
      }}
    />,
  );
  fireEvent.press(screen.getByText('Thanh toán phát sinh 150.000 đ'));
  expect(await screen.findByText('Kết nối lại')).toBeOnTheScreen();
  expect(pay).not.toHaveBeenCalled();
});
