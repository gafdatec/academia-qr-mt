'use client';

import type { MeResponse, MeSite } from '@alq/shared';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import {
  findSite,
  isSiteFixed,
  readStoredSite,
  resolveSiteSelection,
  type SiteSelection,
  storeSite,
} from './site-selection';

interface ActiveSite {
  /** `x-site-id` for API calls; `null` = every site in scope (no header). */
  siteId: SiteSelection;
  site: MeSite | null;
  sites: MeSite[];
  /** True when the user has a single site (no selector). */
  fixed: boolean;
  setSiteId: (id: SiteSelection) => void;
}

const ActiveSiteContext = createContext<ActiveSite | null>(null);

export function ActiveSiteProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  const [wanted, setWanted] = useState<SiteSelection | undefined>(() => readStoredSite(me.id));
  // Re-validated on every render: a site removed from /me falls back to "all" by itself.
  const siteId = resolveSiteSelection(me, wanted);

  const setSiteId = useCallback(
    (id: SiteSelection) => {
      const next = resolveSiteSelection(me, id);
      storeSite(me.id, next);
      setWanted(next);
    },
    [me],
  );

  const value = useMemo<ActiveSite>(
    () => ({
      siteId,
      site: findSite(me, siteId),
      sites: me.sites,
      fixed: isSiteFixed(me),
      setSiteId,
    }),
    [me, siteId, setSiteId],
  );
  return <ActiveSiteContext value={value}>{children}</ActiveSiteContext>;
}

/** Active site inside the admin shell (throws outside of it). */
export function useActiveSite(): ActiveSite {
  const value = useContext(ActiveSiteContext);
  if (!value) throw new Error('useActiveSite must be used inside the admin shell');
  return value;
}
