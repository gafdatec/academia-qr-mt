import { ACADEMY_SLUG_RE, RESERVED_SUBDOMAINS } from '@alq/shared';

/**
 * F40 · one build, two modes. `NEXT_PUBLIC_POOL_BASE_HOST` (build time, e.g. `acadexy.app`) makes
 * it the web of a pool: each subdomain is an academy. Unset = dedicated installation: static
 * pages with the brand of the build, as always.
 */
export function poolBaseHost(): string | null {
  return process.env.NEXT_PUBLIC_POOL_BASE_HOST || null;
}

export const isPool = () => poolBaseHost() !== null;

/** Subdomain of the pool that belongs to no academy: the sales site calls the API through it. */
export const SERVICE_SUBDOMAIN = 'app';

export type HostTarget =
  | { kind: 'academy'; slug: string }
  | { kind: 'service' }
  | { kind: 'unknown' };

/** `los-andes.acadexy.app` → its academy. Only one label under the base host, never a guess. */
export function hostTarget(host: string | null, baseHost: string): HostTarget {
  const clean = (host ?? '').trim().toLowerCase();
  const suffix = `.${baseHost.toLowerCase()}`;
  if (!clean.endsWith(suffix)) return { kind: 'unknown' };
  const slug = clean.slice(0, -suffix.length);
  if (slug === SERVICE_SUBDOMAIN) return { kind: 'service' };
  if (!ACADEMY_SLUG_RE.test(slug)) return { kind: 'unknown' };
  if ((RESERVED_SUBDOMAINS as readonly string[]).includes(slug)) return { kind: 'unknown' };
  return { kind: 'academy', slug };
}

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** PB14 · routes of the Panel Acadexy (modules/provisioning). */
const PROVISIONING = new RegExp(
  `^/api/v1/provisioning/academies(?:/${UUID}(?:/(?:state|brand|logo|access-link|export|deletion|purge))?)?$`,
);

/**
 * The only API routes of {@link SERVICE_SUBDOMAIN}: trials (Bearer token of the sales site) and
 * provisioning (each request signed by the Panel).
 */
export const isServicePath = (path: string) =>
  /^\/api\/v1\/trial-signups(?:\/confirm)?$/.test(path) || PROVISIONING.test(path);
