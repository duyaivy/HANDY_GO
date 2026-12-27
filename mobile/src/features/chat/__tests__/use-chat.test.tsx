import type { ChatMessage, MessageHistoryPage } from '../types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useConnectivity } from '@/lib/network/connectivity';
import { ApiError } from '@/services/api/api-error';
import { ChatApi } from '../chat-api';
import * as chatReadStore from '../chat-read-store';
import { useChat } from '../use-chat';

const mockListeners = new Map<string, (value: never) => void>();
let mockUserId = 'self';
let mockAuthenticated = true;
jest.mock('../chat-socket', () => ({
  chatSocket: {
    connected: () => true,
    onConnection: () => () => {},
    subscribe: (event: string, listener: (value: never) => void) => {
      mockListeners.set(event, listener);
      return () => mockListeners.delete(event);
    },
    request: jest.fn().mockResolvedValue({}),
  },
}));
jest.mock('../chat-api', () => ({
  ChatApi: {
    detail: jest.fn(),
    history: jest.fn(),
    read: jest.fn().mockResolvedValue({}),
  },
}));
jest.mock('@/stores/use-auth-store', () => ({
  useAuthStore: Object.assign(
    (selector: (state: unknown) => unknown) => selector({
      user: mockAuthenticated ? { id: mockUserId } : null,
      offlineCustomerId: mockAuthenticated ? null : mockUserId,
      isAuthenticated: mockAuthenticated,
    }),
    {
      getState: () => ({
        user: mockAuthenticated ? { id: mockUserId } : null,
        offlineCustomerId: mockAuthenticated ? null : mockUserId,
        isAuthenticated: mockAuthenticated,
      }),
    },
  ),
}));
function message(sequence: string): ChatMessage {
  return {
    id: sequence,
    sequence,
    conversationId: 'chat',
    senderId: 'peer',
    clientMessageId: sequence,
    messageType: 'TEXT',
    content: 'Hello',
    replyToId: null,
    reply: null,
    attachments: [],
    createdAt: new Date().toISOString(),
  };
}
function setup(visible: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useChat('chat', visible), { wrapper });
  return { ...view, queryClient };
}
beforeEach(() => {
  jest.clearAllMocks();
  mockListeners.clear();
  mockUserId = 'self';
  mockAuthenticated = true;
  useConnectivity.setState({ connected: undefined });
  chatReadStore.useChatReadStore.setState({ scope: null, ready: true, denied: new Set() });
  (ChatApi.detail as jest.Mock).mockResolvedValue({
    permissions: { read: true, send: true },
    readStates: [],
  });
  (ChatApi.history as jest.Mock).mockImplementation((_id, query) =>
    Promise.resolve({
      items: query?.afterSequence ? [] : [message('5')],
      nextBeforeSequence: null,
      nextAfterSequence: null,
      highWaterSequence: '5',
    }),
  );
});
afterEach(() => jest.restoreAllMocks());
it('fills missing persisted messages after an out-of-order socket delivery', async () => {
  const hook = setup(true);
  await waitFor(() => expect(hook.result.current.history.isSuccess).toBe(true));
  await waitFor(() =>
    expect(ChatApi.history).toHaveBeenCalledWith('chat', {
      afterSequence: '5',
    }),
  );
  (ChatApi.history as jest.Mock).mockResolvedValue({
    items: [message('6'), message('7')],
    nextAfterSequence: null,
    nextBeforeSequence: null,
    highWaterSequence: '7',
  });
  act(() => mockListeners.get('message.new')!(message('7') as never));
  await waitFor(() =>
    expect(hook.result.current.history.data?.contiguous).toBe('7'),
  );
  expect(
    hook.result.current.history.data?.items.map(item => item.sequence),
  ).toEqual(['5', '6', '7']);
  hook.unmount();
  hook.queryClient.clear();
});
it('never marks messages read while the conversation is not visible', async () => {
  const hook = setup(false);
  await waitFor(() => expect(hook.result.current.history.isSuccess).toBe(true));
  expect(ChatApi.read).not.toHaveBeenCalled();
  hook.unmount();
  hook.queryClient.clear();
});
it('marks persisted high water read only while focused in foreground', async () => {
  const original = AppState.currentState;
  AppState.currentState = 'active';
  const hook = setup(true);
  await waitFor(() => expect(ChatApi.read).toHaveBeenCalledWith('chat', '5'));
  hook.unmount();
  hook.queryClient.clear();
  AppState.currentState = original;
});

