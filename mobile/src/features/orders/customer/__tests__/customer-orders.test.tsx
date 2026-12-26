import * as ImagePicker from 'expo-image-picker';
import * as React from 'react';
import { Alert } from 'react-native';
import { resetOrderTestSession, setOrderTestSession } from '@/features/orders/__tests__/order-test-session';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@/lib/test-utils';
import { ReviewsApi } from '@/services/reviews/reviews-api';
import { useAuthStore } from '@/stores/use-auth-store';
import { mockBookingPhoto } from '../../../../../__mocks__/booking-draft-files';
import { OrdersApi } from '../../api/orders.api';
import { setBookingDraftAccount, useBookingDraftStore } from '../../stores/use-booking-draft-store';
import { CustomerBookingScreen } from '../screens/customer-booking-screen';
import { CustomerOrderCancelDialog } from '../screens/customer-order-cancel-dialog';
import { CustomerOrderDetailScreen } from '../screens/customer-order-detail-screen';

import { CustomerOrdersScreen } from '../screens/customer-orders-screen';

jest.mock('expo-file-system', () => require('../../../../../__mocks__/booking-draft-files'));

jest.mock('@/features/tracking', () => ({
  ...jest.requireActual('@/features/tracking'),
  useTrackingSummary: () => ({ data: undefined, isError: false, isLoading: false }),
  useTrackingEvents: () => ({ connectionStatus: 'disconnected' }),
}));

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
  })),
  useLocalSearchParams: jest.fn(() => ({ id: 'demo-001' })),
}));

beforeEach(() => {
  setOrderTestSession('Customer', 'cust-1');
  jest.spyOn(OrdersApi, 'getMyRequests').mockResolvedValue({ statusCode: 200, message: 'OK', data: [] });
  jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({ statusCode: 200, message: 'OK', data: [] });
  jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue({ statusCode: 200, message: 'OK', data: [] });
  jest.spyOn(OrdersApi, 'cancelOrder').mockResolvedValue({ statusCode: 200, message: 'OK', data: { status: 'cancelled' } } as any);
  jest.spyOn(ReviewsApi, 'getOrderReview').mockResolvedValue({ statusCode: 200, message: 'OK', data: null } as any);
});

