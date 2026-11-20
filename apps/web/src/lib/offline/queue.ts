import type { OfflineCommandResultDto } from '@alq/shared';
import { offlineDb, type QueuedCommand, type QueuedCommandState } from './db';
import { notifyOfflineChange } from './events';

/** Synced commands stay this long for the tray ("enviadas"), then they are purged. */
export const SYNCED_KEEP_MS = 3 * 24 * 60 * 60 * 1000;

export type NewCommand = Omit<QueuedCommand, 'state' | 'result' | 'updatedAt'>;

/**
 * Adds a capture to the queue. The `clientRef` is the key: putting the same reading twice keeps
 * one row, and the server answers `duplicate` if an earlier online attempt already landed.
 */
export async function enqueue(command: NewCommand, now: number = Date.now()): Promise<boolean> {
  const db = offlineDb();
  if (!db) return false;
  try {
    const existing = await db.commands.get(command.clientRef);
    if (!existing) {
      await db.commands.add({ ...command, state: 'pending', result: null, updatedAt: now });
    }
    notifyOfflineChange();
    return true;
  } catch {
    return false;
  }
}

/** All commands of the user, oldest capture first. */
export async function listCommands(userId: string): Promise<QueuedCommand[]> {
  const db = offlineDb();
  if (!db) return [];
  try {
    const rows = await db.commands.where('userId').equals(userId).toArray();
    return rows.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  } catch {
    return [];
  }
}

export async function commandsInState(
  userId: string,
  state: QueuedCommandState,
): Promise<QueuedCommand[]> {
  const db = offlineDb();
  if (!db) return [];
  try {
    const rows = await db.commands.where('[userId+state]').equals([userId, state]).toArray();
    return rows.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  } catch {
    return [];
  }
}

export interface QueueCounts {
  pending: number;
  conflict: number;
  rejected: number;
  synced: number;
}

export async function countCommands(userId: string): Promise<QueueCounts> {
  const counts: QueueCounts = { pending: 0, conflict: 0, rejected: 0, synced: 0 };
  for (const row of await listCommands(userId)) counts[row.state] += 1;
  return counts;
}

/** The admin drops a conflict, a rejection or (revoked device) a pending capture. */
export async function discardCommand(userId: string, clientRef: string): Promise<void> {
  const db = offlineDb();
  if (!db) return;
  const row = await db.commands.get(clientRef);
  if (row?.userId !== userId) return;
  await db.commands.delete(clientRef);
  notifyOfflineChange();
}

/** Maps one server result onto the stored command (pure). */
export function settle(
  command: QueuedCommand,
  result: OfflineCommandResultDto,
  now: number,
): QueuedCommand {
  const state: QueuedCommandState =
    result.outcome === 'applied' || result.outcome === 'duplicate' ? 'synced' : result.outcome;
  return {
    ...command,
    state,
    local:
      result.student && !command.local.student
        ? { ...command.local, student: result.student }
        : command.local,
    result: {
      outcome: result.outcome,
      code: result.code,
      detail: result.detail,
      status: result.attendance?.status ?? null,
      checkedInAt: result.attendance?.checkedInAt ?? null,
      groupName: result.attendance?.group.name ?? null,
      receiptNumber: result.payment?.receiptNumber ?? null,
      paymentId: result.payment?.id ?? null,
    },
    updatedAt: now,
  };
}

/** Stores the answers of one batch (matched by `clientRef`, never by position alone). */
export async function applyResults(
  commands: readonly QueuedCommand[],
  results: readonly OfflineCommandResultDto[],
  now: number = Date.now(),
): Promise<QueuedCommand[]> {
  const db = offlineDb();
  const byRef = new Map(commands.map((c) => [c.clientRef, c]));
  const settled: QueuedCommand[] = [];
  for (const result of results) {
    const command =
      (result.clientRef ? byRef.get(result.clientRef) : undefined) ?? commands[result.index];
    if (!command || (result.clientRef && result.clientRef !== command.clientRef)) continue;
    settled.push(settle(command, result, now));
  }
  if (db && settled.length > 0) {
    await db.commands.bulkPut(settled);
    notifyOfflineChange();
  }
  return settled;
}

/** Removes synced commands older than {@link SYNCED_KEEP_MS}. */
export async function purgeSynced(userId: string, now: number = Date.now()): Promise<void> {
  const db = offlineDb();
  if (!db) return;
  try {
    await db.commands
      .where('[userId+state]')
      .equals([userId, 'synced'])
      .filter((c) => now - c.updatedAt > SYNCED_KEEP_MS)
      .delete();
  } catch {
    // purge again next time
  }
}
