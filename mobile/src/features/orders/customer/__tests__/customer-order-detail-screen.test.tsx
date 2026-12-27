import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';
import { Alert, Linking } from 'react-native';
import { CatalogApi } from '@/features/catalog/api/catalog.api';
import { ChatApi } from '@/features/chat/chat-api';
import { resetOrderTestSession, setOrderTestSession } from '@/features/orders/__tests__/order-test-session';
import { PaymentApi } from '@/features/wallet/api/payment.api';
import { WalletApi } from '@/features/wallet/api/wallet.api';
import { queryClient } from '@/lib/api/query-client';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@/lib/test-utils';
import { ReviewsApi } from '@/services/reviews/reviews-api';
import { useAuthStore } from '@/stores/use-auth-store';
import { OrdersApi } from '../../api/orders.api';
import { CustomerOrderDetailScreen } from '../screens/customer-order-detail-screen';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    push: mockPush,
    replace: jest.fn(),
    back: mockBack,
  })),
  useLocalSearchParams: jest.fn(() => ({ id: 'ord-test-001' })),
}));

jest.mock('@/features/tracking', () => {
  const actual = jest.requireActual('@/features/tracking');
  return {
    ...actual,
    useTrackingSummary: jest.fn(() => ({
      data: undefined,
      isLoading: false,
      isError: true,
    })),
    useTrackingEvents: jest.fn(() => ({
      connectionStatus: 'disconnected',
    })),
  };
});

const initialAuthState = useAuthStore.getState();
const testPayment = { id: 'payment-1', orderId: 'ord-test-001', amount: '450000', method: 'point', status: 'pending' };

beforeEach(() => {
  setOrderTestSession('Customer', 'cust-1');
  // Keep fallback lookups deterministic; unit tests must not contact the configured backend.
  jest.spyOn(OrdersApi, 'getWorkerProfile').mockRejectedValue(new Error('Worker profile unavailable in this fixture'));
  jest.spyOn(OrdersApi, 'getBidDetail').mockRejectedValue(new Error('Bid unavailable in this fixture'));
  jest.spyOn(OrdersApi, 'getCandidates').mockResolvedValue({
    statusCode: 200,
    message: 'OK',
    data: { bidding: { items: [] }, matching: { recommendations: [] } },
  } as any);
  jest.spyOn(OrdersApi, 'getRequestBids').mockResolvedValue({ statusCode: 200, message: 'OK', data: [] });
  jest.spyOn(WalletApi, 'getMyWallet').mockResolvedValue({ data: { availableBalance: '500000', status: 'active' }, statusCode: 200, message: 'OK' } as any);
  jest.spyOn(PaymentApi, 'openPayment').mockResolvedValue({ data: testPayment, statusCode: 200, message: 'OK' } as any);
  jest.spyOn(PaymentApi, 'payWithPoints').mockResolvedValue({ data: { ...testPayment, status: 'succeeded' }, statusCode: 200, message: 'OK' } as any);
  jest.spyOn(PaymentApi, 'getPaymentByOrder').mockResolvedValue({ data: { ...testPayment, status: 'succeeded' }, statusCode: 200, message: 'OK' } as any);
  jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue({
    data: [],
    statusCode: 200,
    message: 'OK',
  } as any);
  jest.spyOn(ReviewsApi, 'getOrderReview').mockResolvedValue(null);
});

