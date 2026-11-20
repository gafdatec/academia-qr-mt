// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { act, cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOfflineDb } from '@/lib/offline/db';
import { setSessionSource } from '@/lib/offline/session-cache';
import { STUDENT_ID, studentSummary } from '@/test/fixtures';
import { familyApi, KID, PARENT, renderPortal, SISTER_ID } from '@/test/portal-fixtures';
import { mockViewport } from '@/test/viewport';

const nav = vi.hoisted(() => ({ pathname: '/portal/alumno', search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
const { PortalShell } = await import('@/components/shell/portal-shell');
const { PortalHome } = await import('./portal-home');
const { ChildRecordPage } = await import('./alumno/child-record');

beforeEach(async () => {
  vi.setSystemTime(new Date('2026-11-11T15:00:00.000Z'));
  nav.search = `id=${STUDENT_ID}`;
  setSessionSource('server');
  await resetOfflineDb();
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await resetOfflineDb();
});

const columns = (layout: string) => {
  const grid = document.querySelector(`[data-layout="${layout}"]`);
  if (!grid) throw new Error(`no ${layout} layout`);
  return Array.from(grid.children) as HTMLElement[];
};
const heading = (name: string | RegExp) => screen.getByRole('heading', { name });

async function openRecord(user = PARENT, role: 'GUARDIAN' | 'STUDENT' = 'GUARDIAN') {
  renderPortal(user, <ChildRecordPage />, familyApi(role));
  await screen.findByRole('heading', { level: 1, name: 'Mateo Quispe Huamán' });
  await screen.findByRole('heading', { name: 'Horario' });
}

describe('family portal on PC (F19)', () => {
  it('phones and small windows keep the one-column record', async () => {
    mockViewport(1024);
    await openRecord();
    expect(document.querySelector('[data-layout="narrow"]')).toBeTruthy();
  });

  it('1366 px: QR and schedule on the left, attendance and payments on the right', async () => {
    mockViewport(1366);
    await openRecord();
    const [left, right] = columns('wide');
    expect(columns('wide')).toHaveLength(2);
    const l = within(left as HTMLElement);
    const r = within(right as HTMLElement);
    expect(l.getByRole('link', { name: /Mostrar código QR/ })).toBeTruthy();
    expect(l.getByRole('heading', { name: 'Horario' })).toBeTruthy();
    expect(r.getByRole('heading', { name: 'Asistencias' })).toBeTruthy();
    expect(r.getByRole('heading', { name: 'Pagos' })).toBeTruthy();
    // reading order = what is seen: attendance before payments, every section once
    const order = [heading('Asistencias'), heading('Pagos')];
    expect(
      (order[0] as HTMLElement).compareDocumentPosition(order[1] as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'Horario' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Mostrar código QR/ })).toHaveLength(1);
  });

  it('students see the two columns without payments; resizing keeps one copy of each section', async () => {
    const viewport = mockViewport(1920);
    await openRecord(KID, 'STUDENT');
    expect(columns('xwide')).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: 'Pagos' })).toBeNull();
    act(() => viewport.resize(390));
    expect(document.querySelector('[data-layout="narrow"]')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'Asistencias' })).toHaveLength(1);
  });

  it('home: the children cards share a grid (2 columns from 1280 px, 3 from 1536 px)', async () => {
    mockViewport(1920);
    const kids = [
      studentSummary(),
      studentSummary({ id: SISTER_ID, firstName: 'Ana', lastName: 'Quispe Huamán' }),
    ];
    renderPortal(PARENT, <PortalHome />, familyApi('GUARDIAN', kids));
    const ana = await screen.findByRole('heading', { name: 'Ana Quispe Huamán' });
    const list = ana.closest('ul');
    expect(list?.className).toContain('xl:grid-cols-2');
    expect(list?.className).toContain('2xl:grid-cols-3');
  });

  it('the portal is up to 1280 px wide on PC (768 px below)', () => {
    nav.pathname = '/portal';
    renderPortal(PARENT, <PortalShell me={PARENT}>contenido</PortalShell>, familyApi('GUARDIAN'));
    const main = screen.getByRole('main');
    expect(main.className).toContain('max-w-3xl');
    expect(main.className).toContain('xl:max-w-7xl');
  });
});
