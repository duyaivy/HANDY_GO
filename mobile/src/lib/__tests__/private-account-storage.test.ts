import { Directory } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { createMMKV } from 'react-native-mmkv';
import { resolveApiBaseUrl } from '@/services/api/api-client';
import { Logger } from '@/services/logger/logger';
import { openPrivateAccountStorage, privateAccountDirectory, privateAccountKey, removePrivateAccountStorage } from '../private-account-storage';

jest.mock('expo-file-system', () => require('../../../__mocks__/booking-draft-files'));
jest.mock('@/services/api/api-client', () => ({ resolveApiBaseUrl: jest.fn(() => 'https://api.example.test') }));
jest.mock('@/services/logger/logger', () => ({ Logger: { error: jest.fn() } }));

const isCurrent = () => true;

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each(['booking', 'orders'] as const)('blocks %s cache after directory deletion fails and retries without exposing it to another account', async (namespace) => {
  const user = `directory-${namespace}`;
  const opened = await openPrivateAccountStorage(namespace, user, isCurrent);
  opened!.storage.set('private', 'old account data');
  const key = await privateAccountKey(namespace, user);
  const oldCredentials = SecureStore.getItem(key);
  const deletion = jest.spyOn(Directory.prototype, 'delete').mockImplementation(() => {
    throw new Error('sensitive path and account information');
  });

  await expect(removePrivateAccountStorage(namespace, user)).rejects.toThrow();
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(key, expect.anything());
  expect(SecureStore.getItem(key)).toBeNull();
  expect(SecureStore.getItem(`${key}.pending-removal`)).toBe('1');
  expect(Logger.error).toHaveBeenCalledWith('PrivateAccountStorage', expect.any(String), { namespace });
  expect(JSON.stringify(jest.mocked(Logger.error).mock.calls)).not.toContain('sensitive');
  const other = await openPrivateAccountStorage(namespace, `${user}-other`, isCurrent);
  expect(other!.storage.getString('private')).toBeUndefined();
  await expect(openPrivateAccountStorage(namespace, user, isCurrent)).rejects.toThrow();
  expect(privateAccountDirectory(key).exists).toBe(true);

  deletion.mockRestore();
  const reopened = await openPrivateAccountStorage(namespace, user, isCurrent);
  expect(reopened!.storage.getString('private')).toBeUndefined();
  expect(SecureStore.getItem(key)).not.toBe(oldCredentials);
  expect(SecureStore.getItem(`${key}.pending-removal`)).toBeNull();
});

it('retains a failed credential deletion for retry and never reuses the old credentials', async () => {
  const user = 'credential-failure';
  const opened = await openPrivateAccountStorage('orders', user, isCurrent);
  opened!.storage.set('private', 'old');
  const key = await privateAccountKey('orders', user);
  const oldCredentials = SecureStore.getItem(key);
  const originalDelete = jest.mocked(SecureStore.deleteItemAsync).getMockImplementation()!;
  const deletion = jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async (target, options) => {
    if (target === key) {
      throw new Error('keychain unavailable');
    }
    await originalDelete(target, options);
  });

  await expect(removePrivateAccountStorage('orders', user)).rejects.toThrow('keychain unavailable');
  expect(SecureStore.getItem(key)).toBe(oldCredentials);
  const other = await openPrivateAccountStorage('orders', 'credential-other', isCurrent);
  expect(other!.storage.getString('private')).toBeUndefined();
  await expect(openPrivateAccountStorage('orders', user, isCurrent)).rejects.toThrow();
  deletion.mockImplementation(originalDelete);
  const reopened = await openPrivateAccountStorage('orders', user, isCurrent);
  expect(reopened!.storage.getString('private')).toBeUndefined();
  expect(SecureStore.getItem(key)).not.toBe(oldCredentials);
});

it('retries persisted removal intent on a fresh open even without an in-memory failure', async () => {
  const user = 'persisted-intent';
  const old = await openPrivateAccountStorage('booking', user, isCurrent);
  old!.storage.set('private', 'old');
  const key = await privateAccountKey('booking', user);
  SecureStore.setItem(`${key}.pending-removal`, '1');
  const opened = await openPrivateAccountStorage('booking', user, isCurrent);
  expect(opened!.storage.getString('private')).toBeUndefined();
  expect(SecureStore.getItem(`${key}.pending-removal`)).toBeNull();
});

it('deduplicates concurrent cleanup and prevents an opening invalidated by logout from creating storage', async () => {
  const user = 'concurrent-removal';
  const opening = openPrivateAccountStorage('orders', user, isCurrent);
  const removal = removePrivateAccountStorage('orders', user);
  expect(removePrivateAccountStorage('orders', user)).toBe(removal);
  expect(await opening).toBeUndefined();
  await removal;
  expect(createMMKV).not.toHaveBeenCalled();
  expect(await openPrivateAccountStorage('orders', user, isCurrent)).toBeDefined();
});

it('isolates cleanup by API environment as well as account and namespace', async () => {
  const user = 'environment-account';
  const first = await openPrivateAccountStorage('orders', user, isCurrent);
  first!.storage.set('private', 'first environment');
  const removal = removePrivateAccountStorage('orders', user);
  jest.mocked(resolveApiBaseUrl).mockReturnValue('https://other.example.test');
  const second = await openPrivateAccountStorage('orders', user, isCurrent);
  await removal;
  expect(second!.storage.getString('private')).toBeUndefined();
  expect(second!.directory.uri).not.toBe(first!.directory.uri);
  jest.mocked(resolveApiBaseUrl).mockReturnValue('https://api.example.test');
});

it('still revokes the encryption key if persisting removal intent fails', async () => {
  const user = 'intent-write-failure';
  await openPrivateAccountStorage('booking', user, isCurrent);
  const key = await privateAccountKey('booking', user);
  const originalSet = jest.mocked(SecureStore.setItem).getMockImplementation()!;
  jest.mocked(SecureStore.setItem).mockImplementationOnce(() => {
    throw new Error('intent unavailable');
  });
  await expect(removePrivateAccountStorage('booking', user)).rejects.toThrow('intent unavailable');
  expect(SecureStore.getItem(key)).toBeNull();
  jest.mocked(SecureStore.setItem).mockImplementation(originalSet);
  expect(await openPrivateAccountStorage('booking', user, isCurrent)).toBeDefined();
});

it('blocks reopening if clearing the persisted intent fails and retries that cleanup', async () => {
  const user = 'intent-clear-failure';
  const key = await privateAccountKey('orders', user);
  await openPrivateAccountStorage('orders', user, isCurrent);
  const originalDelete = jest.mocked(SecureStore.deleteItemAsync).getMockImplementation()!;
  const deletion = jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async (target, options) => {
    if (target === `${key}.pending-removal`) {
      throw new Error('intent deletion unavailable');
    }
    await originalDelete(target, options);
  });
  await expect(removePrivateAccountStorage('orders', user)).rejects.toThrow('intent deletion unavailable');
  expect(SecureStore.getItem(key)).toBeNull();
  await expect(openPrivateAccountStorage('orders', user, isCurrent)).rejects.toThrow();
  deletion.mockImplementation(originalDelete);
  expect(await openPrivateAccountStorage('orders', user, isCurrent)).toBeDefined();
  expect(SecureStore.getItem(`${key}.pending-removal`)).toBeNull();
});
