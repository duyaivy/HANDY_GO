import { Stack } from 'expo-router';
import { Pressable } from 'react-native';
import { ChevronLeftIcon } from '@/components/ui/icons/handy-icons';
import { RoleGuard } from '@/lib/auth/role-guard';

export default function ChatLayout() {
  return (
    <RoleGuard allowedRoles={['Customer', 'Worker']} allowOfflineRead>
      <Stack
        screenOptions={({ navigation }) => ({
          headerBackVisible: false,
          headerLeft: ({ tintColor }) => navigation.canGoBack()
            ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" hitSlop={10} onPress={() => navigation.goBack()}>
                  <ChevronLeftIcon color={tintColor} />
                </Pressable>
              )
            : null,
        })}
      />
    </RoleGuard>
  );
}
