'use client';

import { type DashboardPeriod, type DashboardSummary, limaToday } from '@alq/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { queryKeys } from '../query-keys';
import { useActiveSite } from '../site/site-context';

export function dashboardPath(date: string, period: DashboardPeriod): string {
  return `/dashboard?${new URLSearchParams({ date, period })}`;
}

/**
 * Admin panel (`GET /dashboard?date&period`, B12 + B35) for the active site scope: `x-site-id`
 * only with one site selected. The API caches it 2 minutes; the web keeps it as fresh as that.
 * F34: changing the period keeps the previous numbers on screen until the new ones arrive.
 */
export function useDashboard(period: DashboardPeriod) {
  const { siteId, sites } = useActiveSite();
  const date = limaToday();
  return useQuery({
    queryKey: queryKeys.dashboard(siteId, date, period),
    queryFn: ({ signal }) =>
      apiFetch<DashboardSummary>(dashboardPath(date, period), {
        siteId: siteId ?? undefined,
        signal,
      }),
    enabled: sites.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 120_000,
  });
}
