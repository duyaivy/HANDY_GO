import type { ChatConversation } from '../types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as React from 'react';
import { Alert } from 'react-native';
import { CandidatesApi } from '@/features/candidates/api/candidates.api';
import { candidateQueryKeys } from '@/features/candidates/hooks/candidate-query-keys';
import { OrdersApi } from '@/features/orders/api/orders.api';
import { ChatDealBar } from '../chat-deal-bar';
import { resolveLatestProposal } from '../resolve-latest-proposal';

const mockWorkerBid = {
  id: 'bid-111',
  serviceRequestId: 'req-001',
  workerId: 'worker-1',
  biddingRoundId: 'round-1',
  amount: 250000,
  message: 'Giá thương lượng',
  status: 'active',
  version: 1,
  submittedAt: '2026-11-16T10:00:00Z',
  revisionsCount: 0,
};

let mockMyBid: any = mockWorkerBid;
let mockRoundStatus: any = {
  status: 'open',
  isExpired: false,
  closesAt: new Date(Date.now() + 3600000).toISOString(),
};
let mockRoundStatusLoading = false;
let mockRoundStatusError = false;

jest.mock('@/features/bidding/hooks/use-worker-bidding', () => ({
  useMyBidForRequest: () => ({
    data: mockMyBid,
    isLoading: false,
  }),
  useReviseBid: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
  useRoundStatus: () => ({
    data: mockRoundStatus,
    isLoading: mockRoundStatusLoading,
    isError: mockRoundStatusError,
  }),
  useBidDetail: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
  }),
}));

let mockCandidatesBids: any[] = [];

jest.mock('@/features/candidates/api/candidates.api', () => ({
  CandidatesApi: { getCandidatesData: jest.fn() },
}));
jest.mock('@/services/sse/use-bidding-events', () => ({ useBiddingEvents: jest.fn() }));

jest.mock('@/features/orders/api/orders.api', () => ({
  OrdersApi: {
    getRequestDetail: jest.fn().mockResolvedValue({ data: { minimumBidPriceSnapshot: null } }),
    getProposalsForRequest: jest.fn().mockResolvedValue({ data: [] }),
    createProposal: jest.fn().mockResolvedValue({ data: { id: 'prop-1' } }),
  },
}));

const mockConversation: ChatConversation = {
  id: 'conv-1',
  requestId: 'req-001',
  orderId: null,
  customerId: 'customer-1',
  workerId: 'worker-1',
  customerName: 'Trần Thị Khách',
  workerName: 'Nguyễn Văn Thợ',
  serviceName: 'Sửa điện gia dụng',
  status: 'OPEN',
  lastSequence: '1',
  lastMessageAt: null,
  createdAt: '2026-11-16T10:00:00Z',
  updatedAt: '2026-11-16T10:00:00Z',
  permissions: { read: true, send: true, reason: null },
  readStates: [],
};

