import { createHash } from 'node:crypto';
import { Prisma } from '@alq/database';
import { type AccessContext, scopeWhere } from './access-context.js';

/**
 * Raw-SQL twin of {@link scopeWhere} for the read models of B12 (search, dashboard, reports):
 * a condition on a `site_id` column. Same rules (active site → that site, all-sites roles →
 * everything, SITE_ADMIN → assigned sites, families → 403), always bound parameters.
 *
 * `column` MUST be a trusted identifier written in code (e.g. `Prisma.raw('s.site_id')`).
 */
export function scopeSql(ctx: AccessContext, column: Prisma.Sql): Prisma.Sql {
  const scope = scopeWhere(ctx);
  if (!('siteId' in scope)) return Prisma.sql`TRUE`;
  if (typeof scope.siteId === 'string') return Prisma.sql`${column} = ${scope.siteId}::uuid`;
  return Prisma.sql`${column} = ANY(${scope.siteId.in}::uuid[])`;
}

/** Stable label of the caller's scope for cache keys (no personal data). */
export function scopeKey(ctx: AccessContext): string {
  const scope = scopeWhere(ctx);
  if (!('siteId' in scope)) return 'all';
  if (typeof scope.siteId === 'string') return scope.siteId;
  const ids = [...scope.siteId.in].sort().join(',');
  return `in:${createHash('sha256').update(ids).digest('hex').slice(0, 16)}`;
}
