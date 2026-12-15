import type { ChatMessage } from '../types';
import { contiguousSequence, mergeMessages, savedHistory } from '../message-cache';

function message(sequence: string, id = sequence): ChatMessage {
  return {
    id,
    sequence,
    conversationId: 'c',
    senderId: 's',
    clientMessageId: `key-${id}`,
    messageType: 'TEXT',
    content: 'Hello',
    replyToId: null,
    reply: null,
    attachments: [],
    createdAt: '2026-11-06T00:00:00Z',
  };
}
it('merges ACK, broadcast and history once in bigint sequence order', () => {
  expect(
    mergeMessages(
      [message('9007199254740993')],
      [message('9007199254740992'), message('9007199254740993')],
    ).map(m => m.sequence),
  ).toEqual(['9007199254740992', '9007199254740993']);
});
it('does not move a resync cursor past a missing persisted message', () => {
  expect(contiguousSequence('5', [message('6'), message('8')])).toBe('6');
  expect(
    contiguousSequence('5', [message('8'), message('7'), message('6')]),
  ).toBe('8');
});
it('never merges messages from another conversation', () => {
  expect(
    mergeMessages(
      [message('1')],
      [{ ...message('2'), conversationId: 'other' }],
    ),
  ).toHaveLength(1);
});

it('prunes within the confirmed window, retaining the exact cursor and no attachment URL', () => {
  const base = 9007199254740993n;
  const items = Array.from({ length: 52 }, (_, index) => message(String(base + BigInt(index))));
  items[50].attachments = [{
    id: 'asset',
    storageKey: 'private/key',
    mediaType: 'IMAGE',
    mimeType: 'image/jpeg',
    sizeBytes: 100,
    position: 0,
    width: 10,
    height: 10,
    durationMs: null,
    url: 'https://example.com/private-signed-url',
    urlExpiresAt: '2026-11-06T00:00:00Z',
  }];
  const saved = savedHistory({ items, before: null, contiguous: items[50].sequence });
  expect(saved.items).toHaveLength(50);
  expect(saved.before).toBe('9007199254740994');
  expect(saved.contiguous).toBe('9007199254741043');
  expect(saved.items.at(-1)?.attachments[0]).toMatchObject({ id: 'asset', width: 10, storageKey: '', url: null, urlExpiresAt: null });
});
