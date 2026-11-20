import { type DocumentTypeName, importKey } from '@alq/shared';
import type { Tx } from '../people/people.db.js';

/**
 * What the database already holds for the rows of a file, read once per preview/load (inside the
 * load transaction, after the import lock, so nothing changes under the plan). Names are
 * compared with `importKey` (no accents, case or extra spaces).
 */
export interface SiteInfo {
  id: string;
  name: string;
  active: boolean;
  dueSoonReminderDays: number;
}

export interface GroupInfo {
  id: string;
  siteId: string;
  active: boolean;
  deleted: boolean;
  capacity: number | null;
  minBirthYear: number | null;
  maxBirthYear: number | null;
  openEnrollments: number;
}

export interface PlanInfo {
  id: string;
  siteId: string;
  active: boolean;
  amount: string;
  billingMode: string;
  dueDay: number | null;
}

export interface PersonInfo {
  id: string;
  documentType: DocumentTypeName;
  deleted: boolean;
}

export interface Snapshot {
  /** importKey(name) and importKey(code) → site. */
  sites: Map<string, SiteInfo>;
  /** `${siteId}|${importKey(name)}` → group (deleted ones too: their names stay taken). */
  groups: Map<string, GroupInfo>;
  plans: Map<string, PlanInfo>;
  /** Document number → guardians / students with it (any document type). */
  guardians: Map<string, PersonInfo[]>;
  students: Map<string, PersonInfo[]>;
}

export const catalogKey = (siteId: string, nameKey: string) => `${siteId}|${nameKey}`;

function byDocument(rows: Array<PersonInfo & { documentNumber: string }>) {
  const out = new Map<string, PersonInfo[]>();
  for (const { documentNumber, ...p } of rows) {
    out.set(documentNumber, [...(out.get(documentNumber) ?? []), p]);
  }
  return out;
}

export async function loadSnapshot(
  db: Tx,
  docs: { guardians: string[]; students: string[] },
  opts: { lockGroups: boolean } = { lockGroups: false },
): Promise<Snapshot> {
  if (opts.lockGroups) {
    // The load counts free places like EnrollmentsService (group FOR UPDATE): a normal enrollment
    // waits for the load and the load never overfills a group (B15-B BIZ-02).
    await db.$queryRaw`SELECT g.id FROM groups g JOIN sites s ON s.id = g.site_id
      WHERE s.deleted_at IS NULL AND g.deleted_at IS NULL ORDER BY g.id FOR UPDATE OF g`;
  }
  const siteRows = await db.site.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, code: true, status: true, dueSoonReminderDays: true },
  });
  const sites = new Map<string, SiteInfo>();
  const ambiguous = new Set<string>();
  for (const s of siteRows) {
    const info = {
      id: s.id,
      name: s.name,
      active: s.status === 'ACTIVE',
      dueSoonReminderDays: s.dueSoonReminderDays,
    };
    for (const k of new Set([importKey(s.code), importKey(s.name)])) {
      if (sites.has(k) && sites.get(k)?.id !== s.id) ambiguous.add(k);
      sites.set(k, info);
    }
  }
  // Two sites with the same name: the file must use the site code instead.
  for (const k of ambiguous) sites.delete(k);
  const siteIds = siteRows.map((s) => s.id);
  const [groupRows, planRows, guardianRows, studentRows] = await Promise.all([
    db.group.findMany({
      where: { siteId: { in: siteIds } },
      select: {
        id: true,
        siteId: true,
        name: true,
        status: true,
        deletedAt: true,
        capacity: true,
        minBirthYear: true,
        maxBirthYear: true,
        _count: { select: { enrollments: { where: { status: { in: ['ACTIVE', 'PAUSED'] } } } } },
      },
    }),
    db.feePlan.findMany({
      where: { siteId: { in: siteIds } },
      select: {
        id: true,
        siteId: true,
        name: true,
        isActive: true,
        amount: true,
        billingMode: true,
        dueDay: true,
      },
    }),
    db.guardian.findMany({
      where: { documentNumber: { in: docs.guardians } },
      select: { id: true, documentType: true, documentNumber: true, deletedAt: true },
    }),
    db.student.findMany({
      where: { documentNumber: { in: docs.students } },
      select: { id: true, documentType: true, documentNumber: true, deletedAt: true },
    }),
  ]);
  const groups = new Map<string, GroupInfo>();
  for (const g of groupRows) {
    const k = catalogKey(g.siteId, importKey(g.name));
    // A live group wins over a deleted one with the same name.
    if (groups.get(k)?.deleted === false) continue;
    groups.set(k, {
      id: g.id,
      siteId: g.siteId,
      active: g.status === 'ACTIVE' && g.deletedAt === null,
      deleted: g.deletedAt !== null,
      capacity: g.capacity,
      minBirthYear: g.minBirthYear,
      maxBirthYear: g.maxBirthYear,
      openEnrollments: g._count.enrollments,
    });
  }
  const plans = new Map<string, PlanInfo>();
  for (const p of planRows) {
    plans.set(catalogKey(p.siteId, importKey(p.name)), {
      id: p.id,
      siteId: p.siteId,
      active: p.isActive,
      amount: p.amount.toFixed(2),
      billingMode: p.billingMode,
      dueDay: p.dueDay,
    });
  }
  const person = (r: {
    id: string;
    documentType: DocumentTypeName;
    documentNumber: string;
    deletedAt: Date | null;
  }) => ({
    id: r.id,
    documentType: r.documentType,
    documentNumber: r.documentNumber,
    deleted: r.deletedAt !== null,
  });
  return {
    sites,
    groups,
    plans,
    guardians: byDocument(guardianRows.map(person)),
    students: byDocument(studentRows.map(person)),
  };
}
