/**
 * B40 (ADR-0001 §4) · the subdomain says which academy a request is for. The web reads it from
 * the host (F40), drops any {@link ACADEMY_HEADER} sent by the browser and writes its own; the API
 * (pool mode, no public domain) resolves it. A dedicated installation ignores the header.
 */
export const ACADEMY_HEADER = 'x-academy';

/** 3-40 lowercase letters, digits and hyphens, no `--` (same CHECK as `academies.slug`). */
export const ACADEMY_SLUG_RE = /^(?!.*--)[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/** B42 · closed academy of nobody that every pool keeps (packages/database deployment-slug.mjs). */
export const POOL_RESERVED_SLUG = 'pool-interno';

/** Address of an academy under the base address of the pool: https://<slug>.acadexy.app */
export function academyOrigin(baseUrl: string, slug: string): string {
  const base = new URL(baseUrl);
  return `${base.protocol}//${slug}.${base.host}`;
}
