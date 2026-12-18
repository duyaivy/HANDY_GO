import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/use-auth-store';
import { PaymentApi } from '../api/payment.api';
import { WalletApi } from '../api/wallet.api';
import { workerFinancialSummary } from '../utils/worker-financial-summary';
import { walletQueryKeys } from './wallet-query-keys';

const RECENT_TRANSACTIONS_LIMIT = 5;
const PREVIEW_PAGE_LIMIT = 100;

export type PendingSettlementState
  = | { status: 'loading'; amount: null }
    | { status: 'ready'; amount: string }
    | { status: 'unavailable'; amount: null };

export function useWorkerEscrowSummary() {
  const userId = useAuthStore.use.user()?.id ?? null;
  const query = useQuery({
    queryKey: walletQueryKeys.workerEscrowSummary(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!userId)
        throw new Error('Vui lòng đăng nhập để xem thu nhập.');
      if (typeof PaymentApi.getMyEscrowSummary !== 'function')
        throw new Error('Escrow summary endpoint unavailable');
      const res = await PaymentApi.getMyEscrowSummary(signal);
      if (signal.aborted)
        throw new Error('Request cancelled');
      const pendingSettlement = res?.data?.pendingSettlement;
      if (typeof pendingSettlement !== 'string' || !/^\d+$/.test(pendingSettlement))
        throw new Error('Dữ liệu chờ giải ngân không hợp lệ.');
      return res.data;
    },
  });
  return { ...query, isAuthenticated: Boolean(userId) };
}

export function resolvePendingSettlementState(
  escrowQuery: Pick<ReturnType<typeof useWorkerEscrowSummary>, 'data' | 'isPending' | 'isAuthenticated'>,
  financialsQuery: Pick<ReturnType<typeof useWorkerFinancials>, 'data' | 'isPending'>,
): PendingSettlementState {
  if (!escrowQuery.isAuthenticated)
    return { status: 'unavailable', amount: null };
  if (escrowQuery.data)
    return { status: 'ready', amount: escrowQuery.data.pendingSettlement };
  if (escrowQuery.isPending)
    return { status: 'loading', amount: null };
  if (financialsQuery.data?.summary)
    return { status: 'ready', amount: financialsQuery.data.summary.pendingSettlement };
  if (financialsQuery.isPending)
    return { status: 'loading', amount: null };
  return { status: 'unavailable', amount: null };
}

export function useWorkerFinancials() {
  const userId = useAuthStore.use.user()?.id ?? null;
  const query = useQuery({
    queryKey: walletQueryKeys.workerFinancials(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      if (!userId)
        throw new Error('Vui lòng đăng nhập để xem thu nhập.');
      // Bounded single-page fetch to avoid N+1 requests scanning all historical pages on mobile client.
      const [paymentsRes, transactionsRes] = await Promise.all([
        PaymentApi.getMyPayments({ page: 1, limit: PREVIEW_PAGE_LIMIT }, signal),
        WalletApi.getMyTransactions({ page: 1, limit: PREVIEW_PAGE_LIMIT }, signal),
      ]);
      if (signal.aborted)
        throw new Error('Request cancelled');
      const paymentPage = paymentsRes.data;
      const transactionPage = transactionsRes.data;
      const complete = [paymentPage, transactionPage].every(page =>
        page.page === 1
        && page.totalPages === Math.ceil(page.total / page.limit)
        && page.total === page.items.length
        && page.total === new Set(page.items.map(item => item.id)).size,
      );
      return {
        summary: complete ? workerFinancialSummary(paymentPage.items, transactionPage.items, { userId }) : null,
        transactions: transactionPage.items.slice(0, RECENT_TRANSACTIONS_LIMIT),
      };
    },
  });
  return { ...query, isAuthenticated: Boolean(userId) };
}
