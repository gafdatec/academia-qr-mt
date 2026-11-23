import type { Prisma } from '@alq/database';
import {
  currentLegalTemplate,
  LEGAL_DOCUMENT_IDS,
  type LegalCatalog,
  type LegalDocumentId,
  limaToday,
} from '@alq/shared';

type Db = Pick<Prisma.TransactionClient, 'legalPublication'>;

export const publicationKey = (id: string, version: string) => `${id}@${version}`;

/**
 * B18 · records the version of each document in force today the first time this installation
 * serves it (`legal_publications`). Idempotent (primary key + skipDuplicates). The very first
 * privacy policy an installation sees is marked as already told to the families: nothing
 * changed for them. Returns how many versions were new.
 */
export async function syncLegalPublications(
  db: Db,
  catalog: LegalCatalog,
  today: string,
  now: Date,
): Promise<number> {
  const existing = await db.legalPublication.findMany({
    select: { documentId: true, version: true },
  });
  const known = new Set(existing.map((e) => publicationKey(e.documentId, e.version)));
  const privacySeen = existing.some((e) => e.documentId === 'privacy');
  const data = LEGAL_DOCUMENT_IDS.map((id) => currentLegalTemplate(catalog, id, today))
    .filter((t) => !known.has(publicationKey(t.id, t.version)))
    .map((t) => ({
      documentId: t.id,
      version: t.version,
      effectiveFrom: new Date(`${t.effectiveFrom}T00:00:00.000Z`),
      firstSeenAt: now,
      ...(t.id === 'privacy' && !privacySeen
        ? { familiesNotifiedAt: now, familiesNotified: 0 }
        : {}),
    }));
  if (data.length === 0) return 0;
  await db.legalPublication.createMany({ data, skipDuplicates: true });
  return data.length;
}

/** Lima date when this installation first served each `document@version`. */
export async function firstSeenDates(db: Db): Promise<Map<string, string>> {
  const rows = await db.legalPublication.findMany({
    select: { documentId: true, version: true, firstSeenAt: true },
  });
  return new Map(
    rows.map((r) => [publicationKey(r.documentId, r.version), limaToday(r.firstSeenAt)]),
  );
}

/**
 * From when the 14 days to accept a version count: its `effectiveFrom`, or the day this
 * installation first served it if later (a version deployed after its date never starts with
 * fewer days). A version not recorded yet counts from `today`.
 */
export function acceptableSince(
  catalog: LegalCatalog,
  id: LegalDocumentId,
  today: string,
  seen: Map<string, string>,
): string {
  const t = currentLegalTemplate(catalog, id, today);
  const first = seen.get(publicationKey(id, t.version)) ?? today;
  // ISO dates: the later one sorts last
  return [first, t.effectiveFrom].sort()[1] ?? first;
}
