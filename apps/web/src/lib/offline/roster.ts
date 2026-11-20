import type { OfflineRosterDto, RosterStudentDto } from '@alq/shared';
import { apiFetch } from '@/lib/api/client';
import { offlineDb, type RosterRecord } from './db';
import { notifyOfflineChange } from './events';

/** Refresh the copy this often while the scanner is open (§7.6: every 15 min). */
export const ROSTER_REFRESH_MS = 15 * 60 * 1000;
/** Older copies get a warning (§7.6: more than 24 h). */
export const ROSTER_STALE_MS = 24 * 60 * 60 * 1000;

export const rosterKey = (userId: string, siteId: string) => `${userId}|${siteId}`;

/**
 * Applies a `GET /offline/roster` answer (B9): a full answer replaces everything; a delta upserts
 * the changed students and deletes the ones missing from `studentIds`. Groups, debts and the key
 * are always complete, so they are replaced. Pure (unit-tested).
 */
export function mergeRoster(
  previous: RosterRecord | null,
  dto: OfflineRosterDto,
  userId: string,
  fetchedAt: number,
): RosterRecord {
  let students: RosterStudentDto[];
  if (dto.full || !previous) {
    students = dto.students;
  } else {
    const byId = new Map(previous.students.map((s) => [s.id, s]));
    for (const changed of dto.students) byId.set(changed.id, changed);
    const keep = new Set(dto.studentIds);
    students = [...byId.values()].filter((s) => keep.has(s.id));
  }
  return {
    key: rosterKey(userId, dto.site.id),
    userId,
    siteId: dto.site.id,
    site: dto.site,
    cursor: dto.cursor,
    fetchedAt,
    students,
    groups: dto.groups,
    debts: dto.debts,
    qrKey: dto.qrKey,
  };
}

export async function loadRoster(userId: string, siteId: string): Promise<RosterRecord | null> {
  const db = offlineDb();
  if (!db) return null;
  try {
    return (await db.rosters.get(rosterKey(userId, siteId))) ?? null;
  } catch {
    return null;
  }
}

function rosterPath(deviceId: string, since: string | null): string {
  const query = new URLSearchParams({ deviceId });
  if (since) query.set('since', since);
  return `/offline/roster?${query.toString()}`;
}

/**
 * Downloads the roster of a site (delta from the stored cursor). When the academy's QR key
 * changed (`keyId`), the whole roster is downloaded again. Throws `ApiError` (the caller decides
 * what a network error or DEVICE_REVOKED means).
 */
export async function refreshRoster(
  userId: string,
  siteId: string,
  deviceId: string,
  now: () => number = Date.now,
): Promise<RosterRecord> {
  const previous = await loadRoster(userId, siteId);
  let dto = await apiFetch<OfflineRosterDto>(rosterPath(deviceId, previous?.cursor ?? null), {
    siteId,
  });
  let base = previous;
  if (previous && dto.qrKey.keyId !== previous.qrKey.keyId && !dto.full) {
    dto = await apiFetch<OfflineRosterDto>(rosterPath(deviceId, null), { siteId });
    base = null;
  }
  const record = mergeRoster(base, dto, userId, now());
  const db = offlineDb();
  if (db) {
    await db.rosters.put(record);
    notifyOfflineChange();
  }
  return record;
}

export function rosterIsStale(roster: Pick<RosterRecord, 'fetchedAt'>, now = Date.now()): boolean {
  return now - roster.fetchedAt > ROSTER_STALE_MS;
}
