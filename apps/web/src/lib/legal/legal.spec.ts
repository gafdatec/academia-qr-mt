import { describe, expect, it } from 'vitest';
import { legalPreview } from '@/test/subscription-fixtures';
import {
  changeKind,
  changeText,
  deadlineText,
  legalPagePath,
  parseVersionParam,
  pendingSignature,
  upcomingNotice,
  updateDialogTitle,
  versionMeta,
} from './labels';

describe('legal labels (F23)', () => {
  it('accepts only "major.minor" versions from the address bar', () => {
    expect(parseVersionParam('1.0')).toBe('1.0');
    expect(parseVersionParam('12.345')).toBe('12.345');
    for (const bad of [null, '', '1', '1.0.0', 'v1.0', '1.0;drop', '../1.0', '1234.0']) {
      expect(parseVersionParam(bad)).toBeNull();
    }
  });

  it('builds the page address of a version (the one in force keeps the plain address)', () => {
    expect(legalPagePath('terms')).toBe('/legal/terminos');
    expect(legalPagePath('privacy', '1.1')).toBe('/legal/privacidad?version=1.1');
  });

  it('describes each version by its status', () => {
    const v = { version: '1.1', effectiveFrom: '2027-01-15' };
    expect(versionMeta({ ...v, status: 'CURRENT' })).toBe(
      'Versión 1.1 · vigente desde el 15/01/2027',
    );
    expect(versionMeta({ ...v, status: 'PREVIOUS' })).toContain('ya no está vigente');
    expect(versionMeta({ ...v, status: 'UPCOMING' })).toBe(
      'Versión 1.1 · regirá desde el 15/01/2027',
    );
    expect(upcomingNotice(v)).toBe('Ya se publicó la versión 1.1, que regirá desde el 15/01/2027.');
  });

  it('tells why a document waits: first time, new version or new academy data', () => {
    expect(changeKind({ version: '1.0', lastAcceptedVersion: null })).toBe('first');
    expect(changeKind({ version: '1.1', lastAcceptedVersion: '1.0' })).toBe('new-version');
    expect(changeKind({ version: '1.1', lastAcceptedVersion: '1.1' })).toBe('new-data');
    expect(changeText({ version: '1.1', lastAcceptedVersion: '1.0' })).toBe(
      'Cambió de la versión 1.0 a la 1.1.',
    );
    expect(changeText({ version: '1.0', lastAcceptedVersion: '1.0' })).toContain(
      'Cambiaron los datos de tu academia',
    );
  });

  it('titles the dialog by the strongest reason', () => {
    const [terms, dpa] = legalPreview();
    if (!terms || !dpa) throw new Error('fixture');
    expect(updateDialogTitle([terms])).toBe('Acepta los documentos del servicio');
    expect(updateDialogTitle([{ ...terms, lastAcceptedVersion: '1.0' }])).toBe(
      'Revisa los documentos con los datos nuevos',
    );
    expect(
      updateDialogTitle([
        { ...terms, lastAcceptedVersion: '1.0' },
        { ...dpa, version: '1.1', lastAcceptedVersion: '1.0' },
      ]),
    ).toBe('Hay una nueva versión de los documentos');
  });

  it('states the deadline, or that it already passed', () => {
    expect(deadlineText('2026-12-06', '2026-11-22')).toContain('Tienes hasta el 06/12/2026');
    expect(deadlineText('2026-12-06', '2026-12-06')).toContain('Tienes hasta el 06/12/2026');
    expect(deadlineText('2026-12-06', '2026-12-07')).toContain('Venció el plazo');
    expect(deadlineText(null, '2026-11-22')).toContain('Acéptalos');
  });

  it('signs only the pending texts, in a stable order', () => {
    const docs = legalPreview({ dpa: true });
    const sig = pendingSignature(docs);
    expect(sig).toBe(`privacy@1.0:${'3'.repeat(64)}|terms@1.0:${'1'.repeat(64)}`);
    expect(pendingSignature([...docs].reverse())).toBe(sig);
    expect(pendingSignature(legalPreview({ terms: true, dpa: true, privacy: true }))).toBe('');
  });
});
