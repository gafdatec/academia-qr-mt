import type { QrCodeDto } from '@alq/shared';
import { type FamilyQrRecord, offlineDb } from '@/lib/offline/db';

/**
 * QR copies of the family portal (F9, decision 16). The phone keeps what the API returned for
 * the signed-in guardian's children (or the student): the code they already own. Copies are
 * replaced on every successful read, dropped when the API says the student is gone, and wiped
 * on logout or when another user signs in on this browser (`session-cache.ts`).
 */
export interface QrOwner {
  id: string;
  firstName: string;
  lastName: string;
}

const key = (userId: string, studentId: string) => `${userId}|${studentId}`;

export async function saveFamilyQr(
  userId: string,
  owner: QrOwner,
  qr: Pick<QrCodeDto, 'qrVersion' | 'svg'>,
  now: number = Date.now(),
): Promise<void> {
  try {
    await offlineDb()?.familyQrs.put({
      key: key(userId, owner.id),
      userId,
      studentId: owner.id,
      firstName: owner.firstName,
      lastName: owner.lastName,
      qrVersion: qr.qrVersion,
      svg: qr.svg,
      savedAt: now,
    });
  } catch {
    // storage full or blocked: the QR simply needs a connection
  }
}

export async function loadFamilyQr(
  userId: string,
  studentId: string,
): Promise<FamilyQrRecord | null> {
  try {
    return (await offlineDb()?.familyQrs.get(key(userId, studentId))) ?? null;
  } catch {
    return null;
  }
}

/** Every copy of this user, by name. */
export async function listFamilyQrs(userId: string): Promise<FamilyQrRecord[]> {
  try {
    const rows = (await offlineDb()?.familyQrs.where('userId').equals(userId).toArray()) ?? [];
    return rows.sort((a, b) =>
      `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'es'),
    );
  } catch {
    return [];
  }
}

export async function deleteFamilyQr(userId: string, studentId: string): Promise<void> {
  try {
    await offlineDb()?.familyQrs.delete(key(userId, studentId));
  } catch {
    // nothing stored
  }
}

/** Drops the copies of students the server no longer lists for this user (unlinked child). */
export async function pruneFamilyQrs(userId: string, keepIds: readonly string[]): Promise<void> {
  const keep = new Set(keepIds);
  try {
    await offlineDb()
      ?.familyQrs.where('userId')
      .equals(userId)
      .filter((row) => !keep.has(row.studentId))
      .delete();
  } catch {
    // nothing stored
  }
}
