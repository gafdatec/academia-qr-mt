import {
  OFFLINE_SYNC_MAX_COMMANDS,
  type OfflineOutcome,
  type OfflineSyncResultDto,
} from '@alq/shared';
import { apiFetch } from '@/lib/api/client';
import { isApiError } from '@/lib/api/errors';
import type { QueuedCommand } from './db';
import { ensureDevice, markDeviceRevoked } from './device';
import { applyResults, commandsInState, purgeSynced } from './queue';

export type SyncReport =
  | { kind: 'idle' }
  /** Another tab (or call) is already sending. */
  | { kind: 'busy' }
  | { kind: 'done'; summary: Record<OfflineOutcome, number> }
  | { kind: 'offline'; summary: Record<OfflineOutcome, number> }
  | { kind: 'revoked' }
  /** The server session ended: sign in again (same user) to send the queue. */
  | { kind: 'signed-out' }
  | { kind: 'error'; error: unknown; summary: Record<OfflineOutcome, number> };

const emptySummary = (): Record<OfflineOutcome, number> => ({
  applied: 0,
  duplicate: 0,
  conflict: 0,
  rejected: 0,
});

/** Wire form of a queued command (`OfflineCommandSchema`). */
export function toWire(command: QueuedCommand): Record<string, unknown> {
  return {
    clientRef: command.clientRef,
    type: command.type,
    capturedAt: command.capturedAt,
    payload: command.payload,
  };
}

/** Pending commands per site, in capture order, cut in batches of at most 100 (pure). */
export function planBatches(
  pending: readonly QueuedCommand[],
): Array<{ siteId: string; commands: QueuedCommand[] }> {
  const bySite = new Map<string, QueuedCommand[]>();
  for (const c of [...pending].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))) {
    const list = bySite.get(c.siteId) ?? [];
    list.push(c);
    bySite.set(c.siteId, list);
  }
  const batches: Array<{ siteId: string; commands: QueuedCommand[] }> = [];
  for (const [siteId, list] of bySite) {
    for (let i = 0; i < list.length; i += OFFLINE_SYNC_MAX_COMMANDS) {
      batches.push({ siteId, commands: list.slice(i, i + OFFLINE_SYNC_MAX_COMMANDS) });
    }
  }
  return batches;
}

let running = false;

async function withSyncLock(run: () => Promise<SyncReport>): Promise<SyncReport> {
  if (running) return { kind: 'busy' };
  running = true;
  try {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return await run();
    // One sender per browser: two tabs never post the same batch at once.
    const report = await locks.request('alq-offline-sync', { ifAvailable: true }, (lock) =>
      lock ? run() : Promise.resolve<SyncReport>({ kind: 'busy' }),
    );
    return report;
  } finally {
    running = false;
  }
}

/**
 * Sends the user's pending commands (`POST /offline/sync`, B9). `deviceNow` is read when each
 * batch is sent; the `clientRef` never changes, so a batch cut by a network error is simply sent
 * again and the server answers `duplicate` for what it already applied.
 */
export function syncNow(userId: string): Promise<SyncReport> {
  return withSyncLock(async () => {
    const pending = await commandsInState(userId, 'pending');
    await purgeSynced(userId);
    if (pending.length === 0) return { kind: 'idle' };
    const summary = emptySummary();
    let lastError: unknown = null;
    for (const batch of planBatches(pending)) {
      const device = await ensureDevice(userId, batch.siteId);
      if (device.kind === 'revoked') return { kind: 'revoked' };
      if (device.kind === 'unavailable') {
        if (isApiError(device.error) && device.error.code === 'NETWORK_ERROR') {
          return { kind: 'offline', summary };
        }
        if (isApiError(device.error) && device.error.status === 401) return { kind: 'signed-out' };
        return { kind: 'error', error: device.error, summary };
      }
      try {
        const answer = await apiFetch<OfflineSyncResultDto>('/offline/sync', {
          method: 'POST',
          siteId: batch.siteId,
          body: {
            deviceId: device.deviceId,
            deviceNow: new Date().toISOString(),
            commands: batch.commands.map(toWire),
          },
        });
        await applyResults(batch.commands, answer.results);
        for (const outcome of Object.keys(summary) as OfflineOutcome[]) {
          summary[outcome] += answer.summary[outcome] ?? 0;
        }
      } catch (error) {
        if (!isApiError(error)) return { kind: 'error', error, summary };
        if (error.code === 'NETWORK_ERROR') return { kind: 'offline', summary };
        if (error.status === 401) return { kind: 'signed-out' };
        if (error.code === 'DEVICE_REVOKED') {
          await markDeviceRevoked(userId);
          return { kind: 'revoked' };
        }
        // SITE_FORBIDDEN (site unassigned), 429, 5xx: keep the batch, try the other sites.
        lastError = error;
      }
    }
    return lastError ? { kind: 'error', error: lastError, summary } : { kind: 'done', summary };
  });
}
