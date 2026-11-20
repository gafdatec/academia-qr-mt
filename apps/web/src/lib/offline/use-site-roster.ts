'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '@/lib/api/errors';
import type { RosterRecord } from './db';
import { type DeviceState, ensureDevice, markDeviceRevoked } from './device';
import { onOfflineChange } from './events';
import { loadRoster, ROSTER_REFRESH_MS, refreshRoster } from './roster';

export interface SiteRoster {
  roster: RosterRecord | null;
  /** Registered device id to send with online scans (null until registered). */
  deviceId: string | null;
  deviceRevoked: boolean;
  refreshing: boolean;
  /** Last refresh error (a network error is not shown: the copy is used as is). */
  error: unknown;
  refresh: () => Promise<void>;
}

/**
 * The scanner's copy of its site (B9 roster): read from IndexedDB at once, then registered device
 * + delta download when there is a connection, again every 15 min while the scanner is open.
 */
export function useSiteRoster(userId: string, siteId: string, online: boolean): SiteRoster {
  const [roster, setRoster] = useState<RosterRecord | null>(null);
  const [device, setDevice] = useState<DeviceState | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    setRoster(await loadRoster(userId, siteId));
  }, [userId, siteId]);

  useEffect(() => {
    void reload();
    return onOfflineChange(() => void reload());
  }, [reload]);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      const state = await ensureDevice(userId, siteId);
      setDevice(state);
      if (state.kind !== 'ready') {
        setError(state.kind === 'unavailable' ? state.error : null);
        return;
      }
      setRoster(await refreshRoster(userId, siteId, state.deviceId));
      setError(null);
    } catch (cause) {
      if (isApiError(cause) && cause.code === 'DEVICE_REVOKED') {
        await markDeviceRevoked(userId);
        setDevice((current) => ({ kind: 'revoked', deviceId: current?.deviceId ?? '' }));
      }
      setError(isApiError(cause) && cause.code === 'NETWORK_ERROR' ? null : cause);
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, [userId, siteId]);

  useEffect(() => {
    if (!online) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), ROSTER_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [online, refresh]);

  return {
    roster,
    deviceId: device?.kind === 'ready' ? device.deviceId : null,
    deviceRevoked: device?.kind === 'revoked',
    refreshing,
    error,
    refresh,
  };
}
