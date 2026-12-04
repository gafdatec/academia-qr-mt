// B34 · Safety rules of `demo:reset` (pure). The demo lives in its OWN local database
// (`<dev database>_demo`): the development database, the tests and production are never touched.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;
/** Word the person types to confirm (or `--yes` in scripts). */
export const CONFIRM_WORD = 'RECREAR';
/** The development database of docker/docker-compose.yml (POSTGRES_DB); DEMO_SOURCE_DATABASE overrides. */
export const DEFAULT_SOURCE_DATABASE = 'academia_qr';

export interface DbTarget {
  url: string;
  host: string;
  port: string;
  database: string;
}

export function parseDbUrl(url: string, label: string): DbTarget {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`demo: ${label} is not a valid PostgreSQL URL`);
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`demo: ${label} must start with postgresql://`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!NAME_RE.test(database)) {
    throw new Error(`demo: ${label} database name must be lowercase letters, digits or _`);
  }
  return { url, host: parsed.hostname, port: parsed.port || '5432', database };
}

/** `DEMO_DATABASE_URL`, or the development URL with the database renamed `<name>_demo`. */
export function demoDatabaseUrl(sourceUrl: string, explicit?: string): string {
  if (explicit?.trim()) return explicit.trim();
  const parsed = new URL(sourceUrl);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  parsed.pathname = `/${name}_demo`;
  return parsed.toString();
}

/** Same server, maintenance database `postgres` (to CREATE the demo database once). */
export function maintenanceUrl(targetUrl: string): string {
  const parsed = new URL(targetUrl);
  parsed.pathname = '/postgres';
  return parsed.toString();
}

/**
 * Refuses anything that is not "a local `_demo` database read from a local development
 * database": production, remote hosts (Railway), the source itself, or other names.
 */
export function assertDemoTargets(
  source: DbTarget,
  target: DbTarget,
  env: { NODE_ENV?: string; DEMO_SOURCE_DATABASE?: string },
): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('demo: refused because NODE_ENV=production (demo:reset is local only)');
  }
  for (const [label, db] of [
    ['DIRECT_URL', source],
    ['DEMO_DATABASE_URL', target],
  ] as const) {
    if (!LOCAL_HOSTS.has(db.host)) {
      throw new Error(`demo: refused because ${label} is not local (${db.host})`);
    }
  }
  if (!target.database.endsWith('_demo')) {
    throw new Error(`demo: refused because the demo database name must end with "_demo"`);
  }
  if (source.database.endsWith('_demo') || source.database.endsWith('_test')) {
    throw new Error('demo: DIRECT_URL must be the development database (not *_demo or *_test)');
  }
  // Positive check (audit H-01): only the known development database is read, never a local
  // copy of a production database that happens to have another name.
  const expected = env.DEMO_SOURCE_DATABASE?.trim() || DEFAULT_SOURCE_DATABASE;
  if (source.database !== expected) {
    throw new Error(
      `demo: refused because DIRECT_URL is "${source.database}", not the development database "${expected}" (set DEMO_SOURCE_DATABASE if yours has another name)`,
    );
  }
  if (
    source.host === target.host &&
    source.port === target.port &&
    source.database === target.database
  ) {
    throw new Error('demo: the demo database cannot be the development database');
  }
}

/** Quoted identifier for a table name read from pg_tables (defence in depth). */
export function quoteTable(name: string): string {
  if (!NAME_RE.test(name)) throw new Error(`demo: unexpected table name ${JSON.stringify(name)}`);
  return `"public"."${name}"`;
}
