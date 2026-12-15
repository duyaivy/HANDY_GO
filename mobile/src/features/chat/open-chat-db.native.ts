import { openDatabaseSync } from 'expo-sqlite';

export function openChatDb(directory: string) {
  return openDatabaseSync('chat-v1.db', {}, directory);
}
