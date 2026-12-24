import { Stack, usePathname } from 'expo-router';
import * as React from 'react';
import { RouteNames } from '@/constants/route-names';
import { RoleGuard } from '@/lib/auth/role-guard';

export default function WorkerLayout() {
  const allowGuest = usePathname() === RouteNames.WORKER_HOME;
  return (
    <RoleGuard allowedRoles={['Worker']} allowGuest={allowGuest}>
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