afterEach(() => {
  cleanup();
  void resetOrderTestSession();
  useBookingDraftStore.getState().resetDraft();
  delete (globalThis as any).__USE_REAL_PHOTO_PICKER__;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('customerOrdersScreen and CustomerOrderDetailScreen', () => {
  it('renders CustomerOrdersScreen with title and placeholder text', () => {
    render(<CustomerOrdersScreen />);
    expect(screen.getByText('Hoạt động')).toBeOnTheScreen();
    expect(screen.getByTestId('orders-customer-screen')).toBeOnTheScreen();
    expect(screen.getByText('Chức năng đang được phát triển')).toBeOnTheScreen();
  });

  it('renders CustomerOrderDetailScreen displaying orderId passed as prop and placeholder text', () => {
    render(<CustomerOrderDetailScreen orderId="demo-001" />);
    expect(screen.getByText('Chi tiết đơn hàng')).toBeOnTheScreen();
    expect(screen.getByText('Mã đơn: #demo-001')).toBeOnTheScreen();
    expect(screen.getByText('Chức năng đang được phát triển')).toBeOnTheScreen();
  });

  it('navigates back when pressing back button in detail screen app bar', () => {
    render(<CustomerOrderDetailScreen orderId="demo-001" />);
    const backBtn = screen.getByTestId('app-bar-back-btn');
    fireEvent.press(backBtn);
    expect(mockBack).toHaveBeenCalled();
  });

  it('renders CustomerOrderDetailScreen with real worker info and filters invalid evidences', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: {
        id: 'ord-real-001',
        orderCode: 'ORD-REAL-001',
        serviceRequestId: 'req-01',
        customerUserId: 'cust-1',
        workerUserId: 'worker-uuid-456',
        workerName: 'Trần Văn Chuyên Nghiệp',
        worker: {
          fullName: 'Trần Văn Chuyên Nghiệp',
        },
        agreedPrice: 350000,
        agreedScope: 'Thay vòi nước bồn rửa bát',
        addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
        status: 'in_progress',
        paymentState: 'unpaid',
        evidences: [
          { id: 'ev-1', orderId: 'ord-real-001', mediaType: 'image', mediaUrl: 'https://example.com/photo1.jpg', createdAt: '2026-11-01T08:00:00Z' },
          { id: 'ev-2', orderId: 'ord-real-001', mediaType: 'image', mediaUrl: '', createdAt: '2026-11-01T08:00:00Z' },
          { id: 'ev-3', orderId: 'ord-real-001', mediaType: 'image', mediaUrl: 'undefined', createdAt: '2026-11-01T08:00:00Z' },
        ],
        createdAt: '2026-11-01T08:00:00Z',
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-real-001" />);

    await waitFor(() => {
      expect(screen.getByText('Chi tiết đơn hàng')).toBeOnTheScreen();
      expect(screen.getByText('Mã đơn: #ORD-REAL-001')).toBeOnTheScreen();
      expect(screen.getByText('Trần Văn Chuyên Nghiệp')).toBeOnTheScreen();
      expect(screen.getByText('Bằng chứng hoàn thành do Thợ nộp:')).toBeOnTheScreen();
    });

    const workerProfileBtn = screen.getByTestId('worker-profile-btn');
    fireEvent.press(workerProfileBtn);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/customer/workers/worker-uuid-456',
      params: {
        orderId: 'ord-real-001',
        requestId: 'req-01',
      },
    });
  });

  it('renders CustomerBookingScreen and handles photo attachment and next navigation', () => {
    useAuthStore.setState({ isAuthenticated: true });
    render(<CustomerBookingScreen serviceId="srv-01" />);

    expect(screen.getByText('Mô tả sự cố')).toBeOnTheScreen();
    expect(screen.getByTestId('customer-booking-screen')).toBeOnTheScreen();

    const addPhotoBtn = screen.getByTestId('booking-add-photo-btn');
    fireEvent.press(addPhotoBtn);

    const nextBtn = screen.getByTestId('booking-next-btn');
    fireEvent.press(nextBtn);
    expect(mockPush).toHaveBeenCalledWith('/customer/booking/select-address');
  });

  it('renders CustomerOrderCancelDialog and handles cancel dismissal and confirm action', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: { id: 'demo-001', customerUserId: 'cust-1', status: 'confirmed' },
    } as any);
    render(<CustomerOrderCancelDialog orderId="demo-001" />);

    expect(screen.getByText('Hủy đơn #demo-001')).toBeOnTheScreen();
    expect(screen.getByTestId('order-cancel-dialog')).toBeOnTheScreen();

    const confirmCancelBtn = screen.getByTestId('cancel-dialog-confirm-btn');
    fireEvent.press(confirmCancelBtn);
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Đã hủy đơn', expect.any(String), expect.any(Array)));

    const dismissBtn = screen.getByTestId('cancel-dialog-dismiss-btn');
    fireEvent.press(dismissBtn);
    expect(mockBack).toHaveBeenCalled();
  });

  it('handles switching between activity filter tabs without filter errors', () => {
    render(<CustomerOrdersScreen />);

    // Verify Disputed tab exists and Reorder tab is removed
    expect(screen.getByTestId('activity-filter-tab-disputed')).toBeOnTheScreen();
    expect(screen.queryByTestId('activity-filter-tab-reorder')).toBeNull();

    const inProcessTab = screen.getByTestId('activity-filter-tab-in-process');
    fireEvent.press(inProcessTab);

    const disputedTab = screen.getByTestId('activity-filter-tab-disputed');
    fireEvent.press(disputedTab);

    const finishedTab = screen.getByTestId('activity-filter-tab-finished');
    fireEvent.press(finishedTab);

    const cancelledTab = screen.getByTestId('activity-filter-tab-cancelled');
    fireEvent.press(cancelledTab);

    expect(screen.getByTestId('orders-customer-screen')).toBeOnTheScreen();
  });

  it('renders disputed orders correctly with Đang khiếu nại badge in Disputed tab', async () => {
    jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({
      data: {
        items: [
          {
            id: 'ord-disp-01',
            orderCode: 'ORD-DISP-01',
            serviceRequestId: 'req-01',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 250000,
            agreedScope: 'Sửa bồn nước bị tràn',
            addressText: '456 Lê Duẩn, Đà Nẵng',
            status: 'disputed',
            paymentState: 'unpaid',
            createdAt: '2026-11-01T08:00:00Z',
          },
        ],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrdersScreen />);

    const disputedTab = screen.getByTestId('activity-filter-tab-disputed');
    fireEvent.press(disputedTab);

    await waitFor(() => {
      expect(screen.getByText('Sửa bồn nước bị tràn')).toBeOnTheScreen();
      expect(screen.getByText(/ORD-DISP-01/)).toBeOnTheScreen();
      // 1 on the tab, 1 on the order badge
      expect(screen.getAllByText('Đang khiếu nại')).toHaveLength(2);
      expect(screen.getByText('Chi tiết đơn')).toBeOnTheScreen();
      expect(screen.queryByText('Đặt lại')).toBeNull();
    }, { timeout: 5000 });
  });

  it('renders "⭐ Đánh giá" for unreviewed completed order, and "Sửa đánh giá" if already reviewed and within 48h', async () => {
    jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({
      data: {
        items: [
          {
            id: 'ord-comp-unreviewed',
            orderCode: 'ORD-COMP-01',
            serviceRequestId: 'req-01',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 300000,
            agreedScope: 'Sửa vòi nước rửa chén',
            addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
            createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
          },
          {
            id: 'ord-comp-reviewed',
            orderCode: 'ORD-COMP-02',
            serviceRequestId: 'req-02',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 450000,
            agreedScope: 'Lắp quạt trần phòng khách',
            addressText: '456 Hải Phòng, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
            createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
          },
          {
            id: 'ord-comp-expired',
            orderCode: 'ORD-COMP-03',
            serviceRequestId: 'req-03',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 200000,
            agreedScope: 'Thay bóng đèn',
            addressText: '789 Trần Phú, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
            createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
          },
          {
            id: 'ord-comp-over-14d',
            orderCode: 'ORD-COMP-04',
            serviceRequestId: 'req-04',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 150000,
            agreedScope: 'Thay công tắc điện',
            addressText: '12 Lê Duẩn, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 16 * 24 * 60 * 60 * 1000).toISOString(), // > 14 days unreviewed
            createdAt: new Date(Date.now() - 17 * 24 * 60 * 60 * 1000).toISOString(),
          },
          {
            id: 'ord-comp-no-completed-at',
            orderCode: 'ORD-COMP-05',
            serviceRequestId: 'req-05',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 180000,
            agreedScope: 'Sửa bồn rửa mặt',
            addressText: '55 Hùng Vương, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: null,
            createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
          },
          {
            id: 'ord-comp-invalid-completed-at',
            orderCode: 'ORD-COMP-06',
            serviceRequestId: 'req-06',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 190000,
            agreedScope: 'Thay vòi xịt vệ sinh',
            addressText: '88 Bạch Đằng, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: 'not-a-valid-date',
            createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
          },
        ],
        total: 6,
        page: 1,
        limit: 10,
        totalPages: 1,
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    jest.spyOn(ReviewsApi, 'getOrderReview').mockImplementation(async (orderId: string) => {
      if (orderId === 'ord-comp-reviewed') {
        return {
          id: 'rev-02',
          orderId: 'ord-comp-reviewed',
          rating: 5,
          comment: 'Thợ làm rất cẩn thận!',
          isEdited: false,
          createdAt: new Date().toISOString(), // Newly reviewed within 48h
        } as any;
      }
      if (orderId === 'ord-comp-expired') {
        return {
          id: 'rev-03',
          orderId: 'ord-comp-expired',
          rating: 4,
          comment: 'Ổn',
          isEdited: true, // Already edited
          createdAt: '2026-10-01T10:00:00Z',
        } as any;
      }
      return null; // Unreviewed
    });

    render(<CustomerOrdersScreen />);

    const finishedTab = screen.getByTestId('activity-filter-tab-finished');
    fireEvent.press(finishedTab);

    await waitFor(() => {
      expect(screen.getByText('Sửa vòi nước rửa chén')).toBeOnTheScreen();
      expect(screen.getByText('Lắp quạt trần phòng khách')).toBeOnTheScreen();
      expect(screen.getByText('Thợ sửa điện')).toBeOnTheScreen();
    });

    // 1. Unreviewed order shows "⭐ Đánh giá"
    await waitFor(() => {
      expect(screen.getByTestId('order-card-review-btn-ord-comp-unreviewed')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('order-card-review-btn-ord-comp-unreviewed')).toHaveTextContent('⭐ Đánh giá');

    // 2. Reviewed order within 48h shows "Sửa đánh giá" and NOT "⭐ Đánh giá"
    await waitFor(() => {
      expect(screen.getByTestId('order-card-edit-review-btn-ord-comp-reviewed')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-reviewed')).toBeNull();
    expect(screen.getByTestId('order-card-edit-review-btn-ord-comp-reviewed')).toHaveTextContent('Sửa đánh giá');

    // Pressing "Sửa đánh giá" routes to review with mode: 'edit'
    fireEvent.press(screen.getByTestId('order-card-edit-review-btn-ord-comp-reviewed'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/customer/orders/ord-comp-reviewed/review',
      params: { mode: 'edit' },
    });

    // 3. Reviewed order with expired edit window hides both review and edit-review buttons
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-expired')).toBeNull();
    expect(screen.queryByTestId('order-card-edit-review-btn-ord-comp-expired')).toBeNull();

    // 4. Unreviewed order completed > 14 days hides "⭐ Đánh giá" button
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-over-14d')).toBeNull();

    // 5. Completed order with null or invalid completedAt hides "⭐ Đánh giá" button
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-no-completed-at')).toBeNull();
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-invalid-completed-at')).toBeNull();
  });

  it('does not prematurely display review CTA while review status is loading in order list', async () => {
    jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({
      data: {
        items: [
          {
            id: 'ord-comp-unreviewed',
            orderCode: 'ORD-COMP-01',
            serviceRequestId: 'req-01',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 300000,
            agreedScope: 'Sửa vòi nước rửa chén',
            addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
            createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
          },
        ],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    // Keep review query in pending state
    jest.spyOn(ReviewsApi, 'getOrderReview').mockImplementation(() => new Promise(() => {}));

    render(<CustomerOrdersScreen />);

    const finishedTab = screen.getByTestId('activity-filter-tab-finished');
    fireEvent.press(finishedTab);

    await waitFor(() => {
      expect(screen.getByText('Sửa vòi nước rửa chén')).toBeOnTheScreen();
    });

    // Review button must not be displayed while review query is loading
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-unreviewed')).toBeNull();
  });

  it('does not display review button when getOrderReview rejects with error in order list', async () => {
    jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 'ord-comp-error',
            orderCode: 'ORD-ERR-01',
            serviceRequestId: 'req-err-01',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 200000,
            agreedScope: 'Sửa bồn rửa mặt',
            addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
            status: 'completed',
            paymentState: 'paid',
            completedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
            createdAt: new Date().toISOString(),
          },
        ],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    jest.spyOn(ReviewsApi, 'getOrderReview').mockRejectedValueOnce(new Error('Server error'));

    render(<CustomerOrdersScreen />);

    const finishedTab = screen.getByTestId('activity-filter-tab-finished');
    fireEvent.press(finishedTab);

    await waitFor(() => {
      expect(screen.getByText('Sửa bồn rửa mặt')).toBeOnTheScreen();
    });

    // When review fetch fails, review button must not be displayed
    expect(screen.queryByTestId('order-card-review-btn-ord-comp-error')).toBeNull();
  });

  it('renders upfront payment button only for upfront_escrow created/confirmed unpaid orders and hides it for legacy_postpaid orders', async () => {
    jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({
      data: {
        items: [
          {
            id: 'ord-upfront-unpaid',
            orderCode: 'ORD-UPFRONT-01',
            serviceRequestId: 'req-01',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 300000,
            agreedScope: 'Vệ sinh máy lạnh',
            addressText: '123 Nguyễn Văn Linh, Đà Nẵng',
            status: 'created',
            paymentState: 'unpaid',
            paymentFlow: 'upfront_escrow',
            createdAt: '2026-11-01T08:00:00Z',
          },
          {
            id: 'ord-upfront-paid',
            orderCode: 'ORD-UPFRONT-02',
            serviceRequestId: 'req-02',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 250000,
            agreedScope: 'Sửa ổ cắm điện',
            addressText: '456 Lê Duẩn, Đà Nẵng',
            status: 'confirmed',
            paymentState: 'paid',
            paymentFlow: 'upfront_escrow',
            createdAt: '2026-11-01T08:10:00Z',
          },
          {
            id: 'ord-legacy-created',
            orderCode: 'ORD-LEGACY-01',
            serviceRequestId: 'req-03',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 200000,
            agreedScope: 'Sửa ống nước cũ',
            addressText: '789 Điện Biên Phủ, Đà Nẵng',
            status: 'created',
            paymentState: 'unpaid',
            paymentFlow: 'legacy_postpaid',
            createdAt: '2026-11-01T08:15:00Z',
          },
          {
            id: 'ord-legacy-confirmed',
            orderCode: 'ORD-LEGACY-02',
            serviceRequestId: 'req-04',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 220000,
            agreedScope: 'Bảo trì máy giặt cũ',
            addressText: '12 Hùng Vương, Đà Nẵng',
            status: 'confirmed',
            paymentState: 'unpaid',
            paymentFlow: 'legacy_postpaid',
            createdAt: '2026-11-01T08:20:00Z',
          },
          {
            id: 'ord-unknown-flow',
            orderCode: 'ORD-UNKNOWN-01',
            serviceRequestId: 'req-05',
            customerUserId: 'cust-1',
            workerUserId: 'worker-1',
            agreedPrice: 180000,
            agreedScope: 'Sửa quạt máy',
            addressText: '50 Hoàng Diệu, Đà Nẵng',
            status: 'confirmed',
            paymentState: 'unpaid',
            createdAt: '2026-11-01T08:25:00Z',
          },
        ],
        total: 5,
        page: 1,
        limit: 10,
        totalPages: 1,
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrdersScreen />);

    fireEvent.press(screen.getByTestId('activity-filter-tab-in-process'));

    const payBtn = await screen.findByTestId('order-card-pay-btn-ord-upfront-unpaid');
    expect(payBtn).toHaveTextContent('Thanh toán');
    expect(screen.getByTestId('order-card-unpaid-hint-ord-upfront-unpaid')).toBeOnTheScreen();
    expect(screen.queryByTestId('order-card-pay-btn-ord-upfront-paid')).toBeNull();
    expect(screen.queryByTestId('order-card-pay-btn-ord-legacy-created')).toBeNull();
    expect(screen.queryByTestId('order-card-unpaid-hint-ord-legacy-created')).toBeNull();
    expect(screen.queryByTestId('order-card-pay-btn-ord-legacy-confirmed')).toBeNull();
    expect(screen.queryByTestId('order-card-unpaid-hint-ord-legacy-confirmed')).toBeNull();
    expect(screen.queryByTestId('order-card-pay-btn-ord-unknown-flow')).toBeNull();

    fireEvent.press(payBtn);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/customer/orders/ord-upfront-unpaid',
      params: { action: 'pay' },
    });
  });
});

describe('booking photo upload', () => {
  const localUri = 'file:///photo.jpg';
  let alert: jest.SpyInstance;

  beforeEach(async () => {
    (globalThis as any).__USE_REAL_PHOTO_PICKER__ = true;
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useAuthStore.setState({ isAuthenticated: true });
    setBookingDraftAccount('customer-orders-upload-test');
    await waitFor(() => expect(useBookingDraftStore.getState().storageStatus).toBe('ready'));
    useBookingDraftStore.getState().setService('srv-water-leak');
    mockBookingPhoto(localUri);
    jest.spyOn(ImagePicker, 'requestMediaLibraryPermissionsAsync').mockResolvedValue({
      status: 'granted' as any,
      granted: true,
      canAskAgain: true,
      expires: 'never',
    });
  });

  afterEach(async () => {
    await setBookingDraftAccount(null, 'customer-orders-upload-test');
  });

  async function choosePhoto() {
    fireEvent.press(screen.getByTestId('booking-add-photo-btn'));
    const buttons = alert.mock.calls.at(-1)?.[2] as any[];
    await act(async () => {
      buttons.find(button => button.text === 'Chọn từ thư viện ảnh').onPress();
    });
  }

  it('requires login before choosing a photo or continuing', () => {
    useAuthStore.setState({ isAuthenticated: false });
    const upload = jest.spyOn(OrdersApi, 'uploadImage');
    render(<CustomerBookingScreen />);
    fireEvent.press(screen.getByTestId('booking-add-photo-btn'));
    fireEvent.press(screen.getByTestId('booking-next-btn'));
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[0][0]).toBe('Yêu cầu đăng nhập');
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([
    { statusCode: 401 },
    { kind: 'AUTH_ERROR' },
    new Error('network'),
  ])('retains the copied photo when upload fails (%p)', async (error) => {
    jest.spyOn(ImagePicker, 'launchImageLibraryAsync').mockResolvedValue({ canceled: false, assets: [{ uri: localUri }] } as any);
    jest.spyOn(OrdersApi, 'uploadImage').mockRejectedValue(error);
    render(<CustomerBookingScreen />);
    await choosePhoto();
    expect(await screen.findByText('Lỗi tải')).toBeOnTheScreen();
    expect(useBookingDraftStore.getState().mediaUrls).toEqual([expect.stringContaining('/booking-drafts/')]);
  });

  it('keeps the copied photo and ignores the upload response after leaving for the address step', async () => {
    jest.spyOn(ImagePicker, 'launchImageLibraryAsync').mockResolvedValue({ canceled: false, assets: [{ uri: localUri }] } as any);
    let finish!: (url: string) => void;
    jest.spyOn(OrdersApi, 'uploadImage').mockReturnValue(new Promise((resolve) => {
      finish = resolve;
    }));
    render(<CustomerBookingScreen />);
    await choosePhoto();
    const pending = useBookingDraftStore.getState().mediaUrls;
    expect(pending).toEqual([expect.stringContaining('/booking-drafts/')]);
    fireEvent.press(screen.getByTestId('booking-next-btn'));
    expect(mockPush).toHaveBeenCalledWith('/customer/booking/select-address');
    await act(async () => finish('https://example.com/photo.jpg'));
    expect(useBookingDraftStore.getState().mediaUrls).toEqual(pending);
  });
});
