import type { LegalAcceptanceDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { groupAcceptances } from './legal-groups';

const acceptance = (
  id: string,
  documentId: LegalAcceptanceDto['documentId'],
  version: string,
  acceptedAt: string,
): LegalAcceptanceDto => ({
  id,
  documentId,
  title: documentId,
  version,
  contentHash: 'a'.repeat(64),
  acceptedAt,
  acceptedBy: { id: 'u1', firstName: 'Rosa', lastName: 'Quispe' },
  customerDocument: 'DNI ****5678',
});

describe('groupAcceptances (F36)', () => {
  it('is empty without acceptances', () => {
    expect(groupAcceptances([])).toEqual([]);
  });

  it('groups by type in a fixed order with the newest acceptance in force', () => {
    const groups = groupAcceptances([
      acceptance('p1', 'privacy', '1.0', '2026-11-01T15:00:00.000Z'),
      acceptance('t1', 'terms', '1.0', '2026-11-01T15:00:00.000Z'),
      acceptance('t2', 'terms', '1.1', '2026-12-01T15:00:00.000Z'),
      acceptance('d1', 'dpa', '1.0', '2026-11-01T15:00:00.000Z'),
    ]);
    expect(groups.map((g) => g.documentId)).toEqual(['terms', 'dpa', 'privacy']);
    expect(groups[0]?.current.id).toBe('t2');
    expect(groups[0]?.history.map((a) => a.id)).toEqual(['t1']);
    expect(groups[1]?.history).toEqual([]);
  });

  it('does not trust the API order and breaks ties by id', () => {
    const groups = groupAcceptances([
      acceptance('t1', 'terms', '1.0', '2026-10-01T15:00:00.000Z'),
      acceptance('t3', 'terms', '1.1', '2026-12-01T15:00:00.000Z'),
      acceptance('t2', 'terms', '1.1', '2026-12-01T15:00:00.000Z'),
    ]);
    expect(groups[0]?.current.id).toBe('t3');
    expect(groups[0]?.history.map((a) => a.id)).toEqual(['t2', 't1']);
  });

  it('puts an unknown type last', () => {
    const odd = { ...acceptance('x1', 'terms', '1.0', '2026-11-01T15:00:00.000Z') };
    (odd as { documentId: string }).documentId = 'cookies';
    const groups = groupAcceptances([odd, acceptance('p1', 'privacy', '1.0', odd.acceptedAt)]);
    expect(groups.map((g) => g.documentId)).toEqual(['privacy', 'cookies']);
  });
});
