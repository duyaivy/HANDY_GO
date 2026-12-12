import { Slot } from 'expo-router';
import { RoleGuard } from '@/lib/auth/role-guard';

export default function ChatLayout() {
  return (
    <RoleGuard allowedRoles={['Customer', 'Worker']}>
      <Slot />
    </RoleGuard>
  );
}
