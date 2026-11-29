import type { BidDetail } from '../api/worker-bidding.api';
import type { DiscoverableJobItem } from '../api/worker-discovery.api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/services/api/api-error';
import { WorkerBidModal } from '../components/worker-bid-modal';

const mockRevise = jest.fn();
const mockSubmit = jest.fn();
const mockRefetchPricing = jest.fn();
let mockRevisionsCount = 0;
let mockExisting = true;
let mockMinimum: number | null | undefined = 150000;
let mockPricingLoaded = true;
jest.mock('@/features/orders/hooks/use-request-pricing', () => ({
  ...jest.requireActual('@/features/orders/hooks/use-request-pricing'),
  useRequestPricing: () => ({
    data: mockPricingLoaded ? { minimum: mockMinimum, aiMin: 200000, aiMax: 350000 } : undefined,
    refetch: mockRefetchPricing,
  }),
}));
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
  mockMinimum = 150000;
  mockPricingLoaded = true;
  mockRevise.mockResolvedValue({});
  mockSubmit.mockResolvedValue({});
});

it('fills the selected suggestion and submits that amount as a revision', async () => {
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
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
  expect(screen.getByText('Giá báo tối thiểu 150.000 đ')).toBeTruthy();
  expect(screen.getByText('Khoảng giá AI tham khảo 200.000 đ–350.000 đ')).toBeTruthy();
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  fireEvent.changeText(input, '149999');
  expect(screen.getByText(/Mức báo giá không được thấp hơn/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Gửi báo giá' })).toBeDisabled();
  fireEvent.changeText(input, '150000');
  fireEvent.press(screen.getByRole('button', { name: 'Gửi báo giá' }));
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 150000 })));
});

it.each([null, undefined])('uses the legacy floor only after pricing loads with a %s minimum', async (minimum) => {
  mockExisting = false;
  mockMinimum = minimum;
  mockPricingLoaded = false;
  const modal = () => <WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />;
  const { rerender } = render(modal());
  const input = screen.getByPlaceholderText('Nhập số tiền (VD: 250000)');
  const button = () => screen.getByRole('button', { name: 'Gửi báo giá' });
  fireEvent.changeText(input, '1000');
  expect(screen.getByText('Đang kiểm tra giá của yêu cầu…')).toBeTruthy();
  expect(button()).toBeDisabled();
  expect(screen.queryByText(/Giá báo tối thiểu/)).toBeNull();

  mockPricingLoaded = true;
  rerender(modal());
  expect(screen.getByText('Giá báo tối thiểu 1.000 đ')).toBeTruthy();
  fireEvent.changeText(input, '500');
  expect(button()).toBeDisabled();
  fireEvent.press(button());
  expect(mockSubmit).not.toHaveBeenCalled();
  fireEvent.changeText(input, '1000');
  fireEvent.press(button());
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 1000 })));
});

it('refreshes request pricing and displays the API floor if the client has legacy data', async () => {
  mockMinimum = null;
  mockRevise.mockRejectedValueOnce(new ApiError('VALIDATION_ERROR', 'Below minimum', {
    code: 'BID_PRICE_BELOW_MINIMUM',
    details: { minimumAllowedPrice: 300000 },
  }));
  render(<WorkerBidModal visible onClose={jest.fn()} request={{ id: 'request' } as DiscoverableJobItem} />);
  expect(screen.getByText('Giá báo tối thiểu 1.000 đ')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Cập nhật báo giá' }));
  expect(await screen.findByText('Giá báo tối thiểu 300.000 đ')).toBeTruthy();
  expect(mockRefetchPricing).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Cập nhật báo giá' })).toBeDisabled();
});
