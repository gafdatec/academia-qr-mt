'use client';

import { type DashboardSummary, limaToday } from '@alq/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { queryKeys } from '../query-keys';
import { useActiveSite } from '../site/site-context';

/**
 * Today's dashboard (`GET /dashboard?date`, B12) for the active site scope: `x-site-id` only
 * with one site selected. The API caches it 2 minutes; the web keeps it as fresh as that.
 */
export function useDashboard() {
  const { siteId, sites } = useActiveSite();
  const date = limaToday();
  return useQuery({
    queryKey: queryKeys.dashboard(siteId, date),
    queryFn: ({ signal }) =>
      apiFetch<DashboardSummary>(`/dashboard?date=${date}`, {
        siteId: siteId ?? undefined,
        signal,
      }),
    enabled: sites.length > 0,
    staleTime: 120_000,
  });
}
