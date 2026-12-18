import { DPA_TEMPLATE } from './dpa.js';
import { PRIVACY_TEMPLATE } from './privacy.js';
import { TERMS_TEMPLATE } from './terms.js';
import {
  LEGAL_DOCUMENT_IDS,
  type LegalDocumentId,
  type LegalTemplate,
  type LegalVersionDto,
} from './types.js';
import { DPA_TEMPLATE_1_1, PRIVACY_TEMPLATE_1_1, TERMS_TEMPLATE_1_1 } from './v1-1.js';
import { DPA_TEMPLATE_1_2, PRIVACY_TEMPLATE_1_2, TERMS_TEMPLATE_1_2 } from './v1-2.js';

/** Every version of every document, oldest first (B18). Never edit or remove a published one. */
export type LegalCatalog = Readonly<Record<LegalDocumentId, readonly LegalTemplate[]>>;

/**
 * B18 · the history of the legal documents. A new wording is a NEW entry at the end of its list
 * (higher `version`, later `effectiveFrom`, `changes` in plain Spanish); the published bodies
 * are frozen by `versions.spec.ts` (SHA-256 per version). The lawyer reviews each new entry.
 */
export const LEGAL_VERSIONS: LegalCatalog = {
  terms: [TERMS_TEMPLATE, TERMS_TEMPLATE_1_1, TERMS_TEMPLATE_1_2],
  dpa: [DPA_TEMPLATE, DPA_TEMPLATE_1_1, DPA_TEMPLATE_1_2],
  privacy: [PRIVACY_TEMPLATE, PRIVACY_TEMPLATE_1_1, PRIVACY_TEMPLATE_1_2],
};

/** Newest version of each document in the catalog (titles, `required`; not "in force"). */
export const LEGAL_TEMPLATES: Readonly<Record<LegalDocumentId, LegalTemplate>> = {
  terms: newest(LEGAL_VERSIONS.terms),
  dpa: newest(LEGAL_VERSIONS.dpa),
  privacy: newest(LEGAL_VERSIONS.privacy),
};

function newest(list: readonly LegalTemplate[]): LegalTemplate {
  const last = list[list.length - 1];
  if (!last) throw new Error('A legal document needs at least one version');
  return last;
}

/**
 * The version in force on `today` (Lima date): the newest one whose `effectiveFrom` has come.
 * Before the first date (a clock in the past) the first version is used.
 */
export function currentLegalTemplate(
  catalog: LegalCatalog,
  id: LegalDocumentId,
  today: string,
): LegalTemplate {
  const list = catalog[id];
  const first = list[0];
  if (!first) throw new Error(`Legal document ${id} has no version`);
  let current = first;
  for (const t of list) if (t.effectiveFrom <= today) current = t;
  return current;
}

/** The next version already published with a future date (null = none). */
export function upcomingLegalTemplate(
  catalog: LegalCatalog,
  id: LegalDocumentId,
  today: string,
): LegalTemplate | null {
  const current = currentLegalTemplate(catalog, id, today);
  const list = catalog[id];
  return list.slice(list.indexOf(current) + 1).find((t) => t.effectiveFrom > today) ?? null;
}

export function findLegalVersion(
  catalog: LegalCatalog,
  id: LegalDocumentId,
  version: string,
): LegalTemplate | null {
  return catalog[id].find((t) => t.version === version) ?? null;
}

/** `GET /legal/:doc/versions`: newest first, each marked CURRENT / PREVIOUS / UPCOMING. */
export function legalVersionList(
  catalog: LegalCatalog,
  id: LegalDocumentId,
  today: string,
): LegalVersionDto[] {
  const list = catalog[id];
  const at = list.indexOf(currentLegalTemplate(catalog, id, today));
  return list
    .map((t, i) => ({
      version: t.version,
      effectiveFrom: t.effectiveFrom,
      changes: t.changes,
      status:
        i === at ? ('CURRENT' as const) : i < at ? ('PREVIOUS' as const) : ('UPCOMING' as const),
    }))
    .reverse();
}

const VERSION = /^(\d{1,3})\.(\d{1,3})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function versionNumber(v: string): number | null {
  const m = VERSION.exec(v);
  return m ? Number(m[1]) * 1000 + Number(m[2]) : null;
}

/**
 * Rules of the catalog (checked by the unit tests, so a bad entry never ships): ids match,
 * versions "major.minor" strictly increasing, dates strictly increasing, same `required` and
 * 1–10 non-empty `changes` lines per version.
 */
export function checkLegalCatalog(catalog: LegalCatalog): string[] {
  const problems: string[] = [];
  for (const id of LEGAL_DOCUMENT_IDS) {
    const list = catalog[id];
    if (list.length === 0) problems.push(`${id}: no version`);
    list.forEach((t, i) => {
      const at = `${id}@${t.version}`;
      if (t.id !== id) problems.push(`${at}: id is ${t.id}`);
      if (versionNumber(t.version) === null) problems.push(`${at}: version is not "major.minor"`);
      if (!DATE.test(t.effectiveFrom)) problems.push(`${at}: effectiveFrom is not YYYY-MM-DD`);
      if (t.changes.length < 1 || t.changes.length > 10) problems.push(`${at}: 1–10 changes`);
      if (t.changes.some((c) => !c.trim() || c.length > 300))
        problems.push(`${at}: bad change line`);
      const prev = list[i - 1];
      if (!prev) return;
      if ((versionNumber(t.version) ?? 0) <= (versionNumber(prev.version) ?? 0)) {
        problems.push(`${at}: version not greater than ${prev.version}`);
      }
      if (t.effectiveFrom <= prev.effectiveFrom) problems.push(`${at}: effectiveFrom not later`);
      if (t.required !== prev.required) problems.push(`${at}: required changed`);
    });
  }
  return problems;
}
