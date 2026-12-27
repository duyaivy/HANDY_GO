import type { SQLiteDatabase } from 'expo-sqlite';
import type { HistoryCache } from './message-cache';
import type { ChatConversation, ChatMessage, ChatPage } from './types';
import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { preparePrivateAccountRoot, privateAccountDirectory, privateAccountKey } from '@/lib/private-account-storage';
import { savedHistory } from './message-cache';

type Scope = { userId: string };
type Row = { detail: string | null; history: string | null };
type Preview = Pick<ChatMessage, 'content' | 'messageType' | 'sequence' | 'createdAt'>;

export const useChatReadStore = create<{
  scope: Scope | null;
  ready: boolean;
  denied: ReadonlySet<string>;
}>(() => ({ scope: null, ready: true, denied: new Set() }));

const secureOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const pendingRemoval = new Map<string, Promise<void>>();
let database: SQLiteDatabase | undefined;

function closeDatabase() {
  const db = database;
  database = undefined;
  try {
    db?.closeSync();
  }
  catch {
    // Access to the previous database has already been detached.
  }
}

async function openDatabase(scope: Scope) {
  const isCurrent = () => useChatReadStore.getState().scope === scope;
  await pendingRemoval.get(scope.userId);
  if (!isCurrent() || (Platform.OS !== 'ios' && Platform.OS !== 'android'))
    return;
  const [key, { openChatDb }] = await Promise.all([
    privateAccountKey('chat', scope.userId),
    import('./open-chat-db'),
  ]);
  if (!isCurrent())
    return;

  preparePrivateAccountRoot();
  const directory = privateAccountDirectory(key);
  let secret = SecureStore.getItem(key, secureOptions);
  if (!secret) {
    secret = Array.from(await getRandomBytesAsync(32), byte => byte.toString(16).padStart(2, '0')).join('');
    if (!isCurrent())
      return;
    if (directory.exists)
      directory.delete();
    SecureStore.setItem(key, secret, secureOptions);
  }
  if (!/^[0-9a-f]{64}$/.test(secret))
    return;
  directory.create({ intermediates: true, idempotent: true });
  const db = openChatDb(decodeURIComponent(directory.uri.replace(/^file:\/\//, '')));
  if (!db)
    return;
  try {
    if (!db.getFirstSync<{ cipher_version: string }>('PRAGMA cipher_version')?.cipher_version)
      throw new Error('SQLCipher is unavailable');
    db.execSync(`PRAGMA key = "x'${secret}'";`);
    db.execSync(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, detail TEXT, history TEXT, preview TEXT, activity TEXT NOT NULL,
        inbox_position INTEGER
      );
      CREATE TABLE IF NOT EXISTS inbox (id INTEGER PRIMARY KEY CHECK (id = 1), cursor TEXT);
    `);
    database = db;
  }
  catch {
    db.closeSync();
  }
}

export function setChatReadAccount(userId: string | null, endedUserId?: string | null) {
  const current = useChatReadStore.getState().scope;
  if ((current?.userId ?? null) !== userId || (endedUserId && endedUserId === current?.userId)) {
    const scope = userId ? { userId } : null;
    closeDatabase();
    useChatReadStore.setState({ scope, ready: !scope, denied: new Set() });
    if (scope) {
      void openDatabase(scope).catch(() => {}).finally(() => {
        if (useChatReadStore.getState().scope === scope)
          useChatReadStore.setState({ ready: true });
      });
    }
  }
  if (endedUserId)
    return removeChatStorage(endedUserId);
}

function removeChatStorage(userId: string) {
  const pending = pendingRemoval.get(userId);
  if (pending)
    return pending;
  const removal = privateAccountKey('chat', userId).then(async (key) => {
    try {
      const directory = privateAccountDirectory(key);
      if (directory.exists)
        directory.delete();
    }
    finally {
      await SecureStore.deleteItemAsync(key, secureOptions);
    }
  }).catch(() => {}).finally(() => pendingRemoval.delete(userId));
  pendingRemoval.set(userId, removal);
  return removal;
}

function withDatabase<T>(scope: Scope | null, operation: (db: SQLiteDatabase) => T) {
  if (!scope || scope !== useChatReadStore.getState().scope || !database)
    return;
  try {
    return operation(database);
  }
  catch {
    // Keep online chat available if local storage fails.
  }
}

function saveDetail(db: SQLiteDatabase, detail: ChatConversation, position: number | null = null) {
  db.runSync(`
    INSERT INTO conversations (id, detail, activity, inbox_position) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET detail = excluded.detail,
      activity = MAX(conversations.activity, excluded.activity),
      inbox_position = COALESCE(excluded.inbox_position, conversations.inbox_position)
  `, detail.id, JSON.stringify({ ...detail, customerAvatarUrl: null, workerAvatarUrl: null }), detail.lastMessageAt ?? detail.updatedAt, position);
}

function prune(db: SQLiteDatabase) {
  db.runSync(`
    UPDATE conversations SET history = NULL
    WHERE history IS NOT NULL AND id NOT IN (
      SELECT id FROM conversations WHERE history IS NOT NULL ORDER BY activity DESC, id LIMIT 30
    );
  `);
  db.runSync('DELETE FROM conversations WHERE history IS NULL AND inbox_position IS NULL AND id NOT IN (SELECT id FROM conversations ORDER BY activity DESC, id LIMIT 30)');
}

export function saveChatInbox(scope: Scope | null, page: ChatPage<ChatConversation>) {
  withDatabase(scope, db => db.withTransactionSync(() => {
    db.runSync('UPDATE conversations SET inbox_position = NULL');
    page.items.slice(0, 30).forEach((detail, position) => {
      if (detail.permissions.read && !useChatReadStore.getState().denied.has(detail.id))
        saveDetail(db, detail, position);
    });
    db.runSync('INSERT OR REPLACE INTO inbox (id, cursor) VALUES (1, ?)', page.nextCursor);
    prune(db);
  }));
}

export function readChatInbox(scope: Scope | null) {
  return withDatabase(scope, (db) => {
    const page = db.getFirstSync<{ cursor: string | null }>('SELECT cursor FROM inbox WHERE id = 1');
    if (!page)
      return;
    const rows = db.getAllSync<{ id: string; detail: string; preview: string | null }>(
      'SELECT id, detail, preview FROM conversations WHERE inbox_position IS NOT NULL ORDER BY inbox_position',
    );
    return {
      items: rows.map(row => JSON.parse(row.detail) as ChatConversation),
      nextCursor: page.cursor,
      previews: new Map(rows.flatMap(row => row.preview ? [[row.id, JSON.parse(row.preview) as Preview] as const] : [])),
    };
  });
}

export function readSavedChat(scope: Scope | null, id: string) {
  return withDatabase(scope, (db) => {
    const row = db.getFirstSync<Row>('SELECT detail, history FROM conversations WHERE id = ?', id);
    return {
      detail: row?.detail ? JSON.parse(row.detail) as ChatConversation : undefined,
      history: row?.history ? JSON.parse(row.history) as HistoryCache : undefined,
    };
  });
}

export function saveChatDetail(scope: Scope | null, detail: ChatConversation) {
  withDatabase(scope, db => db.withTransactionSync(() => {
    saveDetail(db, detail);
    prune(db);
  }));
}

export function saveChatHistory(scope: Scope | null, id: string, history: HistoryCache) {
  withDatabase(scope, db => db.withTransactionSync(() => {
    const retained = savedHistory(history);
    const last = retained.items.at(-1);
    const preview = last
      ? {
          content: last.content?.slice(0, 160) ?? null,
          messageType: last.messageType,
          sequence: last.sequence,
          createdAt: last.createdAt,
        }
      : null;
    db.runSync(`
      INSERT INTO conversations (id, history, preview, activity) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET history = excluded.history, preview = excluded.preview,
        activity = MAX(conversations.activity, excluded.activity)
    `, id, JSON.stringify(retained), preview ? JSON.stringify(preview) : null, last?.createdAt ?? '');
    prune(db);
  }));
}

export function denyChatRead(scope: Scope | null, id: string) {
  const current = useChatReadStore.getState();
  if (current.scope !== scope || current.denied.has(id))
    return;
  if (scope) {
    try {
      if (!database)
        throw new Error('Chat storage is unavailable');
      database.runSync('DELETE FROM conversations WHERE id = ?', id);
    }
    catch {
      void removeChatStorage(scope.userId);
      closeDatabase();
    }
  }
  useChatReadStore.setState({ denied: new Set([...current.denied, id]) });
}

export function isChatReadDenied(error: unknown) {
  const failure = error as { statusCode?: number; code?: string } | null;
  return failure?.statusCode === 403 || failure?.code === 'CONVERSATION_NOT_FOUND';
}
