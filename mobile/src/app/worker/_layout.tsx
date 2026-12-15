import { Stack, usePathname } from 'expo-router';
import * as React from 'react';
import { RouteNames } from '@/constants/route-names';
import { RoleGuard } from '@/lib/auth/role-guard';

export default function WorkerLayout() {
  const path = usePathname();
  const allowGuest = path === RouteNames.WORKER_HOME;
  const canReadOrders = path === RouteNames.WORKER_JOBS || path === RouteNames.WORKER_HISTORY
    || /^\/worker\/jobs\/[^/]+$/.test(path);
  return (
    <RoleGuard allowedRoles={['Worker']} allowGuest={allowGuest} offlineReadRole={canReadOrders || path === RouteNames.WORKER_CHAT ? 'Worker' : undefined}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="profile/detail" options={{ headerShown: false }} />
        <Stack.Screen name="reviews" options={{ headerShown: false }} />
        <Stack.Screen name="skills/register" options={{ headerShown: false }} />
        <Stack.Screen name="history" options={{ headerShown: false }} />
      </Stack>
    </RoleGuard>
  );
}
