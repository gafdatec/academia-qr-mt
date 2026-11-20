import { describe, expect, it } from 'vitest';
import { type AuditListParams, auditLogsPath } from './audit-api';
import { auditChanges } from './changes';
import { actorLabel, entityLabel, fieldLabel, formatAuditValue } from './labels';

const SITE = '0190a000-0000-7000-8000-00000000000a';
const USER = '0190a000-0000-7000-8000-000000000001';
const base: AuditListParams = {
  action: 'ALL',
  entity: 'ALL',
  entityId: null,
  actorId: null,
  siteId: null,
  from: '',
  to: '',
  page: 1,
};

describe('auditLogsPath', () => {
  it('sends only the page without filters (never x-site-id: admin data)', () => {
    expect(auditLogsPath(base)).toBe('/audit-logs?page=1&pageSize=25');
  });

  it('turns Lima dates into instants; "Hasta" includes the whole day', () => {
    const q = new URLSearchParams(
      auditLogsPath({ ...base, from: '2026-11-01', to: '2026-11-11' }).split('?')[1],
    );
    expect(q.get('from')).toBe('2026-11-01T00:00:00-05:00');
    expect(q.get('to')).toBe('2026-11-12T00:00:00-05:00');
  });

  it('sends the chosen filters and drops values the API would reject', () => {
    const ok = auditLogsPath({
      ...base,
      action: 'EXPORT',
      entity: 'report',
      siteId: SITE,
      actorId: USER,
      entityId: 'abc',
      page: 3,
    });
    expect(ok).toContain('action=EXPORT');
    expect(ok).toContain('entity=report');
    expect(ok).toContain(`siteId=${SITE}`);
    expect(ok).toContain(`actorId=${USER}`);
    expect(ok).toContain('entityId=abc');
    expect(ok).toContain('page=3');
    const bad = auditLogsPath({
      ...base,
      entity: 'Student; DROP',
      siteId: 'x',
      actorId: '1',
      entityId: 'z'.repeat(65),
      from: '2026-11',
    });
    expect(bad).toBe('/audit-logs?page=1&pageSize=25');
  });
});

describe('auditChanges', () => {
  it('marks changed, added and removed fields; equal ones are unchanged', () => {
    const rows = auditChanges(
      { firstName: 'Mateo', status: 'ACTIVE', phone: '964' },
      { firstName: 'Mateo', status: 'INACTIVE', email: 'a@b.pe' },
    );
    expect(rows).toEqual([
      { key: 'firstName', before: 'Mateo', after: 'Mateo', changed: false },
      { key: 'status', before: 'ACTIVE', after: 'INACTIVE', changed: true },
      { key: 'phone', before: '964', after: undefined, changed: true },
      { key: 'email', before: undefined, after: 'a@b.pe', changed: true },
    ]);
  });

  it('opens one level of nesting (export filters) and handles empty snapshots', () => {
    const rows = auditChanges(null, {
      report: 'payments',
      filters: { from: '2026-11-01', method: 'YAPE' },
      rows: 12,
    });
    expect(rows.map((r) => r.key)).toEqual(['report', 'filters.from', 'filters.method', 'rows']);
    expect(auditChanges(null, null)).toEqual([]);
    expect(auditChanges(null, 'x')).toEqual([
      { key: 'valor', before: undefined, after: 'x', changed: true },
    ]);
  });
});

describe('audit labels', () => {
  it('formats values as plain text', () => {
    expect(formatAuditValue(null)).toBe('—');
    expect(formatAuditValue(true)).toBe('Sí');
    expect(formatAuditValue(12)).toBe('12');
    expect(formatAuditValue(['A', 'B'])).toBe('A, B');
    expect(formatAuditValue({ a: 1 })).toBe('{"a":1}');
    expect(formatAuditValue('<script>x</script>')).toBe('<script>x</script>');
    expect(formatAuditValue('x'.repeat(250))).toHaveLength(201);
    expect(formatAuditValue('2026-11-11T15:00:00.000Z')).toMatch(/11\/11\/2026/);
  });

  it('names fields, entities and actors in Spanish', () => {
    expect(fieldLabel('documentNumber')).toBe('N.º de documento');
    expect(fieldLabel('filters.from')).toBe('Filtros › Desde');
    expect(fieldLabel('graceDays')).toBe('grace days');
    expect(entityLabel('fee_plan')).toBe('Plan');
    expect(entityLabel('new_thing')).toBe('new thing');
    expect(actorLabel({ actorId: null, actor: null })).toBe('Sistema');
    expect(actorLabel({ actorId: USER, actor: null })).toBe('Usuario eliminado');
    expect(actorLabel({ actorId: USER, actor: { firstName: 'Ana', lastName: 'Pérez' } })).toBe(
      'Ana Pérez',
    );
  });
});
