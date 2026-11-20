import { can, type MeResponse } from '@alq/shared';
import { offlineDb } from './db';
import { notifyOfflineChange } from './events';

/**
 * Offline session (ARQUITECTURA §7.5, decision F7): the last `/me` confirmed by the server is
 * kept on the phone for staff who take attendance (and, since F9, for families: see below). Without Internet the admin area opens with
 * it for at most 72 h after that confirmation, and only the scanner and the sync tray work.
 * It grants nothing on the server: every request still needs the session cookies, and the queue
 * is only accepted from the same user with a registered, non-revoked device.
 */
export const OFFLINE_SESSION_MAX_AGE_MS = 72 * 60 * 60 * 1000;

/**
 * F9 (decision 16): families keep their session copy for 30 days, and with it only the saved QR
 * of their children opens (`/portal/qr`). The QR is theirs already (same reach as a screenshot);
 * staff can rotate it at any time and the copy is replaced at the next connection.
 */
export const FAMILY_OFFLINE_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The only portal route that works with the offline session. */
export const FAMILY_OFFLINE_ROUTE = '/portal/qr';

export function isFamilyOfflineRoute(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === FAMILY_OFFLINE_ROUTE;
}

export function isFamily(me: Pick<MeResponse, 'role'>): boolean {
  return me.role === 'GUARDIAN' || me.role === 'STUDENT';
}

/** How long the copy of this user's `/me` opens the app without a connection (0 = never). */
export function offlineSessionMaxAge(me: Pick<MeResponse, 'role'>): number {
  if (takesAttendance(me)) return OFFLINE_SESSION_MAX_AGE_MS;
  return isFamily(me) ? FAMILY_OFFLINE_SESSION_MAX_AGE_MS : 0;
}

/** Routes that work with the offline session. */
export const OFFLINE_ROUTES = ['/admin/escaner', '/admin/sincronizacion'] as const;

export function isOfflineRoute(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '');
  return OFFLINE_ROUTES.some((route) => path === route);
}

export function takesAttendance(me: Pick<MeResponse, 'role'>): boolean {
  return can(me.role, 'attendance', 'write');
}

/** Where the current `/me` came from: the server, or this phone (no connection). */
export type SessionSource = 'server' | 'device';

let source: SessionSource = 'server';
const listeners = new Set<() => void>();

export function sessionSource(): SessionSource {
  return source;
}

export function setSessionSource(next: SessionSource): void {
  if (next === source) return;
  source = next;
  for (const listener of listeners) listener();
}

export function subscribeSessionSource(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Called after every successful `/me`. A different user signing in on this browser removes the
 * previous users' copies (sessions and rosters with personal data), never their queues.
 */
export async function rememberSession(me: MeResponse, now: number = Date.now()): Promise<void> {
  const db = offlineDb();
  if (!db) return;
  try {
    await db.transaction('rw', db.sessions, db.rosters, db.familyQrs, async () => {
      await db.sessions.where('userId').notEqual(me.id).delete();
      await db.rosters.where('userId').notEqual(me.id).delete();
      await db.familyQrs.where('userId').notEqual(me.id).delete();
      if (offlineSessionMaxAge(me) > 0) await db.sessions.put({ userId: me.id, me, savedAt: now });
      else await db.sessions.delete(me.id);
    });
  } catch {
    // storage full or blocked: the offline session is simply not available
  }
}

/** The newest stored session still inside its window (72 h staff, 30 days families), or null. */
export async function loadOfflineSession(now: number = Date.now()): Promise<MeResponse | null> {
  const db = offlineDb();
  if (!db) return null;
  try {
    const newest = await db.sessions.orderBy('savedAt').last();
    if (!newest) return null;
    const age = now - newest.savedAt;
    return age >= 0 && age <= offlineSessionMaxAge(newest.me) ? newest.me : null;
  } catch {
    return null;
  }
}

/**
 * Logout: the session copy, the rosters (names and DNI of students) and the saved family QRs
 * are deleted. The queue and the device id stay: the same user sends the queue after signing in
 * again.
 */
export async function forgetUserData(userId: string | null): Promise<void> {
  const db = offlineDb();
  if (!db) return;
  try {
    await db.transaction('rw', db.sessions, db.rosters, db.familyQrs, async () => {
      if (userId) {
        await db.sessions.delete(userId);
        await db.rosters.where('userId').equals(userId).delete();
        await db.familyQrs.where('userId').equals(userId).delete();
      } else {
        await db.sessions.clear();
        await db.rosters.clear();
        await db.familyQrs.clear();
      }
    });
  } catch {
    // nothing stored
  }
  notifyOfflineChange();
}