let queryClient: QueryClient;
function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('ChatDealBar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(OrdersApi.getRequestDetail).mockResolvedValue({
      statusCode: 200,
      message: 'OK',
      data: {
        id: mockConversation.requestId,
        requestCode: 'REQ',
        customerUserId: mockConversation.customerId,
        status: 'open_for_bidding',
        createdAt: mockConversation.createdAt,
        minimumBidPriceSnapshot: null,
      },
    });
    mockMyBid = mockWorkerBid;
    mockRoundStatus = {
      status: 'open',
      isExpired: false,
      closesAt: new Date(Date.now() + 3600000).toISOString(),
    };
    mockRoundStatusLoading = false;
    mockRoundStatusError = false;
    mockCandidatesBids = [
      {
        id: 'bid-111',
        sourceBidId: 'bid-111',
        workerUserId: 'worker-1',
        workerId: 'worker-1',
        amount: 250000,
        status: 'active',
      },
    ];
    jest.mocked(CandidatesApi.getCandidatesData).mockImplementation(async () => ({
      requestId: 'req-001',
      requestStatus: 'open_for_bidding',
      bidding: { status: 'open', total: mockCandidatesBids.length, page: 1, limit: 20, items: mockCandidatesBids },
      matching: { status: 'completed', displayLimit: 5, recommendations: [] },
      partial: false,
    }));
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    queryClient.clear();
  });

  it('renders "Đã chốt đơn hàng" when conversation has orderId', () => {
    const closedConv = { ...mockConversation, orderId: 'ord-123' };
    render(
      <ChatDealBar conversation={closedConv} userId="worker-1" />,
      { wrapper },
    );

    expect(screen.getByText('Đã chốt đơn hàng')).toBeTruthy();
    expect(screen.queryByTestId('deal-bar-adjust-bid-btn')).toBeNull();
    expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
  });

  describe('Worker perspective', () => {
    it('renders current bid amount and enabled "Điều chỉnh giá" button when round is open', () => {
      render(
        <ChatDealBar conversation={mockConversation} userId="worker-1" />,
        { wrapper },
      );

      expect(screen.getByText(/Báo giá của bạn:/)).toBeTruthy();
      expect(screen.getByText(/250\.000/)).toBeTruthy();
      const adjustBtn = screen.getByTestId('deal-bar-adjust-bid-btn');
      expect(adjustBtn).toBeTruthy();
      expect(adjustBtn.props.accessibilityState?.disabled).toBe(false);
      expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
    });

    it('opens adjust modal when clicking "Điều chỉnh giá"', () => {
      render(
        <ChatDealBar conversation={mockConversation} userId="worker-1" />,
        { wrapper },
      );

      fireEvent.press(screen.getByTestId('deal-bar-adjust-bid-btn'));
      expect(screen.getByText('Điều chỉnh báo giá')).toBeTruthy();
    });

    it('disables "Điều chỉnh giá" button when bidding round is closed', () => {
      mockRoundStatus = { status: 'closed', isExpired: false };
      render(
        <ChatDealBar conversation={mockConversation} userId="worker-1" />,
        { wrapper },
      );

      const adjustBtn = screen.getByTestId('deal-bar-adjust-bid-btn');
      expect(adjustBtn.props.accessibilityState?.disabled).toBe(true);
      expect(screen.getByText(/Phiên báo giá đã kết thúc/)).toBeTruthy();

      fireEvent.press(adjustBtn);
      expect(screen.queryByText('Điều chỉnh báo giá')).toBeNull();
    });

    it('disables "Điều chỉnh giá" button when bidding round is expired', () => {
      mockRoundStatus = { status: 'open', isExpired: true };
      render(
        <ChatDealBar conversation={mockConversation} userId="worker-1" />,
        { wrapper },
      );

      const adjustBtn = screen.getByTestId('deal-bar-adjust-bid-btn');
      expect(adjustBtn.props.accessibilityState?.disabled).toBe(true);
    });

    it('disables "Điều chỉnh giá" button when round status fails to verify (fail-closed)', () => {
      mockRoundStatusError = true;
      render(
        <ChatDealBar conversation={mockConversation} userId="worker-1" />,
        { wrapper },
      );

      const adjustBtn = screen.getByTestId('deal-bar-adjust-bid-btn');
      expect(adjustBtn.props.accessibilityState?.disabled).toBe(true);
    });
  });

  describe('Customer perspective', () => {
    it.each([
      [999, '999 đ', true],
      [1000, '1.000 đ', false],
      [1001, '1.001 đ', false],
      [1000.5, '1.000,5 đ', true],
    ])('validates and displays a %p VND bid on a legacy request', async (amount, display, disabled) => {
      mockCandidatesBids[0].amount = amount;
      render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
      expect(await screen.findByText('Giá báo tối thiểu 1.000 đ')).toBeTruthy();
      expect(screen.getByText(display)).toBeTruthy();
      const button = screen.getByTestId('deal-bar-select-worker-btn');
      if (disabled)
        expect(button).toBeDisabled();
      else
        expect(button).toBeEnabled();
    });

    it('blocks selection while pricing is unavailable and enables it after retry', async () => {
      jest.mocked(OrdersApi.getRequestDetail).mockRejectedValueOnce(new Error('Network unavailable'));
      render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
      const retry = await screen.findByRole('button', { name: 'Tải lại giá' });
      expect(screen.getByTestId('deal-bar-select-worker-btn')).toBeDisabled();
      fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
      expect(OrdersApi.createProposal).not.toHaveBeenCalled();
      fireEvent.press(retry);
      await waitFor(() => expect(screen.getByTestId('deal-bar-select-worker-btn')).not.toBeDisabled());
    });

    it('renders worker bid and "Chọn thợ này" button', async () => {
      render(
        <ChatDealBar conversation={mockConversation} userId="customer-1" />,
        { wrapper },
      );

      expect(await screen.findByText(/Báo giá thợ:/)).toBeTruthy();
      expect(screen.getByText(/250\.000/)).toBeTruthy();
      expect(screen.getByTestId('deal-bar-select-worker-btn')).toBeTruthy();
      expect(screen.queryByTestId('deal-bar-adjust-bid-btn')).toBeNull();
    });

    it('prompts confirmation and calls createProposal and onSendMessage when choosing worker', async () => {
      const mockSendMessage = jest.fn().mockResolvedValue(undefined);
      let alertConfirmHandler: (() => void) | undefined;
      (Alert.alert as jest.Mock).mockImplementation((_title, _message, buttons) => {
        const confirmBtn = buttons?.find((b: any) => b.text === 'Đồng ý' || b.text === 'Xác nhận' || b.style !== 'cancel');
        alertConfirmHandler = confirmBtn?.onPress;
      });

      render(
        <ChatDealBar
          conversation={mockConversation}
          userId="customer-1"
          onSendMessage={mockSendMessage}
        />,
        { wrapper },
      );

      expect(await screen.findByTestId('deal-bar-select-worker-btn')).toBeTruthy();
      fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
      expect(Alert.alert).toHaveBeenCalledWith(
        'Xác nhận chọn thợ',
        expect.stringContaining('250.000'),
        expect.any(Array),
      );

      // Trigger confirm
      await act(async () => {
        await alertConfirmHandler?.();
      });

      await waitFor(() => {
        expect(OrdersApi.createProposal).toHaveBeenCalledWith({
          serviceRequestId: 'req-001',
          workerUserId: 'worker-1',
          selectionSource: 'bid',
          sourceBidId: 'bid-111',
          agreedPrice: 250000,
          agreedScope: 'Sửa điện gia dụng',
          supersedesProposalId: undefined,
        });
      });

      expect(mockSendMessage).toHaveBeenCalledWith(
        expect.stringContaining('250.000'),
      );
    });

    it('renders "Đã gửi đề xuất" when a proposal already exists for this worker', async () => {
      (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
        data: [
          {
            id: 'prop-existing',
            workerUserId: 'worker-1',
            status: 'proposed',
            agreedPrice: 250000,
          },
        ],
      });

      render(
        <ChatDealBar conversation={mockConversation} userId="customer-1" />,
        { wrapper },
      );

      await waitFor(() => {
        expect(screen.getByText(/Đã gửi đề xuất/)).toBeTruthy();
      });
      expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
    });

    it('handles changes_requested proposal revision and includes supersedesProposalId', async () => {
      (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
        data: [
          {
            id: 'prop-rev-1',
            serviceRequestId: 'req-001',
            workerUserId: 'worker-1',
            status: 'changes_requested',
            revisionNo: 1,
            agreedPrice: 200000,
            responseNote: 'Vui lòng tăng phụ phí vật tư',
            createdAt: '2026-11-16T10:00:00Z',
          },
        ],
      });

      let alertConfirmHandler: (() => void) | undefined;
      (Alert.alert as jest.Mock).mockImplementation((_title, _message, buttons) => {
        const confirmBtn = buttons?.find((b: any) => b.text === 'Đồng ý');
        alertConfirmHandler = confirmBtn?.onPress;
      });

      render(
        <ChatDealBar conversation={mockConversation} userId="customer-1" />,
        { wrapper },
      );

      expect(await screen.findByText(/Thợ yêu cầu sửa đề xuất/)).toBeTruthy();
      expect(screen.getByText(/: "Vui lòng tăng phụ phí vật tư"/)).toBeTruthy();
      expect(screen.getByText('Gửi lại đề xuất')).toBeTruthy();

      fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));

      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
      expect(Alert.alert).toHaveBeenCalledWith(
        'Xác nhận gửi lại đề xuất',
        expect.stringContaining('250.000'),
        expect.any(Array),
      );

      await act(async () => {
        await alertConfirmHandler?.();
      });

      await waitFor(() => {
        expect(OrdersApi.createProposal).toHaveBeenCalledWith({
          serviceRequestId: 'req-001',
          workerUserId: 'worker-1',
          selectionSource: 'bid',
          sourceBidId: 'bid-111',
          agreedPrice: 250000,
          agreedScope: 'Sửa điện gia dụng',
          supersedesProposalId: 'prop-rev-1',
        });
      });
    });

    it('selects the latest revision when multiple revisions exist', async () => {
      (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
        data: [
          {
            id: 'prop-rev-1',
            workerUserId: 'worker-1',
            status: 'superseded',
            revisionNo: 1,
            createdAt: '2026-11-16T09:00:00Z',
          },
          {
            id: 'prop-rev-2',
            workerUserId: 'worker-1',
            status: 'changes_requested',
            revisionNo: 2,
            responseNote: 'Sửa lần 2',
            createdAt: '2026-11-16T10:00:00Z',
          },
        ],
      });

      let alertConfirmHandler: (() => void) | undefined;
      (Alert.alert as jest.Mock).mockImplementation((_title, _message, buttons) => {
        const confirmBtn = buttons?.find((b: any) => b.text === 'Đồng ý');
        alertConfirmHandler = confirmBtn?.onPress;
      });

      render(
        <ChatDealBar conversation={mockConversation} userId="customer-1" />,
        { wrapper },
      );

      expect(await screen.findByText(/Thợ yêu cầu sửa đề xuất/)).toBeTruthy();
      expect(screen.getByText(/: "Sửa lần 2"/)).toBeTruthy();

      fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());

      await act(async () => {
        await alertConfirmHandler?.();
      });

      await waitFor(() => {
        expect(OrdersApi.createProposal).toHaveBeenCalledWith(expect.objectContaining({
          supersedesProposalId: 'prop-rev-2',
        }));
      });
    });

    it('does not block customer selection when bidding round is closed during valid selection window', async () => {
      mockRoundStatus = { status: 'closed', isExpired: true };
      render(
        <ChatDealBar conversation={mockConversation} userId="customer-1" />,
        { wrapper },
      );

      expect(await screen.findByText(/Báo giá thợ:/)).toBeTruthy();
      const selectBtn = screen.getByTestId('deal-bar-select-worker-btn');
      expect(selectBtn).toBeTruthy();
      expect(selectBtn.props.accessibilityState?.disabled).toBe(false);
    });

    describe('Booking proposal selection & revision handling (P2)', () => {
      // 1. Revision 2 bị rejected, proposal mới revision 1 đang proposed → phải chọn proposal mới
      it('selects new proposed proposal (rev 1) over an older rejected revision (rev 2)', async () => {
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [
            {
              id: 'prop-old-1',
              workerUserId: 'worker-1',
              status: 'superseded',
              revisionNo: 1,
              createdAt: '2026-11-16T08:00:00Z',
            },
            {
              id: 'prop-old-2',
              workerUserId: 'worker-1',
              status: 'worker_rejected',
              supersedesProposalId: 'prop-old-1',
              revisionNo: 2,
              createdAt: '2026-11-16T08:30:00Z',
            },
            {
              id: 'prop-new-1',
              workerUserId: 'worker-1',
              status: 'proposed',
              revisionNo: 1,
              agreedPrice: 250000,
              createdAt: '2026-11-16T09:00:00Z',
            },
          ],
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        // UI must show "Đã gửi đề xuất" for prop-new-1, NOT "Chọn thợ này"
        expect(await screen.findByText(/Đã gửi đề xuất/)).toBeTruthy();
        expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
      });

      // 2. Revision 1 superseded, revision 2 changes_requested → gửi revision 3 với đúng supersedesProposalId
      it('creates revision 3 with supersedesProposalId pointing to revision 2 when changes_requested', async () => {
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [
            {
              id: 'prop-rev-1',
              serviceRequestId: 'req-001',
              workerUserId: 'worker-1',
              status: 'superseded',
              revisionNo: 1,
              createdAt: '2026-11-16T08:00:00Z',
            },
            {
              id: 'prop-rev-2',
              serviceRequestId: 'req-001',
              workerUserId: 'worker-1',
              status: 'changes_requested',
              supersedesProposalId: 'prop-rev-1',
              revisionNo: 2,
              agreedPrice: 200000,
              responseNote: 'Cần thương lượng lại giá',
              createdAt: '2026-11-16T09:00:00Z',
            },
          ],
        });

        let alertConfirmHandler: (() => void) | undefined;
        (Alert.alert as jest.Mock).mockImplementation((_title, _message, buttons) => {
          const confirmBtn = buttons?.find((b: any) => b.text === 'Đồng ý');
          alertConfirmHandler = confirmBtn?.onPress;
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        expect(await screen.findByText(/Thợ yêu cầu sửa đề xuất/)).toBeTruthy();
        expect(screen.getByText(/: "Cần thương lượng lại giá"/)).toBeTruthy();
        expect(screen.getByText('Gửi lại đề xuất')).toBeTruthy();

        fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));

        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith(
          'Xác nhận gửi lại đề xuất',
          expect.stringContaining('250.000'),
          expect.any(Array),
        ));

        await act(async () => {
          await alertConfirmHandler?.();
        });

        await waitFor(() => {
          expect(OrdersApi.createProposal).toHaveBeenCalledWith(expect.objectContaining({
            serviceRequestId: 'req-001',
            workerUserId: 'worker-1',
            supersedesProposalId: 'prop-rev-2',
          }));
        });
      });

      // 3. Proposal mới đang proposed → không cho gửi trùng
      it('disallows duplicate submission when an active proposal is proposed', async () => {
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [
            {
              id: 'prop-current',
              workerUserId: 'worker-1',
              status: 'proposed',
              agreedPrice: 250000,
              revisionNo: 1,
              createdAt: '2026-11-16T10:00:00Z',
            },
          ],
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        expect(await screen.findByText(/Đã gửi đề xuất/)).toBeTruthy();
        expect(screen.getByText(/Đang chờ thợ xác nhận nhận việc/)).toBeTruthy();
        expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
      });

      // 4. Proposal đã finalized → không cho tạo proposal mới
      it('shows "Đã chốt đơn hàng" and blocks proposal creation when proposal is finalized', async () => {
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [
            {
              id: 'prop-final',
              workerUserId: 'worker-1',
              status: 'finalized',
              agreedPrice: 250000,
              revisionNo: 2,
              finalizedAt: '2026-11-16T11:00:00Z',
              createdAt: '2026-11-16T10:00:00Z',
            },
          ],
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        expect(await screen.findByText('Đã chốt đơn hàng')).toBeTruthy();
        expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
        expect(screen.queryByText(/Đã gửi đề xuất/)).toBeNull();
      });

      // 5. Các proposal cũ có revisionNo lớn hơn proposal mới → không chọn nhầm
      it('does not pick an older proposal with higher revisionNo over a newer active proposal', async () => {
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [
            {
              id: 'prop-old-chain-rev5',
              workerUserId: 'worker-1',
              status: 'withdrawn',
              revisionNo: 5,
              createdAt: '2026-11-15T10:00:00Z',
            },
            {
              id: 'prop-new-chain-rev1',
              workerUserId: 'worker-1',
              status: 'proposed',
              revisionNo: 1,
              agreedPrice: 250000,
              createdAt: '2026-11-16T10:00:00Z',
            },
          ],
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        // Must pick prop-new-chain-rev1 ('proposed'), NOT prop-old-chain-rev5 ('withdrawn')
        expect(await screen.findByText(/Đã gửi đề xuất/)).toBeTruthy();
        expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
      });

      // 6. Trường hợp nhiều proposal có createdAt gần nhau → xử lý ổn định, không phụ thuộc thứ tự API
      it('resolves deterministically regardless of API response order for proposals with identical/close createdAt', async () => {
        const propA: any = {
          id: 'prop-A',
          workerUserId: 'worker-1',
          status: 'proposed',
          revisionNo: 1,
          createdAt: '2026-11-16T10:00:00.000Z',
          updatedAt: '2026-11-16T10:00:00.000Z',
        };
        const propB: any = {
          id: 'prop-B',
          workerUserId: 'worker-1',
          status: 'changes_requested',
          revisionNo: 1,
          createdAt: '2026-11-16T10:00:00.000Z',
          updatedAt: '2026-11-16T10:00:00.000Z',
        };

        const resultOrder1 = resolveLatestProposal([propA, propB], 'worker-1');
        const resultOrder2 = resolveLatestProposal([propB, propA], 'worker-1');

        expect(resultOrder1).toBeDefined();
        expect(resultOrder2).toBeDefined();
        // Since propA has status 'proposed' (priority 3) and propB has status 'changes_requested' (priority 2),
        // propA must win in both ordering permutations
        expect(resultOrder1?.id).toBe('prop-A');
        expect(resultOrder2?.id).toBe('prop-A');

        // Also verify in ChatDealBar component: API returning propB before propA still renders proposed UI
        (OrdersApi.getProposalsForRequest as jest.Mock).mockResolvedValueOnce({
          data: [propB, propA],
        });

        render(
          <ChatDealBar conversation={mockConversation} userId="customer-1" />,
          { wrapper },
        );

        expect(await screen.findByText(/Đã gửi đề xuất/)).toBeTruthy();
        expect(screen.queryByTestId('deal-bar-select-worker-btn')).toBeNull();
      });
    });
  });

  it('refreshes the displayed quote when bidding data is invalidated', async () => {
    render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
    expect(await screen.findByText('250.000 đ')).toBeTruthy();
    mockCandidatesBids = [{ ...mockCandidatesBids[0], amount: 300000, version: 2 }];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: candidateQueryKeys.byRequest('req-001') });
    });
    expect(await screen.findByText('300.000 đ')).toBeTruthy();
  });

  it('requires a new confirmation if the quote changes while the confirmation is open', async () => {
    let confirm: (() => Promise<void>) | undefined;
    jest.mocked(Alert.alert).mockImplementation((_title, _message, buttons) => {
      confirm = buttons?.find(button => button.text === 'Đồng ý')?.onPress as typeof confirm;
    });
    render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
    expect(await screen.findByTestId('deal-bar-select-worker-btn')).toBeTruthy();
    fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
    await waitFor(() => expect(confirm).toBeDefined());
    mockCandidatesBids = [{ ...mockCandidatesBids[0], amount: 300000, version: 2 }];
    await act(async () => {
      await confirm?.();
    });
    expect(OrdersApi.createProposal).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenLastCalledWith('Báo giá đã thay đổi', expect.stringContaining('300.000'));
  });

  it.each(['withdrawn', 'unavailable'])('does not submit stale quotes when bidding becomes %s', async (status) => {
    let confirm: (() => Promise<void>) | undefined;
    jest.mocked(Alert.alert).mockImplementation((_title, _message, buttons) => {
      confirm = buttons?.find(button => button.text === 'Đồng ý')?.onPress as typeof confirm;
    });
    render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
    expect(await screen.findByTestId('deal-bar-select-worker-btn')).toBeTruthy();
    fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
    await waitFor(() => expect(confirm).toBeDefined());
    if (status === 'unavailable') {
      jest.mocked(CandidatesApi.getCandidatesData).mockRejectedValue(new Error('offline'));
    }
    else {
      mockCandidatesBids = [{ ...mockCandidatesBids[0], status }];
    }
    await act(async () => {
      await confirm?.();
    });
    expect(OrdersApi.createProposal).not.toHaveBeenCalled();
  });

  it('does not create a proposal when the customer leaves during price verification', async () => {
    let confirm: (() => Promise<void>) | undefined;
    jest.mocked(Alert.alert).mockImplementation((_title, _message, buttons) => {
      confirm = buttons?.find(button => button.text === 'Đồng ý')?.onPress as typeof confirm;
    });
    const view = render(<ChatDealBar conversation={mockConversation} userId="customer-1" />, { wrapper });
    expect(await screen.findByTestId('deal-bar-select-worker-btn')).toBeTruthy();
    fireEvent.press(screen.getByTestId('deal-bar-select-worker-btn'));
    jest.mocked(CandidatesApi.getCandidatesData).mockImplementation((_id, _params, signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = confirm?.();
    });
    await waitFor(() => expect(CandidatesApi.getCandidatesData).toHaveBeenCalledTimes(2));
    view.unmount();
    await act(async () => {
      await pending;
    });
    expect(OrdersApi.createProposal).not.toHaveBeenCalled();
  });
});
