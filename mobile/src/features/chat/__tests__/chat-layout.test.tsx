import { fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';
import ChatLayout from '@/app/chat/_layout';
import { useAuthStore } from '@/stores/use-auth-store';

const initialAuth = useAuthStore.getState();

afterEach(() => {
  useAuthStore.setState(initialAuth, true);
  jest.useRealTimers();
});

it.each(['Customer', 'Worker'] as const)('opens saved chat for a verified offline %s and goes back to the inbox', (role) => {
  useAuthStore.setState({
    isAuthenticated: false,
    isHydrated: true,
    hydrationError: 'NETWORK_ERROR',
    offlineCustomerId: role === 'Customer' ? 'offline-user' : null,
    offlineWorkerId: role === 'Worker' ? 'offline-user' : null,
  });
  const { getPathname } = renderRouter({
    '_layout': () => <Stack><Stack.Screen name="chat" options={{ headerShown: false }} /></Stack>,
    'index': () => <Text>Hộp thư</Text>,
    'chat/_layout': ChatLayout,
    'chat/[id]': () => (
      <>
        <Stack.Screen options={{ title: 'Cuộc trò chuyện đã lưu' }} />
        <Text>Tin nhắn đã lưu</Text>
      </>
    ),
  });

  testRouter.push('/chat/saved');
  expect(screen.getByText('Tin nhắn đã lưu')).toBeOnTheScreen();
  expect(screen.UNSAFE_getAllByProps({ title: 'Cuộc trò chuyện đã lưu' }).length).toBeGreaterThan(0);
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));
  expect(getPathname()).toBe('/');
});
