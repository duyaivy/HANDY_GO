import { optionalValue } from '../libs/config/src/optional-env.js';

export function migrationUrl(service: string, schema: string): string {
  const suffix = service.toUpperCase().replaceAll('-', '_');
  const directSuffix = optionalValue(process.env[`DIRECT_URL_${suffix}`])?.trim();
  const dbSuffix = optionalValue(process.env[`DATABASE_URL_${suffix}`])?.trim();
  const effective = directSuffix || dbSuffix;
  const migrating = process.env.HANDYGO_MIGRATION === '1' || process.argv.includes('migrate');
  if (!effective) {
    throw new Error(`DIRECT_URL_${suffix} or DATABASE_URL_${suffix} is required`);
  }
  try {
    const url = new URL(effective);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      !url.pathname.replaceAll('/', '') ||
      url.port === '0' ||
      ['host', 'hostaddr', 'port', 'user', 'password', 'dbname', 'database'].some((key) => url.searchParams.has(key))
    ) {
      throw new Error();
    }
    const schemas = url.searchParams.getAll('schema');
    if (schemas.length > 1 || (schemas.length === 1 && schemas[0] !== schema)) throw new Error();
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (migrating && url.port === '6543' && (host.endsWith('.pooler.supabase.com') || host.endsWith('.supabase.co'))) {
      throw new Error();
    }
    url.searchParams.set('schema', schema);
    return url.toString();
  } catch {
    throw new Error(
      `Invalid migration URL or schema for ${service}; migrations require a direct or session endpoint, not a Supabase transaction pooler`,
    );
  }
}
