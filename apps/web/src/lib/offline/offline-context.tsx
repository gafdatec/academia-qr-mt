'use client';

import type { MeResponse } from '@alq/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { refreshAttendance } from '@/lib/attendance/attendance-api';
import { queryKeys } from '@/lib/query-keys';
import { offlineDb } from './db';
import { onOfflineChange } from './events';
import { useOnline } from './online';
import { countCommands, type QueueCounts } from './queue';
import {
  type SessionSource,
  sessionSource,
  subscribeSessionSource,
  takesAttendance,
} from './session-cache';
import { type SyncReport, syncNow } from './sync';

/** While something is pending, try again this often (and on every `online` event). */
export const SYNC_INTERVAL_MS = 60_000;

export interface OfflineState {
  /** False for roles that do not take attendance (no queue, no chip). */
  enabled: boolean;
  online: boolean;
  source: SessionSource;
  counts: QueueCounts;
  deviceRevoked: boolean;
  syncing: boolean;
  lastReport: SyncReport | null;
  lastSyncAt: number | null;
  requestSync: () => Promise<SyncReport | null>;
}

const EMPTY_COUNTS: QueueCounts = { pending: 0, conflict: 0, rejected: 0, synced: 0 };

const DISABLED: OfflineState = {
  enabled: false,
  online: true,
  source: 'server',
  counts: EMPTY_COUNTS,
  deviceRevoked: false,
  syncing: false,
  lastReport: null,
  lastSyncAt: null,
  requestSync: async () => null,
};

const OfflineContext = createContext<OfflineState>(DISABLED);

export function useSessionSource(): SessionSource {
  return useSyncExternalStore(subscribeSessionSource, sessionSource, () => 'server');
}

/**
 * Sync engine of the admin area (§7.6): counts the queue, sends it when the connection comes
 * back, every minute while something is pending, and when the scanner asks. Only for roles that
 * take attendance; everyone else gets a disabled state.
 */
export function OfflineProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  const enabled = takesAttendance(me);
  const online = useOnline();
  const source = useSessionSource();
  const client = useQueryClient();
  const [counts, setCounts] = useState<QueueCounts>(EMPTY_COUNTS);
  const [deviceRevoked, setDeviceRevoked] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastReport, setLastReport] = useState<SyncReport | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const userId = me.id;
  const inFlight = useRef<Promise<SyncReport> | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) return;
    setCounts(await countCommands(userId));
    const device = await offlineDb()
      ?.devices.get(userId)
      .catch(() => undefined);
    setDeviceRevoked(Boolean(device?.revokedAt));
  }, [enabled, userId]);

  useEffect(() => {
    void reload();
    return onOfflineChange(() => void reload());
  }, [reload]);

  const requestSync = useCallback(async (): Promise<SyncReport | null> => {
    if (!enabled) return null;
    if (inFlight.current) return inFlight.current;
    setSyncing(true);
    const run = syncNow(userId);
    inFlight.current = run;
    try {
      const report = await run;
      if (report.kind !== 'busy' && report.kind !== 'idle') setLastReport(report);
      if (report.kind === 'done' || report.kind === 'idle') setLastSyncAt(Date.now());
      if (report.kind === 'done' && report.summary.applied > 0) void refreshAttendance(client);
      if (report.kind === 'signed-out') void client.invalidateQueries({ queryKey: queryKeys.me });
      return report;
    } finally {
      inFlight.current = null;
      setSyncing(false);
    }
  }, [enabled, userId, client]);

  // Connection back: confirm the session with the server, then send the queue.
  useEffect(() => {
    if (!enabled || !online) return;
    if (source === 'device') void client.invalidateQueries({ queryKey: queryKeys.me });
    else void requestSync();
  }, [enabled, online, source, client, requestSync]);

  const pending = counts.pending;
  useEffect(() => {
    if (!enabled || pending === 0 || source === 'device') return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) void requestSync();
    }, SYNC_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, pending, source, requestSync]);

  const value = useMemo<OfflineState>(
    () =>
      enabled
        ? {
            enabled,
            online,
            source,
            counts,
            deviceRevoked,
            syncing,
            lastReport,
            lastSyncAt,
            requestSync,
          }
        : DISABLED,
    [enabled, online, source, counts, deviceRevoked, syncing, lastReport, lastSyncAt, requestSync],
  );
  return <OfflineContext value={value}>{children}</OfflineContext>;
}

/** Offline state of the admin area (a disabled state outside the provider, e.g. the portal). */
export function useOffline(): OfflineState {
  return useContext(OfflineContext);
}
