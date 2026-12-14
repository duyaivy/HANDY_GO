import * as React from 'react';
import { WorkerDetailScreen } from '@/features/catalog';
import { resetOrderTestSession, setOrderTestSession } from '@/features/orders/__tests__/order-test-session';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { CustomerOrderDetailScreen, CustomerOrdersScreen } from '@/features/orders/customer';
import { cleanup, fireEvent, render, screen } from '@/lib/test-utils';
import CustomerOrdersTabRoute from '../(tabs)/orders';
import CustomerOrderDetailRoute from '../orders/[id]';
import CustomerWorkerDetailRoute from '../workers/[id]';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockRouter = {
  push: mockPush,
  replace: mockReplace,
  back: mockBack,
};

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));

beforeEach(() => {
  setOrderTestSession();
  jest.spyOn(OrdersApi, 'getMyRequests').mockResolvedValue({ data: [], statusCode: 200, message: 'OK' });
  jest.spyOn(OrdersApi, 'getMyOrders').mockResolvedValue({ data: [], statusCode: 200, message: 'OK' });
});

afterEach(() => {
  void resetOrderTestSession();
  jest.restoreAllMocks();
  cleanup();
  jest.clearAllMocks();
  mockParams = {};
});

describe('activities feature skeleton and navigation flow', () => {
  describe('page 1: Activities (/customer/orders)', () => {
    it('renders Activities title, filter tabs, and Plumber (#224466) card', () => {
      render(<CustomerOrdersTabRoute />);

      // Title
      expect(screen.getByText('Hoạt động')).toBeOnTheScreen();

      // 5 Filter tabs: Đang tìm, Đang làm, Đang khiếu nại, Hoàn thành, Đã hủy
      expect(screen.getByText('Đang tìm')).toBeOnTheScreen();
      expect(screen.getByText('Đang làm')).toBeOnTheScreen();
      expect(screen.getByText('Đang khiếu nại')).toBeOnTheScreen();
      expect(screen.getByText('Hoàn thành')).toBeOnTheScreen();
      expect(screen.getByText('Đã hủy')).toBeOnTheScreen();
      expect(screen.queryByText('Đặt lại')).not.toBeOnTheScreen();
      expect(screen.queryByText('Tất cả')).not.toBeOnTheScreen();

      // Plumber order card
      expect(screen.getByText('Plumber')).toBeOnTheScreen();
      expect(screen.getByText('#224466')).toBeOnTheScreen();
      expect(screen.getByTestId('view-quotes-btn')).toBeOnTheScreen();
      expect(screen.getByText('View 1 quotes')).toBeOnTheScreen();
    });

    it('allows switching between filter tabs without route transition', () => {
      render(<CustomerOrdersScreen />);

      const inProcessTab = screen.getByTestId('activity-filter-tab-in-process');
      fireEvent.press(inProcessTab);

      const disputedTab = screen.getByTestId('activity-filter-tab-disputed');
      fireEvent.press(disputedTab);

      // Remains on Activities without calling router
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('navigates to Chi tiết đơn hàng when pressing "View 1 quotes"', () => {
      render(<CustomerOrdersScreen />);

      const viewQuotesBtn = screen.getByTestId('view-quotes-btn');
      fireEvent.press(viewQuotesBtn);

      expect(mockPush).toHaveBeenCalledWith('/customer/orders/224466');
    });
  });

  describe('page 2: Chi tiết đơn hàng (Plumber) (/customer/orders/[id])', () => {
    it('renders Chi tiết đơn hàng (Plumber) for order #224466 with worker section', () => {
      mockParams = { id: '224466' };
      render(<CustomerOrderDetailRoute />);

      expect(screen.getByText('Chi tiết đơn hàng (Plumber)')).toBeOnTheScreen();
      expect(screen.getByText('A CẢNH VĂN')).toBeOnTheScreen();
      expect(screen.getByTestId('worker-profile-btn')).toBeOnTheScreen();
      expect(screen.getByText('Xem hồ sơ')).toBeOnTheScreen();
    });

    it('navigates to Worker profile when pressing "Xem hồ sơ" button', () => {
      render(<CustomerOrderDetailScreen orderId="224466" />);

      const workerProfileBtn = screen.getByTestId('worker-profile-btn');
      fireEvent.press(workerProfileBtn);

      expect(mockPush).toHaveBeenCalledWith('/customer/workers/a-canh-van');
    });

    it('navigates back to Activities when pressing AppBar Back button', () => {
      render(<CustomerOrderDetailScreen orderId="224466" />);

      const backBtn = screen.getByTestId('app-bar-back-btn');
      fireEvent.press(backBtn);

      expect(mockBack).toHaveBeenCalled();
    });
  });

  describe('page 3: Hồ sơ thợ / Worker profile (A CẢNH VĂN) (/customer/workers/[id])', () => {
    it('renders Worker profile for A CẢNH VĂN', () => {
      mockParams = { id: 'a-canh-van' };
      render(<CustomerWorkerDetailRoute />);

      expect(screen.getByText('Hồ sơ thợ / Worker profile (A CẢNH VĂN)')).toBeOnTheScreen();
      expect(screen.getByText('A CẢNH VĂN')).toBeOnTheScreen();
      expect(screen.getByText('Chức năng đang được phát triển')).toBeOnTheScreen();
    });

    it('navigates back to Chi tiết đơn hàng when pressing AppBar Back button', () => {
      render(<WorkerDetailScreen workerId="a-canh-van" />);

      const backBtn = screen.getByTestId('app-bar-back-btn');
      fireEvent.press(backBtn);

      expect(mockBack).toHaveBeenCalled();
    });
  });

  describe('full 5-step navigation flow simulation', () => {
    it('executes the complete sequence: Activities -> Chi tiết đơn hàng -> Hồ sơ thợ -> Back -> Back', () => {
      // Step 1: User opens Activities screen
      const { unmount: unmountActivities } = render(<CustomerOrdersTabRoute />);
      expect(screen.getByText('Hoạt động')).toBeOnTheScreen();

      // Step 2: Press "View 1 quotes" on Plumber card (#224466) -> opens Chi tiết đơn hàng
      const viewQuotesBtn = screen.getByTestId('view-quotes-btn');
      fireEvent.press(viewQuotesBtn);
      expect(mockPush).toHaveBeenCalledWith('/customer/orders/224466');
      unmountActivities();

      // Step 3: Open Chi tiết đơn hàng (#224466) and press "Worker profile" -> opens Hồ sơ thợ
      mockParams = { id: '224466' };
      const { unmount: unmountQuoteDetail } = render(<CustomerOrderDetailRoute />);
      expect(screen.getByText('Chi tiết đơn hàng (Plumber)')).toBeOnTheScreen();
      const workerProfileBtn = screen.getByTestId('worker-profile-btn');
      fireEvent.press(workerProfileBtn);
      expect(mockPush).toHaveBeenCalledWith('/customer/workers/a-canh-van');
      unmountQuoteDetail();

      // Step 4: On Hồ sơ thợ (A CẢNH VĂN), press Back -> returns to Chi tiết đơn hàng
      mockParams = { id: 'a-canh-van' };
      const { unmount: unmountWorkerProfile } = render(<CustomerWorkerDetailRoute />);
      expect(screen.getByText('Hồ sơ thợ / Worker profile (A CẢNH VĂN)')).toBeOnTheScreen();
      const backOnWorkerBtn = screen.getByTestId('app-bar-back-btn');
      fireEvent.press(backOnWorkerBtn);
      expect(mockBack).toHaveBeenCalledTimes(1);
      unmountWorkerProfile();

      // Step 5: On Chi tiết đơn hàng, press Back -> returns to Activities
      mockParams = { id: '224466' };
      render(<CustomerOrderDetailRoute />);
      const backOnQuoteBtn = screen.getByTestId('app-bar-back-btn');
      fireEvent.press(backOnQuoteBtn);
      expect(mockBack).toHaveBeenCalledTimes(2);
    });
  });
});
