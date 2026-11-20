import type { MeResponse, MeSite } from '@alq/shared';

/**
 * Active site of the admin area (`x-site-id`, B4). `null` means "every site in my scope": the
 * API then filters by the role (SYSTEM/GENERAL see all sites, a SITE_ADMIN sees its own).
 * The value is a UX preference, not a permission: the API validates the header on each request.
 */
export type SiteSelection = string | null;

const STORAGE_PREFIX = 'alq:site:';
const ALL = 'all';

/** A user with exactly one site works on it; no selector is shown. */
export function isSiteFixed(me: Pick<MeResponse, 'sites'>): boolean {
  return me.sites.length === 1;
}

/**
 * Keeps a stored or requested selection only when it is still one of the user's sites
 * (sites get deleted or unassigned; a forged value is ignored the same way).
 */
export function resolveSiteSelection(
  me: Pick<MeResponse, 'sites'>,
  wanted: SiteSelection | undefined,
): SiteSelection {
  const [only] = me.sites;
  if (me.sites.length === 1 && only) return only.id;
  if (wanted && me.sites.some((site) => site.id === wanted)) return wanted;
  return null;
}

export function findSite(me: Pick<MeResponse, 'sites'>, id: SiteSelection): MeSite | null {
  return id ? (me.sites.find((site) => site.id === id) ?? null) : null;
}

/** Human label of a selection, e.g. for headings ("Todos los locales"). */
export function siteLabel(me: Pick<MeResponse, 'sites'>, id: SiteSelection): string {
  if (me.sites.length === 0) return 'Sin locales asignados';
  return findSite(me, id)?.name ?? 'Todos los locales';
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null; // blocked storage (privacy mode, sandboxed frame)
  }
}

/**
 * Per tab and per user (sessionStorage): no token, no personal data, only a site id that is
 * re-validated against `/me` on every read. Logout clears it.
 */
export function readStoredSite(userId: string): SiteSelection | undefined {
  try {
    const raw = storage()?.getItem(`${STORAGE_PREFIX}${userId}`);
    if (raw === null || raw === undefined) return undefined;
    return raw === ALL ? null : raw;
  } catch {
    return undefined;
  }
}

export function storeSite(userId: string, id: SiteSelection): void {
  try {
    storage()?.setItem(`${STORAGE_PREFIX}${userId}`, id ?? ALL);
  } catch {
    // quota or blocked storage: the selection simply is not remembered
  }
}

export function clearStoredSites(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // nothing to clean
  }
}
