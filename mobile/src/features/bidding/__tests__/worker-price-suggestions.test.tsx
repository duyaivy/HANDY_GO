import type { BidDetail } from '../api/worker-bidding.api';
import type { DiscoverableJobItem } from '../api/worker-discovery.api';
import type { ServiceRequest } from '@/features/orders/types/order.types';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { fireEvent, render, screen, waitFor } from '@/lib/test-utils';
import { ApiError } from '@/services/api/api-error';
import { WorkerBidModal } from '../components/worker-bid-modal';

const mockRevise = jest.fn();
const mockSubmit = jest.fn();
let mockRevisionsCount = 0;
let mockExisting = true;
const request: ServiceRequest = {
  id: 'request',
  requestCode: 'REQ',
  customerUserId: 'customer',
  status: 'open_for_bidding',
  createdAt: '2026-11-16T10:00:00Z',
  minimumBidPriceSnapshot: 150000,
  aiRefPriceMin: 200000,
  aiRefPriceMax: 350000,
};
jest.mock('../hooks/use-worker-bidding', () => ({
  useRoundStatus: () => ({ data: { status: 'open' } }),
  useMyBidForRequest: () => ({ data: mockExisting
    ? {
        id: 'bid',
        status: 'active',
        amount: 250000,
        version: 2,
        revisionsCount: mockRevisionsCount,
      } as BidDetail
    : undefined }),
  useSubmitBid: () => ({ isPending: false, mutateAsync: mockSubmit }),
  useReviseBid: () => ({ isPending: false, mutateAsync: mockRevise }),
  useWithdrawBid: () => ({ isPending: false }),
}));
jest.mock('../hooks/use-deadline-clock', () => ({
  useDeadlineClock: () => ({ now: 1 }),
  isBeforeDeadline: () => true,
}));
jest.mock('@/features/chat/chat-entry', () => ({ ChatEntry: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockRevisionsCount = 0;
  mockExisting = true;
  jest.spyOn(OrdersApi, 'getRequestDetail').mockResolvedValue({ statusCode: 200, message: 'OK', data: request });
  mockRevise.mockResolvedValue({});
  mockSubmit.mockResolvedValue({});
});

afterEach(() => jest.restoreAllMocks());

it('fills the selected suggestion and submits that amount as a revision', async () => {
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  await screen.findByText('Giá báo tối thiểu 150.000 đ');
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  fireEvent.changeText(input, '23');
  fireEvent.press(screen.getByRole('button', { name: 'Chọn giá 230.000 đ' }));
  expect(input).toHaveDisplayValue('230000');
  expect(mockRevise).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Cập nhật báo giá'));
  await waitFor(() => expect(mockRevise).toHaveBeenCalledWith({
    bidId: 'bid',
    payload: { version: 2, amount: 230000, message: undefined },
  }));
});

it('prevents quick price changes after the revision limit', () => {
  mockRevisionsCount = 5;
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  expect(screen.queryByRole('button', { name: /Chọn giá/ })).toBeNull();
});

it('shows the required floor separately from AI guidance and enables a bid at the floor', async () => {
  mockExisting = false;
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  expect(await screen.findByText('Giá báo tối thiểu 150.000 đ')).toBeTruthy();
  expect(screen.getByText('Khoảng giá AI tham khảo 200.000 đ–350.000 đ')).toBeTruthy();
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  fireEvent.changeText(input, '149999');
  expect(screen.getByText(/Mức báo giá không được thấp hơn/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Gửi báo giá' })).toBeDisabled();
  fireEvent.changeText(input, '150000');
  fireEvent.press(screen.getByRole('button', { name: 'Gửi báo giá' }));
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 150000 })));
});

it.each([undefined, '1500.5'])('blocks unavailable pricing (%s), then accepts explicit legacy pricing on retry', async (minimumBidPriceSnapshot) => {
  mockExisting = false;
  jest.mocked(OrdersApi.getRequestDetail).mockResolvedValueOnce({
    statusCode: 200,
    message: 'OK',
    data: { ...request, minimumBidPriceSnapshot },
  }).mockResolvedValue({
    statusCode: 200,
    message: 'OK',
    data: { ...request, minimumBidPriceSnapshot: null },
  });

  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  const button = () => screen.getByRole('button', { name: 'Gửi báo giá' });
  fireEvent.changeText(input, '1000');
  expect(screen.getByText('Đang kiểm tra giá của yêu cầu…')).toBeTruthy();
  expect(button()).toBeDisabled();
  expect(screen.queryByText(/Giá báo tối thiểu/)).toBeNull();

  fireEvent.press(await screen.findByRole('button', { name: 'Tải lại giá' }));
  expect(await screen.findByText('Giá báo tối thiểu 1.000 đ')).toBeTruthy();
  fireEvent.changeText(input, '999');
  expect(button()).toBeDisabled();
  fireEvent.changeText(input, '1000.5');
  expect(input).toHaveDisplayValue('1000.5');
  expect(button()).toBeDisabled();
  expect(mockSubmit).not.toHaveBeenCalled();
  fireEvent.changeText(input, '1000');
  fireEvent.press(button());
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 1000 })));
});

it('refreshes request pricing and displays the API floor if the client has legacy data', async () => {
  jest.mocked(OrdersApi.getRequestDetail).mockResolvedValue({
    statusCode: 200,
    message: 'OK',
    data: { ...request, minimumBidPriceSnapshot: null },
  });
  mockRevise.mockRejectedValueOnce(new ApiError('VALIDATION_ERROR', 'Below minimum', {
    code: 'BID_PRICE_BELOW_MINIMUM',
    details: { minimumAllowedPrice: 300000 },
  }));
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  expect(await screen.findByText('Giá báo tối thiểu 1.000 đ')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
  expect(await screen.findByText('Giá báo tối thiểu 300.000 đ')).toBeTruthy();
  expect(OrdersApi.getRequestDetail).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Cập nhật báo giá' })).toBeDisabled();
});

it('uses the live inspection floor instead of the base snapshot', async () => {
  mockExisting = false;
  jest.mocked(OrdersApi.getRequestDetail).mockResolvedValue({
    statusCode: 200,
    message: 'OK',
    data: { ...request, inspectionPolicyVersion: 'inspection-v1', inspectionFee: '400000', minimumAllowedPrice: '400000' },
  });
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  await screen.findByText('Giá báo tối thiểu 400.000 đ');
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  fireEvent.changeText(input, '399999');
  expect(screen.getByRole('button', { name: 'Gửi báo giá' })).toBeDisabled();
});
