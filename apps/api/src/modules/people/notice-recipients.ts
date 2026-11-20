import type { Tx } from './people.db.js';

export interface NoticeGuardian {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isPrimary: boolean;
  user: { id: string; status: string; deletedAt: Date | null } | null;
}

/**
 * Guardians of a student that receive notices about them: link `receivesNotifications` and not
 * deleted. Oldest link first.
 */
export async function noticeGuardians(tx: Tx, studentId: string): Promise<NoticeGuardian[]> {
  const links = await tx.studentGuardian.findMany({
    where: { studentId, receivesNotifications: true, guardian: { deletedAt: null } },
    orderBy: [{ createdAt: 'asc' }, { guardianId: 'asc' }],
    select: {
      isPrimary: true,
      guardian: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          user: { select: { id: true, status: true, deletedAt: true } },
        },
      },
    },
  });
  return links.map((l) => ({ ...l.guardian, isPrimary: l.isPrimary }));
}

/** Users with a live portal account: each gets the in-app notification. */
export function inAppUserIds(guardians: NoticeGuardian[]): string[] {
  return guardians.flatMap((g) =>
    g.user && g.user.status === 'ACTIVE' && !g.user.deletedAt ? [g.user.id] : [],
  );
}

/**
 * The ONE guardian that gets the email (B11, decision of 11-nov-2026: save sends): the primary
 * guardian, or the oldest link when none is marked primary. The guardian setting "Recibir
 * correos" (`notifyByEmail`) is reserved for future general announcements and does not apply.
 */
export function emailRecipient(guardians: NoticeGuardian[]): NoticeGuardian | null {
  return guardians.find((g) => g.isPrimary) ?? guardians[0] ?? null;
}
