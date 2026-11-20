import { describe, expect, it } from 'vitest';
import { sanitizeSnapshot } from './audit.service.js';

describe('sanitizeSnapshot', () => {
  it('drops secret-looking keys at any depth and keeps the rest', () => {
    const out = sanitizeSnapshot({
      label: 'Cel',
      passwordHash: 'x',
      nested: { refreshToken: 't', newPassword: 'p', keep: 1, when: new Date(0) },
    });
    expect(out).toEqual({ label: 'Cel', nested: { keep: 1, when: '1970-01-01T00:00:00.000Z' } });
  });

  it('drops temporary passwords (admin create / reset)', () => {
    expect(sanitizeSnapshot({ id: 'u1', temporaryPassword: 'Tmp-X9kQ7mZ2wA' })).toEqual({
      id: 'u1',
    });
  });

  it('masks identity documents at any depth, also when already masked', () => {
    expect(
      sanitizeSnapshot({
        documentNumber: '70000001',
        dni: '12345678',
        guardianDni: '87654321',
        nested: { studentDocumentNumber: '*****001', documentType: 'DNI', count: 3 },
      }),
    ).toEqual({
      documentNumber: '*****001',
      dni: '*****678',
      guardianDni: '*****321',
      nested: { studentDocumentNumber: '*****001', documentType: 'DNI', count: 3 },
    });
  });

  it('bounds depth and array size', () => {
    const deep = { a: { b: { c: { d: { e: 1 } } } } };
    expect(JSON.stringify(sanitizeSnapshot(deep))).toContain('[truncated]');
    expect(
      (sanitizeSnapshot({ list: Array.from({ length: 80 }, (_, i) => i) }) as { list: number[] })
        .list,
    ).toHaveLength(50);
  });
});
