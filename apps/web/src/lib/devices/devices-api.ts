'use client';

import type { Page, UserRole } from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const DEVICES_PAGE_SIZE = 25;

/** `DeviceView` of the API (B4 `devices.service.ts`); dates as ISO strings. */
export interface DeviceDto {
  id: string;
  label: string;
  userId: string;
  siteId: string | null;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  user: { firstName: string; lastName: string; role: UserRole };
  site: { code: string; name: string } | null;
}

export interface DevicesListParams {
  /** Filter by the device's site (null = all in scope). */
  siteId: string | null;
  includeRevoked: boolean;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default DEVICES_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /devices` (B4 `DeviceListQuerySchema`). Never with `x-site-id`: admin data. */
export function devicesListPath(params: DevicesListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? DEVICES_PAGE_SIZE),
    includeRevoked: params.includeRevoked ? 'true' : 'false',
  });
  if (params.siteId) query.set('siteId', params.siteId);
  return `/devices?${query.toString()}`;
}

/** SITE_ADMIN: own devices. SYSTEM/GENERAL_ADMIN: every device. */
export function useDevicesList(params: DevicesListParams) {
  return useQuery({
    queryKey: queryKeys.devices.list(params),
    queryFn: ({ signal }) => apiFetch<Page<DeviceDto>>(devicesListPath(params), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** SYSTEM_ADMIN (lost/stolen phone): its pending offline batches are refused from now on. */
export function useRevokeDevice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<DeviceDto>(`/devices/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.devices.all }),
  });
}