it('opens the saved text offline without a request or read receipt', async () => {
  mockAuthenticated = false;
  useConnectivity.setState({ connected: false });
  jest.spyOn(chatReadStore, 'readSavedChat').mockReturnValue({
    detail: undefined,
    history: { items: [message('9007199254740993')], before: '9007199254740993', contiguous: '9007199254740993' },
  });
  const hook = setup(true);
  expect(hook.result.current.history.data?.items[0].content).toBe('Hello');
  expect(hook.result.current.verifiedSend).toBe(false);
  await hook.result.current.older();
  expect(ChatApi.history).not.toHaveBeenCalled();
  expect(ChatApi.read).not.toHaveBeenCalled();
  hook.unmount();
  hook.queryClient.clear();
});

it('resumes after restart from the last complete persisted page', async () => {
  const base = '9007199254740993';
  const received = '9007199254740994';
  const missing = '9007199254740995';
  const newest = '9007199254740996';
  let persisted = { items: [message(base)], before: base, contiguous: base };
  jest.spyOn(chatReadStore, 'readSavedChat').mockImplementation(() => ({ detail: undefined, history: persisted }));
  jest.spyOn(chatReadStore, 'saveChatHistory').mockImplementation((_scope, _id, history) => {
    persisted = { ...history, before: history.before! };
  });

  let finishOldRequest!: (page: MessageHistoryPage) => void;
  const page = { items: [message(missing), message(newest)], nextBeforeSequence: null, nextAfterSequence: null, highWaterSequence: newest };
  (ChatApi.history as jest.Mock)
    .mockResolvedValueOnce({ ...page, items: [message(received)], nextAfterSequence: received })
    .mockImplementationOnce(() => new Promise<MessageHistoryPage>((resolve) => { finishOldRequest = resolve; }));
  const first = setup(true);
  await waitFor(() => expect(ChatApi.history).toHaveBeenCalledWith('chat', { afterSequence: received }));
  expect(persisted.contiguous).toBe(received);
  first.unmount();
  first.queryClient.clear();
  (ChatApi.history as jest.Mock).mockResolvedValue({ ...page, items: [] }).mockResolvedValueOnce(page);
  const restarted = setup(true);
  await waitFor(() => expect(restarted.result.current.history.data?.contiguous).toBe(newest));
  expect(restarted.result.current.history.data?.items.map(item => item.sequence)).toEqual([base, received, missing, newest]);
  await act(async () => finishOldRequest(page));
  restarted.unmount();
  restarted.queryClient.clear();
});

it('hides saved history when the server confirms access was revoked', async () => {
  jest.spyOn(chatReadStore, 'readSavedChat').mockReturnValue({
    detail: undefined,
    history: { items: [message('5')], before: null, contiguous: '5' },
  });
  (ChatApi.detail as jest.Mock).mockRejectedValue(new ApiError('NOT_FOUND', 'Missing', { statusCode: 404, code: 'CONVERSATION_NOT_FOUND' }));
  const hook = setup(true);
  await waitFor(() => expect(hook.result.current.deniedRead).toBe(true));
  expect(hook.result.current.history.data).toBeUndefined();
  expect(ChatApi.read).not.toHaveBeenCalled();
  hook.unmount();
  hook.queryClient.clear();
});

it('ignores a history response after leaving the account that requested it', async () => {
  let complete!: (page: MessageHistoryPage) => void;
  const save = jest.spyOn(chatReadStore, 'saveChatHistory');
  (ChatApi.history as jest.Mock).mockImplementation(() => new Promise<MessageHistoryPage>((resolve) => {
    complete = resolve;
  }));
  const hook = setup(true);
  await waitFor(() => expect(ChatApi.history).toHaveBeenCalled());
  mockUserId = 'other-account';
  await act(async () => complete({ items: [message('5')], nextBeforeSequence: null, nextAfterSequence: null, highWaterSequence: '5' }));
  expect(save).not.toHaveBeenCalled();
  expect(hook.result.current.history.data).toBeUndefined();
  hook.unmount();
  hook.queryClient.clear();
});
