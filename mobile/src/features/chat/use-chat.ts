import type { HistoryCache } from './message-cache';
import type {
  ChatConversation,
  ChatMessage,
  MessageListQuery,
  MessageSendInput,
  MessageSendResult,
} from './types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ChatApi } from './chat-api';
import { denyChatRead, isChatReadDenied, readSavedChat, saveChatDetail, saveChatHistory, useChatReadStore } from './chat-read-store';
import { chatSocket } from './chat-socket';
import { contiguousSequence, mergeMessages } from './message-cache';
import { useChatReadAccess } from './use-chat-read-access';

export function useChat(conversationId: string, visible: boolean) {
  const { userId, online, opening, scope, denied, current, canRequest } = useChatReadAccess();
  const queryClient = useQueryClient();
  const key = useMemo(() => ['chat', userId, conversationId, 'history'], [userId, conversationId]);
  const detailKey = useMemo(() => ['chat', userId, conversationId, 'detail'], [userId, conversationId]);
  const socketConnected = useSyncExternalStore(useCallback(listener => chatSocket.onConnection(listener), []), chatSocket.connected, () => false);
  const deniedRead = denied.has(conversationId);
  const [typing, setTyping] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const lastTyping = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sync = useMemo(() => ({
    task: null as Promise<void> | null,
    pending: [] as ChatMessage[],
    key,
    current,
  }), [key, current]);
  const enabled = online && !opening && Boolean(conversationId) && !deniedRead;
  const connected = enabled && socketConnected;
  const isAllowed = useCallback(() => sync.current() && !useChatReadStore.getState().denied.has(conversationId), [sync, conversationId]);

  const revoke = useCallback(() => {
    if (isAllowed()) {
      denyChatRead(scope, conversationId);
      void queryClient.cancelQueries({ queryKey: ['chat', userId, conversationId] });
      queryClient.removeQueries({ queryKey: ['chat', userId, conversationId] });
      void queryClient.invalidateQueries({ queryKey: ['chat', userId, 'list'] });
    }
  }, [isAllowed, scope, conversationId, queryClient, userId]);
  const handleDenied = useCallback((error: unknown) => {
    if (isChatReadDenied(error))
      revoke();
  }, [revoke]);

  const fetchHistory = async (query: MessageListQuery = {}, signal?: AbortSignal) => {
    if (!isAllowed() || !canRequest())
      throw new Error('Chat is unavailable');
    try {
      const page = await ChatApi.history(conversationId, query);
      if (!isAllowed() || signal?.aborted)
        throw new Error('Chat request cancelled');
      return page;
    }
    catch (error) {
      if (!signal?.aborted)
        handleDenied(error);
      throw error;
    }
  };

  const detail = useQuery({
    queryKey: detailKey,
    enabled,
    retry: (attempt, error) => !isChatReadDenied(error) && attempt < 1,
    queryFn: async ({ signal }) => {
      if (!isAllowed() || !canRequest())
        throw new Error('Chat is unavailable');
      try {
        const data = await ChatApi.detail(conversationId);
        if (!isAllowed() || signal.aborted)
          throw new Error('Chat request cancelled');
        if (data.permissions.read === false) {
          revoke();
          throw new Error('Chat access revoked');
        }
        saveChatDetail(scope, data);
        return data;
      }
      catch (error) {
        if (!signal.aborted)
          handleDenied(error);
        throw error;
      }
    },
    refetchInterval: visible ? 15000 : false,
  });
  const history = useQuery({
    queryKey: key,
    enabled,
    retry: (attempt, error) => !isChatReadDenied(error) && attempt < 1,
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<HistoryCache> => {
      const saved = readSavedChat(scope, conversationId)?.history;
      if (saved)
        return saved;
      const page = await fetchHistory({}, signal);
      const next = {
        items: page.items,
        before: page.nextBeforeSequence,
        contiguous: page.items.at(-1)?.sequence ?? '0',
      };
      saveChatHistory(scope, conversationId, next);
      return next;
    },
  });

  const merge = useCallback((incoming: ChatMessage[], older?: string | null) => {
    if (!isAllowed())
      return;
    const previous = queryClient.getQueryData<HistoryCache>(sync.key);
    if (!previous) {
      sync.pending = mergeMessages(sync.pending, incoming);
      return;
    }
    if (!incoming.length && older === undefined)
      return previous;
    const items = mergeMessages(previous.items, incoming);
    const next = {
      items,
      before: older === undefined ? previous.before : older,
      contiguous: contiguousSequence(previous.contiguous, items),
    };
    saveChatHistory(scope, conversationId, next);
    queryClient.setQueryData(sync.key, next);
    return next;
  }, [isAllowed, queryClient, sync, scope, conversationId]);

  const refetchDetail = detail.refetch;
  const synchronize = () => {
    if (sync.task)
      return sync.task;
    if (!isAllowed() || !canRequest() || !queryClient.getQueryData(key))
      return;
    sync.task = (async () => {
      try {
        let stalled = false;
        for (;;) {
          const cached = queryClient.getQueryData<HistoryCache>(key);
          if (!cached)
            break;
          const page = await fetchHistory({ afterSequence: cached.contiguous });
          const merged = merge(page.items);
          if (!merged)
            break;
          const newest = merged.items.at(-1)?.sequence ?? '0';
          const target = BigInt(newest) > BigInt(page.highWaterSequence) ? newest : page.highWaterSequence;
          if (!page.nextAfterSequence && BigInt(merged.contiguous) >= BigInt(target))
            break;
          // A socket event can arrive after the server takes its history snapshot.
          if (merged.contiguous === cached.contiguous) {
            if (stalled)
              throw new Error('History synchronization stalled');
            stalled = true;
          }
          else {
            stalled = false;
          }
        }
        if (isAllowed()) {
          setSyncError(false);
          if (canRequest())
            void refetchDetail({ cancelRefetch: false });
        }
      }
      catch {
        if (isAllowed())
          setSyncError(true);
      }
    })().finally(() => {
      sync.task = null;
    });
    return sync.task;
  };
  const syncRef = useRef(synchronize);
  syncRef.current = synchronize;

  useEffect(() => {
    if (!enabled || !visible)
      return;
    const message = chatSocket.subscribe('message.new', (item) => {
      if (item.conversationId !== conversationId)
        return;
      const cached = merge([item]);
      if (cached && BigInt(cached.contiguous) < BigInt(item.sequence))
        void syncRef.current();
    });
    const read = chatSocket.subscribe('message.read.updated', (state) => {
      if (state.conversationId === conversationId && isAllowed() && canRequest())
        void refetchDetail();
    });
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const unsubscribeTyping = chatSocket.subscribe('typing.update', (event) => {
      if (event.conversationId !== conversationId || event.userId === userId || !isAllowed())
        return;
      clearTimeout(expiry);
      const remaining = Math.min(5000, Date.parse(event.expiresAt) - Date.now());
      setTyping(event.isTyping && remaining > 0);
      if (event.isTyping)
        expiry = setTimeout(() => setTyping(false), Math.max(0, remaining));
    });
    return () => {
      clearTimeout(expiry);
      if (idleTimer.current)
        clearTimeout(idleTimer.current);
      message();
      read();
      unsubscribeTyping();
    };
  }, [enabled, visible, userId, conversationId, merge, refetchDetail, isAllowed, canRequest]);

  useEffect(() => {
    if (enabled && visible && history.isSuccess) {
      if (sync.pending.length) {
        merge(sync.pending);
        sync.pending = [];
      }
      void syncRef.current();
    }
  }, [enabled, history.isSuccess, connected, visible, sync, merge]);

  useEffect(() => {
    if (!connected || !visible)
      return;
    void chatSocket.request<{ conversation: ChatConversation }>('conversation.join', { conversationId })
      .then((data) => {
        if (data?.conversation?.permissions.read === false)
          revoke();
      })
      .catch(handleDenied);
    return () => {
      void chatSocket.request('typing.stop', { conversationId }).catch(() => {});
      void chatSocket.request('conversation.leave', { conversationId }).catch(() => {});
    };
  }, [connected, visible, conversationId, revoke, handleDenied]);

  const latest = history.data?.contiguous;
  useEffect(() => {
    if (!enabled || !visible || AppState.currentState !== 'active' || !latest
      || latest === '0' || !detail.isSuccess || !isAllowed() || !canRequest()) {
      return;
    }
    void ChatApi.read(conversationId, latest).then(() => {
      if (isAllowed())
        void queryClient.invalidateQueries({ queryKey: ['chat', userId, 'list'] });
    }).catch(handleDenied);
  }, [enabled, visible, latest, connected, detail.isSuccess, conversationId, queryClient, userId, isAllowed, canRequest, handleDenied]);

  const saved = !deniedRead && userId && !opening && (!detail.data || !history.data)
    ? readSavedChat(scope, conversationId)
    : undefined;
  return {
    detail: { ...detail, data: deniedRead ? undefined : detail.data ?? saved?.detail },
    history: { ...history, data: deniedRead ? undefined : history.data ?? saved?.history },
    typing: connected && visible && typing,
    connected,
    online,
    deniedRead,
    opening,
    verifiedSend: enabled && detail.data?.permissions.send === true,
    syncError,
    fetchHistory,
    refresh: async () => {
      if (!enabled)
        return;
      await Promise.all([
        refetchDetail(),
        queryClient.getQueryData(key) ? synchronize() : history.refetch(),
      ]);
    },
    older: async () => {
      const cached = queryClient.getQueryData<HistoryCache>(key);
      if (!enabled || !cached?.before)
        return;
      const page = await fetchHistory({ beforeSequence: cached.before });
      if (queryClient.getQueryData<HistoryCache>(key)?.before === cached.before)
        merge(page.items, page.nextBeforeSequence);
    },
    stopTyping: () => {
      if (idleTimer.current)
        clearTimeout(idleTimer.current);
      void chatSocket.request('typing.stop', { conversationId }).catch(() => {});
    },
    type: () => {
      if (!connected || !visible || !detail.data?.permissions.send || !isAllowed())
        return;
      if (Date.now() - lastTyping.current > 2500) {
        lastTyping.current = Date.now();
        void chatSocket.request('typing.start', { conversationId }).catch(() => {});
      }
      if (idleTimer.current)
        clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        void chatSocket.request('typing.stop', { conversationId }).catch(() => {});
      }, 1500);
    },
    send: async (input: MessageSendInput) => {
      if (!connected || !isAllowed() || !canRequest())
        throw new Error('Chat is unavailable');
      try {
        const result = await chatSocket.request<MessageSendResult>('message.send', input);
        if (!isAllowed())
          throw new Error('Session changed');
        const cached = merge([result.message]);
        if (cached && BigInt(cached.contiguous) < BigInt(result.message.sequence))
          void syncRef.current();
        void queryClient.invalidateQueries({ queryKey: ['chat', userId, 'list'] });
        return result.message;
      }
      catch (error) {
        handleDenied(error);
        throw error;
      }
    },
  };
}
