import { LEGAL_VERSIONS, type LegalCatalog, type LegalTemplate } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { acceptableSince, syncLegalPublications } from './legal-publications.js';

const terms = LEGAL_VERSIONS.terms[0] as LegalTemplate;
/** Own catalog (B25: the real one has its own 1.1 from 2027-01-01): 1.0 of each, plus terms 1.1. */
const catalog: LegalCatalog = {
  terms: [terms, { ...terms, version: '1.1', effectiveFrom: '2027-01-10' }],
  dpa: [LEGAL_VERSIONS.dpa[0] as LegalTemplate],
  privacy: [LEGAL_VERSIONS.privacy[0] as LegalTemplate],
};

describe('B18 · legal publications', () => {
  it('the 14 days count from the later of the effective date and the first day served here', () => {
    const seen = new Map([['terms@1.1', '2027-02-01']]);
    // deployed after its date: from the deploy day
    expect(acceptableSince(catalog, 'terms', '2027-02-05', seen)).toBe('2027-02-01');
    // recorded before its date (published in advance): from the effective date
    const early = new Map([['terms@1.1', '2027-01-02']]);
    expect(acceptableSince(catalog, 'terms', '2027-01-20', early)).toBe('2027-01-10');
    // not recorded yet: from today, never from a past date
    expect(acceptableSince(catalog, 'terms', '2027-03-01', new Map())).toBe('2027-03-01');
  });

  it('records only the versions in force that are new; the first privacy policy needs no notice', async () => {
    const now = new Date('2027-01-11T15:00:00.000Z');
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const db = {
      legalPublication: {
        findMany: vi.fn().mockResolvedValue([{ documentId: 'terms', version: '1.0' }]),
        createMany,
      },
    };
    const added = await syncLegalPublications(db as never, catalog, '2027-01-11', now);
    expect(added).toBe(3);
    const { data, skipDuplicates } = createMany.mock.calls[0]?.[0] ?? {};
    expect(skipDuplicates).toBe(true);
    expect(
      data.map((d: { documentId: string; version: string }) => `${d.documentId}@${d.version}`),
    ).toEqual(['terms@1.1', 'dpa@1.0', 'privacy@1.0']);
    expect(data[2]).toMatchObject({
      familiesNotifiedAt: now,
      familiesNotified: 0,
      firstSeenAt: now,
    });
    expect(data[0]).not.toHaveProperty('familiesNotifiedAt');
  });

  it('a later privacy policy waits for its notice; nothing new → no insert', async () => {
    const createMany = vi.fn();
    const db = {
      legalPublication: {
        findMany: vi.fn().mockResolvedValue([
          { documentId: 'terms', version: '1.1' },
          { documentId: 'dpa', version: '1.0' },
          { documentId: 'privacy', version: '1.0' },
        ]),
        createMany,
      },
    };
    expect(await syncLegalPublications(db as never, catalog, '2027-01-11', new Date())).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
    const privacy = LEGAL_VERSIONS.privacy[0] as LegalTemplate;
    const next: LegalCatalog = {
      ...catalog,
      privacy: [privacy, { ...privacy, version: '1.1', effectiveFrom: '2027-01-05' }],
    };
    createMany.mockResolvedValue({ count: 1 });
    expect(await syncLegalPublications(db as never, next, '2027-01-11', new Date())).toBe(1);
    expect(createMany.mock.calls[0]?.[0].data[0]).not.toHaveProperty('familiesNotifiedAt');
  });
});
