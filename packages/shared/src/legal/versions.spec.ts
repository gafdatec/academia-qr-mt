import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LegalTemplate } from './types.js';
import {
  checkLegalCatalog,
  currentLegalTemplate,
  findLegalVersion,
  LEGAL_TEMPLATES,
  LEGAL_VERSIONS,
  type LegalCatalog,
  legalVersionList,
  upcomingLegalTemplate,
} from './versions.js';

/**
 * B18 · SHA-256 of every PUBLISHED version (title, version, date, required, changes and body).
 * A failing hash means a published text was edited: undo it and add a new version instead
 * (`LEGAL_VERSIONS`). A new version is pinned here after the lawyer approved it.
 */
const PUBLISHED: Record<string, string> = {
  'terms@1.0': '8d20a7e563b1ee7ebf66a569211336ebe72eecb0ba3470ff5f50e0227b31cf0c',
  'dpa@1.0': '66a2b3cd50dcf93b0ba907a3cb5bffe06f010119e66f5c5c4838adfc0ea4ea46',
  'privacy@1.0': 'f38c1599416335d533d2fc300a3959e85b60ab6bcc4034bff79b290769fdce17',
  // B25 · version 1.1 (trial limit, deletion of unpaid trials, Acadexy, Resend), draft for the lawyer.
  // B29: 4.5 says the unpaid trial is powered off (1.1 not in force yet, no acceptances).
  'terms@1.1': '0295fc4469224ca6a8d0f97705271a293d1b1f85b2bef38aae21458edf47a4f0',
  'dpa@1.1': '28a5976164b828cca504f677ac38616568e8a68d095c8b9028feed5dc26bcd06',
  'privacy@1.1': 'c4ff7c6f6cb719f384ba775953feb578a73c733818f37b026fadcfe3684223da',
};

const fingerprint = (t: LegalTemplate) => {
  const { title, version, effectiveFrom, required, changes, body } = t;
  const json = JSON.stringify({ title, version, effectiveFrom, required, changes, body });
  return createHash('sha256').update(json).digest('hex');
};

const v = (version: string, effectiveFrom: string, over: Partial<LegalTemplate> = {}) => ({
  ...LEGAL_TEMPLATES.terms,
  version,
  effectiveFrom,
  changes: [`Cambios de la ${version}.`],
  body: `# T\n\nVersión {{doc.version}} · ${version}`,
  ...over,
});

const catalog: LegalCatalog = {
  ...LEGAL_VERSIONS,
  terms: [v('1.0', '2026-11-22'), v('1.1', '2027-01-10'), v('2.0', '2027-03-01')],
};

describe('legal versions (B18)', () => {
  it('the real catalog follows the rules', () => {
    expect(checkLegalCatalog(LEGAL_VERSIONS)).toEqual([]);
  });

  it('published versions are frozen (edit = new version) and every version is pinned', () => {
    const actual = Object.fromEntries(
      Object.values(LEGAL_VERSIONS)
        .flat()
        .map((t) => [`${t.id}@${t.version}`, fingerprint(t)]),
    );
    expect(actual).toEqual(PUBLISHED);
  });

  it('LEGAL_TEMPLATES is the newest entry of each list', () => {
    for (const [id, list] of Object.entries(LEGAL_VERSIONS)) {
      expect(LEGAL_TEMPLATES[id as keyof typeof LEGAL_TEMPLATES]).toBe(list[list.length - 1]);
    }
  });

  it('current = newest version whose date has come; upcoming = the next one with a future date', () => {
    expect(currentLegalTemplate(catalog, 'terms', '2026-12-31').version).toBe('1.0');
    expect(upcomingLegalTemplate(catalog, 'terms', '2026-12-31')?.version).toBe('1.1');
    expect(currentLegalTemplate(catalog, 'terms', '2027-01-10').version).toBe('1.1');
    expect(upcomingLegalTemplate(catalog, 'terms', '2027-01-10')?.version).toBe('2.0');
    expect(currentLegalTemplate(catalog, 'terms', '2027-06-01').version).toBe('2.0');
    expect(upcomingLegalTemplate(catalog, 'terms', '2027-06-01')).toBeNull();
    // a clock before the first date still shows the first version
    expect(currentLegalTemplate(catalog, 'terms', '2020-01-01').version).toBe('1.0');
  });

  it('version list: newest first with its status', () => {
    expect(
      legalVersionList(catalog, 'terms', '2027-02-01').map((x) => [x.version, x.status]),
    ).toEqual([
      ['2.0', 'UPCOMING'],
      ['1.1', 'CURRENT'],
      ['1.0', 'PREVIOUS'],
    ]);
    expect(findLegalVersion(catalog, 'terms', '1.1')?.effectiveFrom).toBe('2027-01-10');
    expect(findLegalVersion(catalog, 'terms', '9.9')).toBeNull();
  });

  it('rejects bad catalogs: order, format, dates, required, changes', () => {
    const bad = (terms: LegalTemplate[]) => checkLegalCatalog({ ...LEGAL_VERSIONS, terms });
    expect(bad([v('1.1', '2027-01-01'), v('1.0', '2027-02-01')])).toEqual([
      'terms@1.0: version not greater than 1.1',
    ]);
    expect(bad([v('1.0', '2027-01-01'), v('1.10', '2027-01-01')])).toEqual([
      'terms@1.10: effectiveFrom not later',
    ]);
    expect(bad([v('v1', '2027-1-1')])).toEqual([
      'terms@v1: version is not "major.minor"',
      'terms@v1: effectiveFrom is not YYYY-MM-DD',
    ]);
    expect(bad([v('1.0', '2027-01-01'), v('1.1', '2027-02-01', { required: false })])).toEqual([
      'terms@1.1: required changed',
    ]);
    expect(bad([v('1.0', '2027-01-01', { changes: [] })])).toEqual(['terms@1.0: 1–10 changes']);
    expect(bad([v('1.0', '2027-01-01', { changes: [' '] })])).toEqual([
      'terms@1.0: bad change line',
    ]);
    expect(bad([v('1.0', '2027-01-01', { id: 'dpa' })])).toEqual(['terms@1.0: id is dpa']);
    expect(checkLegalCatalog({ ...LEGAL_VERSIONS, dpa: [] })).toEqual(['dpa: no version']);
  });
});
