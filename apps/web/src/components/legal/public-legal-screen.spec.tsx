// @vitest-environment happy-dom
import type { LegalDocumentDto, LegalVersionDto } from '@alq/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeQueryClient } from '@/lib/query-client';
import { type ApiCall, fakeApi, json, problem } from '@/test/fake-api';
import { PublicLegalScreen } from './public-legal-screen';

const VERSIONS: LegalVersionDto[] = [
  { version: '1.2', effectiveFrom: '2027-03-01', changes: ['Nuevo plazo.'], status: 'UPCOMING' },
  { version: '1.1', effectiveFrom: '2027-01-15', changes: ['Nuevo soporte.'], status: 'CURRENT' },
  {
    version: '1.0',
    effectiveFrom: '2026-11-22',
    changes: ['Primera versión.'],
    status: 'PREVIOUS',
  },
];

function legalDoc(version: string, over: Partial<LegalDocumentDto> = {}): LegalDocumentDto {
  const v = VERSIONS.find((x) => x.version === version);
  return {
    documentId: 'terms',
    title: 'Términos y condiciones del servicio',
    version,
    effectiveFrom: v?.effectiveFrom ?? '2026-11-22',
    required: true,
    changes: v?.changes ?? ['Primera versión.'],
    content: `# Términos y condiciones del servicio\n\n## 1. Objeto\n\nTexto ${version} <script>x</script>.`,
    contentHash: 'a'.repeat(64),
    accepted: false,
    lastAcceptedVersion: null,
    ...over,
  };
}

function api(call: ApiCall): Response {
  if (call.path === '/legal/terms/versions') return json(VERSIONS);
  if (call.path === '/legal/terms') return json(legalDoc('1.1'));
  const m = /^\/legal\/terms\/versions\/(.+)$/.exec(call.path);
  if (m?.[1] && VERSIONS.some((v) => v.version === m[1])) return json(legalDoc(m[1]));
  return problem(404, 'NOT_FOUND');
}

function renderScreen(
  url: string,
  handler: (call: ApiCall) => Response = api,
  doc: 'terms' | 'privacy' = 'terms',
) {
  window.history.replaceState(null, '', url);
  const calls = fakeApi(handler);
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <PublicLegalScreen documentId={doc} />
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('PublicLegalScreen (F23)', () => {
  it('shows the version in force, what changed, the versions and the upcoming one', async () => {
    const calls = renderScreen('/legal/terminos');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Términos y condiciones del servicio' }),
    ).toBeTruthy();
    expect(screen.getByText('Versión 1.1 · vigente desde el 15/01/2027')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Qué cambió en esta versión' })).toBeTruthy();
    expect(screen.getByText('Nuevo soporte.')).toBeTruthy();
    // The text is escaped by legalMarkdownToHtml: no markup from the content.
    expect(screen.getByRole('heading', { level: 2, name: '1. Objeto' })).toBeTruthy();
    expect(document.querySelector('article script')).toBeNull();
    expect(screen.getByText(/Texto 1\.1 <script>x<\/script>\./)).toBeTruthy();
    expect(screen.getByText(/Ya se publicó la versión 1\.2, que regirá desde el 01\/03\/2027/));
    expect(screen.getByRole('link', { name: 'Ver la versión 1.2' }).getAttribute('href')).toBe(
      '/legal/terminos?version=1.2',
    );
    const list = within(await screen.findByRole('region', { name: 'Versiones' }));
    const links = list.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/legal/terminos?version=1.2',
      '/legal/terminos',
      '/legal/terminos?version=1.0',
    ]);
    expect(links[1]?.getAttribute('aria-current')).toBe('page');
    expect(list.getByText('Vigente')).toBeTruthy();
    expect(list.getByText('Anterior')).toBeTruthy();
    expect(list.getByText('Próxima')).toBeTruthy();
    expect(calls.map((c) => c.path).sort()).toEqual(['/legal/terms', '/legal/terms/versions']);
  });

  it('opens a previous version from the address bar and goes back to the one in force', async () => {
    const calls = renderScreen('/legal/terminos?version=1.0');
    expect(
      await screen.findByText('Versión 1.0 · rigió desde el 22/11/2026 (ya no está vigente)'),
    ).toBeTruthy();
    expect(screen.getByText(/se guarda como historial/)).toBeTruthy();
    expect(calls.some((c) => c.path === '/legal/terms/versions/1.0')).toBe(true);
    expect(calls.some((c) => c.path === '/legal/terms')).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'Ver la versión vigente (1.1)' }));
    expect(await screen.findByText('Versión 1.1 · vigente desde el 15/01/2027')).toBeTruthy();
  });

  it('ignores a malformed version and says when a version does not exist', async () => {
    const calls = renderScreen('/legal/terminos?version=../1.0');
    expect(await screen.findByText('Versión 1.1 · vigente desde el 15/01/2027')).toBeTruthy();
    expect(calls.some((c) => c.path.includes('..'))).toBe(false);
    cleanup();

    renderScreen('/legal/terminos?version=9.9');
    expect(
      await screen.findByText('No encontramos la versión 9.9 de este documento.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver la versión vigente' })).toBeTruthy();
  });

  it('explains that the privacy policy is not published before the academy data', async () => {
    renderScreen('/legal/privacidad', () => problem(404, 'NOT_FOUND'), 'privacy');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Política de privacidad' }),
    ).toBeTruthy();
    expect(screen.getByText(/todavía no publicó su política de privacidad/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Versiones' })).toBeNull();
  });

  it('offers a retry when the server fails', async () => {
    let fail = true;
    renderScreen('/legal/terminos', (call) =>
      fail && call.path === '/legal/terms' ? problem(400, 'VALIDATION_FAILED') : api(call),
    );
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    fail = false;
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByText('Versión 1.1 · vigente desde el 15/01/2027')).toBeTruthy(),
    );
  });
});
