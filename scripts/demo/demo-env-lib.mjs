// B34 · Environment of the demo API (pure, tested by demo-env.test.mjs). Same rules as
// packages/database/prisma/demo/guards.ts: a LOCAL database whose name ends with "_demo".
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** `DEMO_DATABASE_URL`, or the development URL with the database renamed `<name>_demo`. */
export function demoDatabaseUrl(dbEnv) {
  const explicit = dbEnv.DEMO_DATABASE_URL?.trim();
  if (explicit) return explicit;
  const source = dbEnv.DIRECT_URL ?? dbEnv.DATABASE_URL ?? '';
  if (!source) throw new Error('demo: DIRECT_URL is not set (packages/database/.env)');
  const url = new URL(source);
  url.pathname = `${url.pathname.replace(/\/$/, '')}_demo`;
  return url.toString();
}

/**
 * Variables that override `apps/api/.env` while the demo runs (real environment variables win
 * over the file): demo database, its own Redis keys and photo folder, and e-mails only to the
 * log (the demo families have example.com addresses; nothing must leave the PC).
 */
export function demoApiEnv(dbEnv, env = {}) {
  if (env.NODE_ENV === 'production') throw new Error('demo: refused because NODE_ENV=production');
  const databaseUrl = demoDatabaseUrl(dbEnv);
  const url = new URL(databaseUrl);
  if (!LOCAL_HOSTS.has(url.hostname))
    throw new Error(`demo: the demo database is not local (${url.hostname})`);
  if (!/^\/[a-z0-9_]+_demo$/.test(url.pathname)) {
    throw new Error('demo: the demo database name must end with "_demo"');
  }
  return {
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    REDIS_KEY_PREFIX: 'alqdemo:',
    STORAGE_LOCAL_DIR: '.storage-demo',
    MAIL_PROVIDER: 'log',
    LICENSE_DELIVERY_TOKEN: '',
  };
}