afterEach(async () => {
  cleanup();
  queryClient.clear();
  jest.useRealTimers();
  await resetOrderTestSession();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('customerOrderDetailScreen redesign (TASK-08)', () => {
  const baseOrder = {
    id: 'ord-test-001',
    orderCode: 'ORD-TEST-001',
    serviceRequestId: 'req-01',
    customerUserId: 'cust-1',
    workerUserId: 'worker-uuid-123',
    workerName: 'Nguyễn Văn Thợ',
    worker: {
      fullName: 'Nguyễn Văn Thợ',
      phone: '0905123456',
      rating: 4.9,
      completedJobsCount: 150,
      headline: 'Chuyên gia điện nước 10 năm kinh nghiệm',
    },
    service: {
      name: 'Sửa đường ống nước âm tường',
    },
    agreedPrice: 450000,
    agreedScope: 'Thay thế 2 van khóa nước và nối ống PPR',
    addressText: '123 Nguyễn Lương Bằng, Hòa Khánh Bắc, Liên Chiểu, Đà Nẵng',
    status: 'in_progress',
    paymentState: 'unpaid',
    evidences: [
      {
        id: 'ev-1',
        orderId: 'ord-test-001',
        mediaType: 'image',
        mediaUrl: 'https://example.com/evidence1.jpg',
        description: 'Đã hoàn tất nối ống PPR',
        createdAt: '2026-11-05T08:00:00Z',
      },
      {
        id: 'ev-2',
        orderId: 'ord-test-001',
        mediaType: 'image',
        mediaUrl: 'https://example.com/evidence2.jpg',
        description: 'Kiểm tra áp lực nước không rò rỉ',
        createdAt: '2026-11-05T08:15:00Z',
      },
    ],
    statusHistory: [
      {
        id: 'h-1',
        orderId: 'ord-test-001',
        fromStatus: null,
        toStatus: 'created',
        createdAt: '2026-11-05T07:30:00Z',
      },
      {
        id: 'h-2',
        orderId: 'ord-test-001',
        fromStatus: 'created',
        toStatus: 'confirmed',
        createdAt: '2026-11-05T07:35:00Z',
      },
      {
        id: 'h-3',
        orderId: 'ord-test-001',
        fromStatus: 'confirmed',
        toStatus: 'in_progress',
        createdAt: '2026-11-05T07:45:00Z',
      },
    ],
    createdAt: '2026-11-05T07:30:00Z',
  };

  it('renders complete redesigned screen with hero stepper, worker card pro, service card, invoice card, and timeline', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: baseOrder,
      statusCode: 200,
      message: 'OK',
    } as any);
    jest.spyOn(OrdersApi, 'getStatusHistory').mockResolvedValue({
      data: baseOrder.statusHistory,
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      // AppBar
      expect(screen.getByText('Chi tiết đơn hàng')).toBeOnTheScreen();
      expect(screen.getByText('Mã đơn: #ORD-TEST-001')).toBeOnTheScreen();

      // 1. Stepper & Hero Banner
      expect(screen.getByText('Thợ đang tiến hành thi công')).toBeOnTheScreen();
      expect(screen.getByText('Đã đặt')).toBeOnTheScreen();
      expect(screen.getByText('Nhận việc')).toBeOnTheScreen();
      expect(screen.getByText('Thi công')).toBeOnTheScreen();
      expect(screen.getByText('Nghiệm thu')).toBeOnTheScreen();
      expect(screen.getByText('Hoàn tất')).toBeOnTheScreen();

      // 2. Worker Card Pro
      expect(screen.getByTestId('worker-quote-section')).toBeOnTheScreen();
      expect(screen.getByText('Nguyễn Văn Thợ')).toBeOnTheScreen();
      expect(screen.getByText('4.9')).toBeOnTheScreen();
      expect(screen.queryByTestId('worker-call-btn')).toBeNull();
      expect(screen.getByText('Nhắn tin')).toBeOnTheScreen();
      expect(screen.getByTestId('worker-profile-btn')).toBeOnTheScreen();

      // 3. Service Card
      expect(screen.getByText('Sửa đường ống nước âm tường')).toBeOnTheScreen();
      expect(screen.getByText('123 Nguyễn Lương Bằng, Hòa Khánh Bắc, Liên Chiểu, Đà Nẵng')).toBeOnTheScreen();
      expect(screen.getByText('Thay thế 2 van khóa nước và nối ống PPR')).toBeOnTheScreen();

      // 4. Invoice & Payment Card
      expect(screen.getByText('Chi phí & Thanh toán')).toBeOnTheScreen();
      expect(screen.getAllByText('450.000 đ').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('TỔNG THANH TOÁN')).toBeOnTheScreen();

      // 5. Evidence Gallery
      expect(screen.getByText('Bằng chứng hoàn thành do Thợ nộp:')).toBeOnTheScreen();

      // 6. Timeline
      expect(screen.getByText(/Lịch sử trạng thái đơn hàng/)).toBeOnTheScreen();

      // 7. Hidden backwards-compatibility placeholder
      expect(screen.getByText('Chức năng đang được phát triển')).toBeOnTheScreen();
    });
  });

  it('hides Gọi điện button on worker card', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: baseOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Thợ')).toBeOnTheScreen();
      expect(screen.queryByTestId('worker-call-btn')).toBeNull();
    });
  });

  it('resolves existing conversation or creates via selectedBidId and navigates to /chat/:id (including multi-request disambiguation and BE denial)', async () => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isHydrated: true,
      user: { id: 'cust-1', fullName: 'Khách Hàng', role: 'Customer', roles: ['Customer'] } as any,
      activeMode: 'Customer',
    });

    const orderWithBid = {
      ...baseOrder,
      selectedBidId: 'bid-real-01',
    };
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: orderWithBid,
      statusCode: 200,
      message: 'OK',
    } as any);

    // Case 1: Multiple requests with same worker -> picks conversation matching current orderId/requestId
    jest.spyOn(ChatApi, 'list').mockResolvedValueOnce({
      items: [
        {
          id: 'conv-other-req',
          requestId: 'req-other',
          orderId: 'ord-other',
          customerId: 'cust-1',
          workerId: 'worker-uuid-123',
          workerName: 'Nguyễn Văn Thợ',
          status: 'OPEN',
          lastSequence: '1',
          lastMessageAt: null,
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
          permissions: { read: true, send: true, reason: null },
          readStates: [],
        },
        {
          id: 'conv-current-order',
          requestId: 'req-01',
          orderId: 'ord-test-001',
          customerId: 'cust-1',
          workerId: 'worker-uuid-123',
          workerName: 'Nguyễn Văn Thợ',
          status: 'OPEN',
          lastSequence: '2',
          lastMessageAt: null,
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
          permissions: { read: true, send: true, reason: null },
          readStates: [],
        },
      ],
      nextCursor: null,
    });
    const createSpy = jest.spyOn(ChatApi, 'create');

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Thợ')).toBeOnTheScreen();
      expect(screen.getByText('Nhắn tin')).toBeOnTheScreen();
    });

    fireEvent.press(screen.getByText('Nhắn tin'));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/chat/conv-current-order?name=Nguy%E1%BB%85n%20V%C4%83n%20Th%E1%BB%A3');
    });
    expect(createSpy).not.toHaveBeenCalled();

    // Case 2: No existing conversation for this order -> creates conversation using selectedBidId
    jest.clearAllMocks();
    jest.spyOn(ChatApi, 'list').mockResolvedValueOnce({ items: [], nextCursor: null });
    createSpy.mockResolvedValueOnce({
      id: 'conv-created-01',
      requestId: 'req-01',
      orderId: 'ord-test-001',
      customerId: 'cust-1',
      workerId: 'worker-uuid-123',
      workerName: 'Nguyễn Văn Thợ',
      status: 'OPEN',
      lastSequence: '0',
      lastMessageAt: null,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      permissions: { read: true, send: true, reason: null },
      readStates: [],
    });

    fireEvent.press(screen.getByText('Nhắn tin'));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith('bid-real-01');
      expect(mockPush).toHaveBeenCalledWith('/chat/conv-created-01?name=Nguy%E1%BB%85n%20V%C4%83n%20Th%E1%BB%A3');
    });

    // Case 3: Unauthorized / BE policy rejection -> shows alert and does not navigate
    jest.clearAllMocks();
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(ChatApi, 'list').mockResolvedValueOnce({ items: [], nextCursor: null });
    createSpy.mockRejectedValueOnce({ code: 'CHAT_INELIGIBLE' });

    fireEvent.press(screen.getByText('Nhắn tin'));
    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith('Chưa thể nhắn tin', expect.any(String));
    });
    expect(mockPush).not.toHaveBeenCalled();

    // Case 4: Pressing Xem hồ sơ forwards orderId, requestId, bidId context so WorkerDetailScreen keeps Nhắn tin enabled
    jest.clearAllMocks();
    fireEvent.press(screen.getByTestId('worker-profile-btn'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/customer/workers/worker-uuid-123',
      params: {
        orderId: 'ord-test-001',
        requestId: 'req-01',
        bidId: 'bid-real-01',
      },
    });
  });

  it('opens and closes evidence image Lightbox modal on tap', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: baseOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Bằng chứng hoàn thành do Thợ nộp:')).toBeOnTheScreen();
    });

    const thumbnail = screen.getByLabelText('Bằng chứng ảnh 1');
    fireEvent.press(thumbnail);

    // Modal opens showing image counter & description
    expect(screen.getByText('Ảnh 1 / 2')).toBeOnTheScreen();
    expect(screen.getByText('Đã hoàn tất nối ống PPR')).toBeOnTheScreen();

    // Close modal
    const closeBtn = screen.getByLabelText('Đóng xem ảnh');
    fireEvent.press(closeBtn);

    expect(screen.queryByText('Ảnh 1 / 2')).toBeNull();
  });

  it('opens payment confirmation, settles points, refreshes the order and shows rating', async () => {
    const awaitingOrder = {
      ...baseOrder,
      status: 'awaiting_customer_confirmation',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: awaitingOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    const confirmCompletionSpy = jest.spyOn(OrdersApi, 'confirmCompletion').mockImplementation(async () => {
      const updated = {
        ...awaitingOrder,
        status: 'completed',
        completedAt: new Date().toISOString(),
      };
      jest.mocked(OrdersApi.getOrderDetail).mockResolvedValue({ data: updated, statusCode: 200, message: 'OK' } as any);
      return { data: updated, statusCode: 200, message: 'OK' } as any;
    });

    const requestReworkSpy = jest.spyOn(OrdersApi, 'requestRework').mockResolvedValue({
      data: { ...awaitingOrder, status: 'in_progress' },
      statusCode: 200,
      message: 'OK',
    } as any);

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Thợ đã hoàn thành công việc')).toBeOnTheScreen();
      expect(screen.getByTestId('customer-confirm-completion-btn')).toBeOnTheScreen();
      expect(screen.getByTestId('customer-request-rework-btn')).toBeOnTheScreen();
    });

    // Press Confirm Completion
    const confirmBtn = screen.getByTestId('customer-confirm-completion-btn');
    fireEvent.press(confirmBtn);
    expect(confirmCompletionSpy).not.toHaveBeenCalled();
    await screen.findByText('Số dư sau thanh toán: 50.000 đ');
    fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));

    await waitFor(() => {
      expect(confirmCompletionSpy).toHaveBeenCalledWith('ord-test-001');
      expect(alertSpy).toHaveBeenCalledWith('Thành công', 'Thanh toán thành công! Đơn hàng đã hoàn tất.');
      expect(PaymentApi.payWithPoints).toHaveBeenCalledWith('payment-1');
      expect(screen.getByText('⭐ Đánh Giá Thợ')).toBeOnTheScreen();
      expect(screen.getByText('Điểm ví HandyGo')).toBeOnTheScreen();
    });

    expect(requestReworkSpy).not.toHaveBeenCalled();
  });

  it('records cash as pending and does not display a paid badge', async () => {
    const awaiting = { ...baseOrder, status: 'awaiting_customer_confirmation' };
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({ data: awaiting, statusCode: 200, message: 'OK' } as any);
    jest.spyOn(OrdersApi, 'confirmCompletion').mockImplementation(async () => {
      const completed = { ...awaiting, status: 'completed' };
      jest.mocked(OrdersApi.getOrderDetail).mockResolvedValue({ data: completed, statusCode: 200, message: 'OK' } as any);
      return { data: completed, statusCode: 200, message: 'OK' } as any;
    });
    jest.mocked(PaymentApi.openPayment).mockResolvedValue({ data: { ...testPayment, method: 'cash' }, statusCode: 200, message: 'OK' } as any);
    jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({ data: { ...testPayment, method: 'cash' }, statusCode: 200, message: 'OK' } as any);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
    fireEvent.press(await screen.findByTestId('customer-confirm-completion-btn'));
    fireEvent.press(screen.getByTestId('order-payment-cash'));
    fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Chờ xác nhận', 'Đã ghi nhận phương thức tiền mặt. Vui lòng gửi tiền cho thợ.'));
    expect(screen.queryByText('Đã thanh toán')).toBeNull();
    expect(screen.getByText('Tiền mặt')).toBeOnTheScreen();
    expect(PaymentApi.payWithPoints).not.toHaveBeenCalled();
  });

  it('lets the customer switch a pending cash payment to points', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({ data: { ...baseOrder, status: 'completed' }, statusCode: 200, message: 'OK' } as any);
    jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({ data: { ...testPayment, method: 'cash', status: 'pending' }, statusCode: 200, message: 'OK' } as any);
    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
    await waitFor(() => {
      expect(screen.getByTestId('customer-retry-payment-btn')).toHaveTextContent('Đổi phương thức thanh toán');
    });
    const changeMethod = screen.getByTestId('customer-retry-payment-btn');
    fireEvent.press(changeMethod);
    expect(screen.getByTestId('order-payment-cash')).toHaveProp('accessibilityState', { checked: true, disabled: false });
    fireEvent.press(screen.getByTestId('order-payment-point'));
    await screen.findByText('Số dư sau thanh toán: 50.000 đ');
    fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));
    await waitFor(() => expect(PaymentApi.openPayment).toHaveBeenCalledWith({ orderId: 'ord-test-001', method: 'point', expectedAmount: '450000' }));
    await waitFor(() => expect(PaymentApi.payWithPoints).toHaveBeenCalledWith('payment-1'));
  });

  it('reopens payment for an already completed unpaid order without repeating completion', async () => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({ data: { ...baseOrder, status: 'completed' }, statusCode: 200, message: 'OK' } as any);
    const confirmSpy = jest.spyOn(OrdersApi, 'confirmCompletion');
    jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({ data: testPayment, statusCode: 200, message: 'OK' } as any);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
    fireEvent.press(await screen.findByTestId('customer-retry-payment-btn'));
    await screen.findByText('Số dư sau thanh toán: 50.000 đ');
    fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Thành công', 'Thanh toán thành công! Đơn hàng đã hoàn tất.'));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('handles Cancel Order when order is in created status', async () => {
    const createdOrder = {
      ...baseOrder,
      status: 'created',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: createdOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    const cancelOrderSpy = jest.spyOn(OrdersApi, 'cancelOrder').mockResolvedValue({
      data: { ...createdOrder, status: 'cancelled' },
      statusCode: 200,
      message: 'OK',
    } as any);

    let cancelAlertButtons: any[] = [];
    jest.spyOn(Alert, 'alert').mockImplementation((title, msg, buttons) => {
      if (title === 'Hủy đơn hàng' && buttons) {
        cancelAlertButtons = buttons;
      }
    });

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByTestId('customer-cancel-order-btn')).toBeOnTheScreen();
    });

    const cancelBtn = screen.getByTestId('customer-cancel-order-btn');
    fireEvent.press(cancelBtn);

    expect(cancelAlertButtons.length).toBeGreaterThan(0);
    const confirmAction = cancelAlertButtons.find(b => b.text === 'Xác nhận hủy');
    expect(confirmAction).toBeDefined();

    await act(async () => {
      await confirmAction.onPress();
    });

    expect(cancelOrderSpy).toHaveBeenCalledWith('ord-test-001', 'Khách hàng yêu cầu hủy đơn');
  });

  it.each(['50000', '0', null])('shows the agreed inspection fee %s before opening upfront checkout', async (fee) => {
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: { ...baseOrder, status: 'confirmed', paymentFlow: 'upfront_escrow', inspectionPolicyVersion: fee == null ? null : 'inspection-v1', inspectionFeeSnapshot: fee },
      statusCode: 200,
      message: 'OK',
    } as any);
    jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({ data: testPayment, statusCode: 200, message: 'OK' } as any);
    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
    expect(await screen.findByTestId('customer-pay-upfront-btn')).toBeOnTheScreen();
    expect(screen.queryByTestId('order-payment-modal')).toBeNull();
    if (fee == null) {
      expect(screen.queryByTestId('inspection-payment-notice')).toBeNull();
    }
    else {
      expect(screen.getByTestId('inspection-payment-notice')).toHaveTextContent(fee === '0' ? /Khảo sát miễn phí/ : /Phí khảo sát: 50\.000 đ/);
      expect(screen.getByTestId('inspection-payment-notice')).toHaveTextContent(/đã bao gồm trong tổng thanh toán/);
    }
  });

  it('warns about the immutable fee and confirms the current report when cancelling after inspection', async () => {
    const inspectionOrder = {
      ...baseOrder,
      status: 'confirmed',
      paymentState: 'paid',
      paymentFlow: 'upfront_escrow',
      inspectionPolicyVersion: 'inspection-v1',
      inspectionFeeSnapshot: '50000',
      inspection: {
        reportId: 'report-1',
        actualCondition: 'Needs repair',
        recommendation: 'retain_price',
        submittedAt: new Date().toISOString(),
        decisionDeadlineAt: new Date(Date.now() + 1800000).toISOString(),
        photos: [],
        extraCostId: null,
        decision: 'accept_original',
        decisionId: 'decision-1',
        decidedAt: new Date().toISOString(),
      },
      canStartRepair: true,
    };
    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({ data: inspectionOrder, statusCode: 200, message: 'OK' } as any);
    const cancelSpy = jest.spyOn(OrdersApi, 'cancelOrder').mockResolvedValue({ data: { ...inspectionOrder, status: 'cancelled' }, statusCode: 200, message: 'OK' } as any);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
    expect(await screen.findByText('Needs repair')).toBeOnTheScreen();
    alert.mockClear();
    fireEvent.press(screen.getByTestId('customer-cancel-order-btn'));
    const dialog = alert.mock.calls.find(call => call[0] === 'Hủy đơn hàng');
    expect(dialog?.[1]).toContain('Hủy sau khảo sát sẽ giữ phí');
    expect(dialog?.[1]).toMatch(/50[.,]000/);
    expect(cancelSpy).not.toHaveBeenCalled();
    await act(async () => {
      await dialog?.[2]?.find(button => button.text === 'Xác nhận hủy')?.onPress?.();
    });
    expect(cancelSpy).toHaveBeenCalledWith('ord-test-001', 'Khách hàng yêu cầu hủy đơn', 'report-1');
  });

  it('renders cancelled order banner with reason and cancelled timestamp', async () => {
    const cancelledOrder = {
      ...baseOrder,
      status: 'cancelled',
      cancelledAt: '2026-11-05T09:00:00Z',
      cancelReason: 'Tôi bận việc đột xuất không thể đón thợ',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: cancelledOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Đơn hàng đã được hủy')).toBeOnTheScreen();
      expect(screen.getByText('Tôi bận việc đột xuất không thể đón thợ')).toBeOnTheScreen();
      expect(screen.getByText('Đặt Dịch Vụ Mới')).toBeOnTheScreen();
    });
  });

  it('renders disputed order banner and emergency support button', async () => {
    const disputedOrder = {
      ...baseOrder,
      status: 'disputed',
      disputedAt: '2026-11-05T09:30:00Z',
      disputeReason: 'Thợ làm vỡ bồn rửa chén nhưng không chịu bồi thường',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: disputedOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Đơn hàng đang trong quá trình khiếu nại')).toBeOnTheScreen();
      expect(screen.getByText('Thợ làm vỡ bồn rửa chén nhưng không chịu bồi thường')).toBeOnTheScreen();
      expect(screen.getByText('Liên Hệ Hỗ Trợ Khẩn Cấp')).toBeOnTheScreen();
    });
  });

  it('resolves and displays real worker data from bid detail when order has selectedBidId', async () => {
    const orderWithoutWorker = {
      ...baseOrder,
      worker: undefined,
      workerName: undefined,
      selectedBidId: 'bid-real-999',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: orderWithoutWorker,
      statusCode: 200,
      message: 'OK',
    } as any);

    const getBidSpy = jest.spyOn(OrdersApi, 'getBidDetail').mockResolvedValue({
      data: {
        id: 'bid-real-999',
        workerProfile: {
          fullName: 'Trần Văn Thực Tế',
          avatarUrl: 'https://example.com/real-avatar.jpg',
          averageRating: 4.9,
          completedOrderCount: 42,
          phoneNumber: '0988776655',
        },
      },
      statusCode: 200,
      message: 'OK',
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(getBidSpy).toHaveBeenCalled();
      expect(screen.getByText('Trần Văn Thực Tế')).toBeOnTheScreen();
      expect(screen.getByText('4.9')).toBeOnTheScreen();
      expect(screen.getByText(/42 đơn thành công/)).toBeOnTheScreen();
    });
  });

  it('P1-02: does not display fake sample phone number, rating, or completion percentage when worker metadata is missing', async () => {
    const orderWithIncompleteWorker = {
      ...baseOrder,
      workerUserId: 'worker-no-phone',
      workerName: 'Thợ Không Số',
      worker: {
        fullName: 'Thợ Không Số',
        // phone and rating are undefined
        phone: undefined,
        rating: undefined,
        completedJobsCount: undefined,
      },
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: orderWithIncompleteWorker,
      statusCode: 200,
      message: 'OK',
    } as any);

    const openSpy = jest.spyOn(Linking, 'openURL');
    const alertSpy = jest.spyOn(Alert, 'alert');

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByText('Thợ Không Số')).toBeOnTheScreen();
      // Should show 'Chưa có đánh giá', not 5.0
      expect(screen.getByText('Chưa có đánh giá')).toBeOnTheScreen();
      expect(screen.queryByText('5.0')).toBeNull();
      // Should not show fake 98% hoàn thành
      expect(screen.queryByText(/98% hoàn thành/)).toBeNull();
      // Call button is hidden
      expect(screen.queryByTestId('worker-call-btn')).toBeNull();
    });

    expect(openSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('P1-04: displays error alert when confirmCompletion or requestRework rejects and does not show success alert', async () => {
    const awaitingOrder = {
      ...baseOrder,
      status: 'awaiting_customer_confirmation',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: awaitingOrder,
      statusCode: 200,
      message: 'OK',
    } as any);

    const confirmCompletionSpy = jest.spyOn(OrdersApi, 'confirmCompletion').mockRejectedValue(
      new Error('Lỗi máy chủ 500 khi nghiệm thu'),
    );
    const requestReworkSpy = jest.spyOn(OrdersApi, 'requestRework').mockRejectedValue(
      new Error('Lỗi mạng khi yêu cầu sửa lại'),
    );
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(screen.getByTestId('customer-confirm-completion-btn')).toBeOnTheScreen();
    });

    // Press Confirm Completion -> API fails
    fireEvent.press(screen.getByTestId('customer-confirm-completion-btn'));
    await screen.findByText('Số dư sau thanh toán: 50.000 đ');
    fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));

    await waitFor(() => {
      expect(confirmCompletionSpy).toHaveBeenCalledWith('ord-test-001');
      expect(screen.getByText('Lỗi máy chủ 500 khi nghiệm thu')).toBeOnTheScreen();
      expect(PaymentApi.openPayment).not.toHaveBeenCalled();
      expect(alertSpy).not.toHaveBeenCalledWith('Thành công', expect.anything());
    });

    // Press Request Rework -> API fails
    fireEvent.press(screen.getByTestId('order-payment-close-btn'));
    fireEvent.press(screen.getByTestId('customer-request-rework-btn'));

    await waitFor(() => {
      expect(requestReworkSpy).toHaveBeenCalledWith(
        'ord-test-001',
        'Cần thợ kiểm tra lại phần mối nối còn rò rỉ nước.',
      );
      expect(alertSpy).toHaveBeenCalledWith('Lỗi yêu cầu sửa lại', 'Lỗi mạng khi yêu cầu sửa lại');
      expect(alertSpy).not.toHaveBeenCalledWith('Đã gửi yêu cầu', expect.anything());
    });
  });

  it('P2-04: resolves worker profile from AI recommendation candidates when order lacks selectedBidId', async () => {
    const orderFromRecommendation = {
      ...baseOrder,
      worker: undefined,
      workerName: undefined,
      selectedBidId: undefined,
      serviceRequestId: 'req-rec-001',
      workerUserId: 'worker-ai-rec-456',
    };

    jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
      data: orderFromRecommendation,
      statusCode: 200,
      message: 'OK',
    } as any);

    const getCandidatesSpy = jest.spyOn(OrdersApi, 'getCandidates').mockResolvedValue({
      statusCode: 200,
      message: 'OK',
      data: {
        requestId: 'req-rec-001',
        requestStatus: 'converted_to_order',
        matching: {
          recommendations: [
            {
              selectionSource: 'recommendation',
              workerUserId: 'worker-ai-rec-456',
              workerId: 'worker-ai-rec-456',
              workerProfile: {
                fullName: 'Lê Hoàng Đề Xuất',
                avatarUrl: 'https://example.com/rec-avatar.jpg',
                averageRating: 4.8,
                completedOrderCount: 77,
                phoneNumber: '0977889900',
              },
            },
          ],
        },
      },
    } as any);

    render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

    await waitFor(() => {
      expect(getCandidatesSpy).toHaveBeenCalledWith('req-rec-001');
      expect(screen.getByText('Lê Hoàng Đề Xuất')).toBeOnTheScreen();
      expect(screen.getByText('4.8')).toBeOnTheScreen();
      expect(screen.getByText(/77 đơn thành công/)).toBeOnTheScreen();
    });
  });

  describe('service Name Resolution (PR62-02-P2 / ORD-11)', () => {
    it('P2-01: resolves service name from serviceId when Order API does not return serviceName or service', async () => {
      const orderWithoutServiceName = {
        ...baseOrder,
        service: undefined,
        serviceName: undefined,
        serviceId: 'a26e3c78-f202-4ec0-a2f9-2462371d05a4', // Vệ sinh máy lạnh
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithoutServiceName,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Vệ sinh máy lạnh')).toBeOnTheScreen();
        expect(screen.queryByText('Dịch vụ tiện ích')).toBeNull();
      });
    });

    it('P2-02: prioritizes valid service name returned from server over serviceId dictionary lookup', async () => {
      const orderWithServerName = {
        ...baseOrder,
        service: {
          name: 'Vệ sinh máy lạnh Panasonic Inverter',
        },
        serviceId: 'a26e3c78-f202-4ec0-a2f9-2462371d05a4',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithServerName,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Vệ sinh máy lạnh Panasonic Inverter')).toBeOnTheScreen();
        expect(screen.queryByText('Vệ sinh máy lạnh')).toBeNull();
      });
    });

    it('P2-03: fetches service name from CatalogApi when serviceId is not in fixed dictionary', async () => {
      const orderWithUnknownServiceId = {
        ...baseOrder,
        service: undefined,
        serviceName: undefined,
        serviceId: 'custom-catalog-uuid-777',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithUnknownServiceId,
        statusCode: 200,
        message: 'OK',
      } as any);

      jest.spyOn(CatalogApi, 'getServiceById').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          id: 'custom-catalog-uuid-777',
          name: 'Dịch vụ diệt côn trùng tận gốc',
          categoryId: 'cat-1',
          description: null,
          iconUrl: null,
          isActive: true,
          createdAt: '2026-11-05T00:00:00Z',
          updatedAt: '2026-11-05T00:00:00Z',
          category: { id: 'cat-1', name: 'Vệ sinh', imageUrl: null },
        },
      });

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Dịch vụ diệt côn trùng tận gốc')).toBeOnTheScreen();
        expect(screen.queryByText('Dịch vụ tiện ích')).toBeNull();
      });
    });

    it('P2-04: safely falls back to default when serviceId is unknown and CatalogApi fails', async () => {
      const orderWithUnknownServiceId = {
        ...baseOrder,
        service: undefined,
        serviceName: undefined,
        serviceId: 'unknown-uuid-404',
        agreedScope: undefined,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithUnknownServiceId,
        statusCode: 200,
        message: 'OK',
      } as any);

      jest.spyOn(CatalogApi, 'getServiceById').mockRejectedValue(new Error('Service not found'));

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Dịch vụ tiện ích')).toBeOnTheScreen();
      });
    });

    it('P2-05: ignores empty string or generic label from server and resolves specific name via serviceId', async () => {
      const orderWithGenericServerName = {
        ...baseOrder,
        service: undefined,
        serviceName: 'Dịch vụ tiện ích',
        serviceId: '34ec7df5-20db-401e-804a-6feee5b48184', // Sửa máy lạnh
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithGenericServerName,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Sửa máy lạnh')).toBeOnTheScreen();
      });
    });

    it('P2-06: respects propServiceName when it belongs to current order and server has no specific name', async () => {
      const orderWithoutSpecificName = {
        ...baseOrder,
        service: undefined,
        serviceName: undefined,
        serviceId: undefined,
        agreedScope: undefined,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithoutSpecificName,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(
        <CustomerOrderDetailScreen
          orderId="ord-test-001"
          serviceName="Chăm sóc cây cảnh ban công"
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('Chăm sóc cây cảnh ban công')).toBeOnTheScreen();
      });
    });
  });

  describe('worker Profile Resolution (PR62-03-P2 / ORD-12)', () => {
    it('P2-WP-01: resolves worker profile directly via getWorkerProfile when order is from Matching with empty selectedBidId and empty recommendations', async () => {
      const orderFromMatching = {
        ...baseOrder,
        worker: undefined,
        workerName: undefined,
        selectedBidId: undefined,
        workerUserId: 'worker-match-uuid-999',
        serviceRequestId: 'req-converted-123',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderFromMatching,
        statusCode: 200,
        message: 'OK',
      } as any);

      // getCandidates returns converted_to_order with empty recommendations & bidding
      jest.spyOn(OrdersApi, 'getCandidates').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          requestId: 'req-converted-123',
          requestStatus: 'converted_to_order',
          bidding: { items: [], total: 0, status: 'closed' },
          matching: { recommendations: [], status: 'converted_to_order' },
        },
      } as any);

      const getWorkerProfileSpy = jest.spyOn(OrdersApi, 'getWorkerProfile').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          workerUserId: 'worker-match-uuid-999',
          fullName: 'Trần Văn Matching',
          avatarUrl: 'https://cdn.example.com/worker-match.jpg',
          averageRating: 4.95,
          completedOrderCount: 42,
          headline: 'Chuyên gia điện lạnh dân dụng',
        },
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(getWorkerProfileSpy).toHaveBeenCalledWith('worker-match-uuid-999');
        expect(screen.getByText('Trần Văn Matching')).toBeOnTheScreen();
        expect(screen.getByText('5.0')).toBeOnTheScreen();
        expect(screen.getByText(/42 đơn thành công/)).toBeOnTheScreen();
      });
    });

    it('P2-WP-02: resolves worker profile and merges phone number from selectedBidId on bid path', async () => {
      const orderFromBid = {
        ...baseOrder,
        worker: undefined,
        workerName: undefined,
        selectedBidId: 'bid-uuid-456',
        workerUserId: 'worker-bid-uuid-456',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderFromBid,
        statusCode: 200,
        message: 'OK',
      } as any);

      jest.spyOn(OrdersApi, 'getWorkerProfile').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          workerUserId: 'worker-bid-uuid-456',
          fullName: 'Lê Hoàng Thợ Thầu',
          avatarUrl: 'https://cdn.example.com/bid-worker.jpg',
          averageRating: 4.88,
          completedOrderCount: 50,
          phoneNumber: undefined,
        },
      } as any);

      jest.spyOn(OrdersApi, 'getBidDetail').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          id: 'bid-uuid-456',
          workerProfile: {
            fullName: 'Lê Hoàng Thợ Thầu',
            avatarUrl: 'https://cdn.example.com/bid-worker.jpg',
            averageRating: 4.88,
            completedOrderCount: 50,
            phoneNumber: '0988776655',
          },
        },
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Lê Hoàng Thợ Thầu')).toBeOnTheScreen();
      });
    });

    it('P2-WP-03: falls back safely to default when getWorkerProfile fails and no candidates/bids exist', async () => {
      const orderWithoutWorkerData = {
        ...baseOrder,
        worker: undefined,
        workerName: undefined,
        selectedBidId: undefined,
        workerUserId: 'worker-fail-uuid',
        serviceRequestId: undefined,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithoutWorkerData,
        statusCode: 200,
        message: 'OK',
      } as any);

      jest.spyOn(OrdersApi, 'getWorkerProfile').mockRejectedValue(new Error('Network error'));

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Thợ phụ trách')).toBeOnTheScreen();
        // Rating should not display fake 5.0
        expect(screen.queryByText('5.0')).toBeNull();
      });
    });

    it('P2-WP-04: safely renders worker profile with missing optional fields without fake data', async () => {
      const orderWithPartialWorker = {
        ...baseOrder,
        worker: undefined,
        workerName: undefined,
        selectedBidId: undefined,
        workerUserId: 'worker-new-uuid',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithPartialWorker,
        statusCode: 200,
        message: 'OK',
      } as any);

      jest.spyOn(OrdersApi, 'getWorkerProfile').mockResolvedValue({
        statusCode: 200,
        message: 'OK',
        data: {
          workerUserId: 'worker-new-uuid',
          fullName: 'Bùi Đức Mới Vào Nghề',
          avatarUrl: null,
          averageRating: null,
          ratingCount: 0,
          completedOrderCount: 0,
          phoneNumber: null,
        },
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Bùi Đức Mới Vào Nghề')).toBeOnTheScreen();
        expect(screen.queryByText('5.0')).toBeNull();
        expect(screen.getByText('Chưa có đánh giá')).toBeOnTheScreen();
        expect(screen.getByText('Chưa có dữ liệu đơn')).toBeOnTheScreen();
      });
    });

    it('P2-WP-05: prioritizes reliable order.worker snapshot when present', async () => {
      const orderWithSnapshot = {
        ...baseOrder,
        worker: {
          fullName: 'Vũ Snapshot Worker',
          rating: 4.75,
          completedJobsCount: 88,
          headline: 'Thợ sửa điện gia dụng',
        },
        workerUserId: 'worker-snapshot-uuid',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: orderWithSnapshot,
        statusCode: 200,
        message: 'OK',
      } as any);

      const getWorkerProfileSpy = jest.spyOn(OrdersApi, 'getWorkerProfile');

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Vũ Snapshot Worker')).toBeOnTheScreen();
        expect(screen.getByText('4.8')).toBeOnTheScreen();
        expect(screen.getByText(/88 đơn thành công/)).toBeOnTheScreen();
        expect(getWorkerProfileSpy).not.toHaveBeenCalled();
      });
    });
  });

  describe('order dispute flows (HG-82)', () => {
    it('shows 7-day warranty dispute button on completed order within window and submits dispute via modal', async () => {
      const completedTwoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
      const completedOrder = {
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: completedTwoDaysAgo,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: completedOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      const openDisputeSpy = jest.spyOn(OrdersApi, 'openDispute').mockResolvedValue({
        data: { ...completedOrder, status: 'disputed', disputeReason: 'Ống nước lại rò rỉ' },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      const disputeBtn = await screen.findByTestId('customer-open-dispute-btn');
      expect(disputeBtn).toBeOnTheScreen();

      fireEvent.press(disputeBtn);
      expect(await screen.findByTestId('order-dispute-modal')).toBeOnTheScreen();
      expect(screen.getByTestId('dispute-warranty-notice')).toBeOnTheScreen();

      fireEvent.changeText(screen.getByTestId('dispute-reason-input'), 'Ống nước lại rò rỉ sau khi thợ sửa xong.');
      fireEvent.press(screen.getByTestId('dispute-submit-btn'));

      await waitFor(() => {
        expect(openDisputeSpy).toHaveBeenCalledWith('ord-test-001', {
          reason: 'Ống nước lại rò rỉ sau khi thợ sửa xong.',
          category: 'service_quality',
          evidenceUrls: [],
        });
      });
    });

    it('hides warranty dispute button when completed order is past 7-day window', async () => {
      const completedNineDaysAgo = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
      const expiredOrder = {
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: completedNineDaysAgo,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: expiredOrder,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByText('Đơn hàng hoàn tất thành công!')).toBeOnTheScreen();
        expect(screen.getByTestId('customer-dispute-expired-note')).toBeOnTheScreen();
      });
      expect(screen.queryByTestId('customer-open-dispute-btn')).toBeNull();
    });

    it('displays dispute resolution note with refunded amount and blocks new dispute when fully refunded', async () => {
      const completedYesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const refundedOrder = {
        ...baseOrder,
        status: 'completed',
        paymentState: 'refunded',
        completedAt: completedYesterday,
        disputeResolutionNote: 'Chấp thuận hoàn 100% tiền cho khách hàng.',
        disputeResolvedAt: '2026-11-26T10:00:00Z',
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: refundedOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.spyOn(PaymentApi, 'getPaymentByOrder').mockResolvedValue({
        data: {
          ...testPayment,
          status: 'refunded',
          refundedAmount: '450000',
        },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByTestId('customer-dispute-resolution-card')).toBeOnTheScreen();
        expect(screen.getByText('Chấp thuận hoàn 100% tiền cho khách hàng.')).toBeOnTheScreen();
        expect(screen.getByTestId('dispute-refund-amount-text')).toHaveTextContent(/450\.000 đ/);
        expect(screen.getByTestId('customer-dispute-refunded-note')).toBeOnTheScreen();
      });
      expect(screen.queryByTestId('customer-open-dispute-btn')).toBeNull();
    });

    it('P2-03: hides warranty dispute button automatically when clock crosses 168h boundary', async () => {
      // Use the real notification clock; switching timer implementations can strand
      // pending React Query notifications in the following tests.
      const completedOrder = {
        ...baseOrder,
        status: 'completed',
        paymentState: 'paid',
        completedAt: new Date(Date.now() - (7 * 24 * 60 * 60 * 1000 - 4000)).toISOString(),
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: completedOrder,
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      expect(await screen.findByTestId('customer-open-dispute-btn', {}, { timeout: 3000 })).toBeOnTheScreen();

      await waitFor(() => {
        expect(screen.queryByTestId('customer-open-dispute-btn')).toBeNull();
        expect(screen.getByTestId('customer-dispute-expired-note')).toBeOnTheScreen();
      }, { timeout: 6000 });
    }, 12000);

    it('P2-05 & P2-06: does not let stale succeeded payment override refunded order, refetches payment on refresh, and separates non-dispute refund from dispute card', async () => {
      const completedYesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const nonDisputeRefundOrder = {
        ...baseOrder,
        status: 'completed',
        paymentState: 'refunded',
        completedAt: completedYesterday,
        disputeResolvedAt: null,
        disputeResolutionNote: null,
      };

      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: nonDisputeRefundOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      const paymentSpy = jest.spyOn(PaymentApi, 'getPaymentByOrder').mockResolvedValue({
        data: {
          ...testPayment,
          status: 'succeeded',
          refundedAmount: '200000',
        },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByTestId('customer-dispute-refunded-note')).toBeOnTheScreen();
        expect(screen.getByTestId('payment-card-refunded-row')).toBeOnTheScreen();
      });

      expect(screen.queryByTestId('customer-open-dispute-btn')).toBeNull();
      expect(screen.queryByTestId('customer-dispute-resolution-card')).toBeNull();

      const scrollView = screen.getByTestId('orders-customer-detail-screen');
      await act(async () => {
        scrollView.props.refreshControl.props.onRefresh();
      });

      await waitFor(() => {
        expect(paymentSpy).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('upfront payment before worker starts (HG-99)', () => {
    it('shows upfront pay button on created unpaid upfront_escrow order, hides cash in modal, and pays via wallet without confirming completion', async () => {
      const createdUnpaidOrder = {
        ...baseOrder,
        status: 'created',
        paymentState: 'unpaid',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: createdUnpaidOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({
        data: { ...testPayment, method: null, status: 'pending' },
        statusCode: 200,
        message: 'OK',
      } as any);
      const confirmSpy = jest.spyOn(OrdersApi, 'confirmCompletion');
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      const payBtn = await screen.findByTestId('customer-pay-upfront-btn');
      expect(payBtn).toHaveTextContent('Thanh toán đơn hàng');
      expect(screen.getByTestId('customer-cancel-order-btn')).toBeOnTheScreen();
      expect(screen.getByTestId('payment-card-helper-text')).toHaveTextContent(
        'Vui lòng thanh toán trước bằng Ví HandyGo để thợ có thể bắt đầu công việc.',
      );

      fireEvent.press(payBtn);

      expect(screen.getByTestId('order-payment-modal')).toBeOnTheScreen();
      expect(screen.queryByTestId('order-payment-cash')).toBeNull();
      await screen.findByText('Số dư sau thanh toán: 50.000 đ');

      fireEvent.press(screen.getByTestId('order-payment-confirm-btn'));

      await waitFor(() => {
        expect(PaymentApi.openPayment).toHaveBeenCalledWith({
          orderId: 'ord-test-001',
          method: 'point',
          expectedAmount: '450000',
        });
        expect(PaymentApi.payWithPoints).toHaveBeenCalledWith('payment-1');
        expect(alertSpy).toHaveBeenCalledWith(
          'Thành công',
          'Thanh toán thành công! Thợ có thể bắt đầu thực hiện công việc.',
        );
      });
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it.each(['created', 'confirmed'] as const)(
      'hides upfront pay CTA and ignores action=pay for legacy_postpaid order in %s status',
      async (status) => {
        jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'ord-test-001', action: 'pay' });
        const legacyOrder = {
          ...baseOrder,
          status,
          paymentState: 'unpaid',
          paymentFlow: 'legacy_postpaid',
        };
        jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
          data: legacyOrder,
          statusCode: 200,
          message: 'OK',
        } as any);

        try {
          render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

          await screen.findByTestId('customer-cancel-order-btn');
          expect(screen.queryByTestId('customer-pay-upfront-btn')).toBeNull();
          expect(screen.queryByTestId('payment-card-helper-text')).toBeNull();
          expect(screen.queryByTestId('order-payment-modal')).toBeNull();
        }
        finally {
          jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'ord-test-001' });
        }
      },
    );

    it('shows retry label when confirmed upfront_escrow order has failed payment state', async () => {
      const confirmedFailedOrder = {
        ...baseOrder,
        status: 'confirmed',
        paymentState: 'failed',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: confirmedFailedOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({
        data: { ...testPayment, method: 'point', status: 'failed' },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      const payBtn = await screen.findByTestId('customer-pay-upfront-btn');
      expect(payBtn).toHaveTextContent('Thử thanh toán lại');
    });

    it('hides upfront pay button when created/confirmed upfront_escrow order is already paid', async () => {
      const confirmedPaidOrder = {
        ...baseOrder,
        status: 'confirmed',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: confirmedPaidOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({
        data: { ...testPayment, method: 'point', status: 'succeeded' },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      await waitFor(() => {
        expect(screen.getByTestId('customer-cancel-order-btn')).toBeOnTheScreen();
        expect(screen.getByText('Đã thanh toán')).toBeOnTheScreen();
        expect(screen.getByTestId('payment-card-helper-text')).toHaveTextContent(
          'Đơn hàng đã được thanh toán trước. Tiền được giữ an toàn cho đến khi bạn nghiệm thu.',
        );
      });
      expect(screen.queryByTestId('customer-pay-upfront-btn')).toBeNull();
    });

    it('shows disabled processing button while upfront payment is processing', async () => {
      const createdPendingOrder = {
        ...baseOrder,
        status: 'created',
        paymentState: 'pending',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: createdPendingOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({
        data: { ...testPayment, method: 'point', status: 'processing' },
        statusCode: 200,
        message: 'OK',
      } as any);

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      const processingBtn = await screen.findByTestId('customer-payment-processing-btn');
      expect(processingBtn).toHaveTextContent('Đang xử lý thanh toán...');
      expect(screen.queryByTestId('customer-pay-upfront-btn')).toBeNull();
    });

    it('auto-opens upfront payment modal when navigated with action=pay param for upfront_escrow order', async () => {
      jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'ord-test-001', action: 'pay' });
      const createdUnpaidOrder = {
        ...baseOrder,
        status: 'created',
        paymentState: 'unpaid',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: createdUnpaidOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      jest.mocked(PaymentApi.getPaymentByOrder).mockResolvedValue({
        data: { ...testPayment, method: null, status: 'pending' },
        statusCode: 200,
        message: 'OK',
      } as any);

      try {
        render(<CustomerOrderDetailScreen orderId="ord-test-001" />);
        await waitFor(() => {
          expect(screen.getByTestId('order-payment-modal')).toBeOnTheScreen();
        });
        expect(screen.queryByTestId('order-payment-cash')).toBeNull();
      }
      finally {
        jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'ord-test-001' });
      }
    });

    it('confirms completion directly without reopening payment modal when awaiting order is already paid upfront', async () => {
      const awaitingPaidOrder = {
        ...baseOrder,
        status: 'awaiting_customer_confirmation',
        paymentState: 'paid',
        paymentFlow: 'upfront_escrow',
      };
      jest.spyOn(OrdersApi, 'getOrderDetail').mockResolvedValue({
        data: awaitingPaidOrder,
        statusCode: 200,
        message: 'OK',
      } as any);
      const confirmSpy = jest.spyOn(OrdersApi, 'confirmCompletion').mockResolvedValue({
        data: { ...awaitingPaidOrder, status: 'completed' },
        statusCode: 200,
        message: 'OK',
      } as any);
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

      render(<CustomerOrderDetailScreen orderId="ord-test-001" />);

      const confirmBtn = await screen.findByTestId('customer-confirm-completion-btn');
      expect(confirmBtn).toHaveTextContent('🎉 Xác Nhận Nghiệm Thu');

      fireEvent.press(confirmBtn);

      await waitFor(() => {
        expect(confirmSpy).toHaveBeenCalledWith('ord-test-001');
        expect(alertSpy).toHaveBeenCalledWith('Thành công', 'Nghiệm thu thành công! Đơn hàng đã hoàn tất.');
      });
      expect(screen.queryByTestId('order-payment-modal')).toBeNull();
      expect(PaymentApi.openPayment).not.toHaveBeenCalled();
      expect(PaymentApi.payWithPoints).not.toHaveBeenCalled();
    });
  });
});
