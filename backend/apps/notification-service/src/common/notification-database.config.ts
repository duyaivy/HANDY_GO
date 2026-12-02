import { resolveServiceDatabaseConfig } from '@app/database';

/** Shared by runtime and tests so Notification connects exclusively via DATABASE_URL_NOTIFICATION. */
export function resolveNotificationDatabaseUrl(
  override?: string,
  _unusedSharedUrl?: string,
): string {
  return resolveServiceDatabaseConfig(
    'notification',
    'notification_service',
    override,
  ).connectionString;
}
