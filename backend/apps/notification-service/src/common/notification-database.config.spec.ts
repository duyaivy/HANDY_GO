import { resolveNotificationDatabaseUrl } from './notification-database.config.js';

describe('Notification database configuration', () => {
  const dedicated =
    'postgresql://notif_user:secret_pass@db.example.supabase.co:5432/handygo_notification?sslmode=require';

  it('requires DATABASE_URL_NOTIFICATION explicitly without falling back to shared DATABASE_URL', () => {
    expect(() => resolveNotificationDatabaseUrl(undefined, dedicated)).toThrow(
      'DATABASE_URL_NOTIFICATION is required',
    );
  });

  it.each(['', '   ', undefined])(
    'treats an empty dedicated override as missing (%s)',
    (override) => {
      expect(() => resolveNotificationDatabaseUrl(override, dedicated)).toThrow(
        'DATABASE_URL_NOTIFICATION is required',
      );
    },
  );

  it('supplies notification_service schema when omitted and preserves SSL options', () => {
    const url = new URL(resolveNotificationDatabaseUrl(dedicated));
    expect(url.searchParams.get('schema')).toBe('notification_service');
    expect(url.searchParams.get('sslmode')).toBe('require');
    expect(url.hostname).toBe('db.example.supabase.co');
  });

  it('accepts an explicitly matching notification_service schema', () => {
    const url = new URL(
      resolveNotificationDatabaseUrl(`${dedicated}&schema=notification_service`),
    );
    expect(url.searchParams.get('schema')).toBe('notification_service');
  });

  it.each(['catalog_service', 'notification_test', 'public'])(
    'rejects non-canonical schema %s',
    (wrongSchema) => {
      expect(() =>
        resolveNotificationDatabaseUrl(`${dedicated}&schema=${wrongSchema}`),
      ).toThrow('Invalid database schema for notification; expected notification_service');
    },
  );

  it('fails closed for invalid URLs without echoing credentials', () => {
    expect(() =>
      resolveNotificationDatabaseUrl('https://user:super_secret_pw@example.com/db'),
    ).toThrow('Invalid PostgreSQL URL for notification');
    try {
      resolveNotificationDatabaseUrl('https://user:super_secret_pw@example.com/db');
    } catch (error) {
      expect((error as Error).message).not.toContain('super_secret_pw');
    }
  });
});
