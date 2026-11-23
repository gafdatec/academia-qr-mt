// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOfflineDb } from '@/lib/offline/db';
import { setSessionSource } from '@/lib/offline/session-cache';
import { loadFamilyQr } from '@/lib/portal/family-qr-store';
import { STUDENT_ID, studentSummary } from '@/test/fixtures';
import { familyApi, KID, PARENT, renderPortal, SISTER_ID } from '@/test/portal-fixtures';

const nav = vi.hoisted(() => ({ pathname: '/portal', search: '' }));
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
  nav.pathname = '/portal';
  nav.search = '';
  window.location.hash = '';
  setSessionSource('server');
  await resetOfflineDb();
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setSessionSource('server');
  await resetOfflineDb();
});

describe('PortalShell', () => {
  it('gives guardians three sections and students two (no profile)', () => {
    renderPortal(PARENT, <PortalShell me={PARENT}>contenido</PortalShell>, familyApi('GUARDIAN'));
    const links = within(screen.getByRole('navigation', { name: 'Secciones del portal' }));
    expect(links.getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Inicio',
      'Código QR',
      'Mi perfil',
    ]);
    expect(links.getByRole('link', { name: 'Inicio' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    renderPortal(KID, <PortalShell me={KID}>contenido</PortalShell>, familyApi('STUDENT'));
    expect(
      within(screen.getByRole('navigation', { name: 'Secciones del portal' }))
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Inicio', 'Mi QR']);
  });

  it('links the privacy policy and the terms in the footer (F23)', () => {
    renderPortal(PARENT, <PortalShell me={PARENT}>contenido</PortalShell>, familyApi('GUARDIAN'));
    const legal = within(screen.getByRole('navigation', { name: 'Documentos legales' }));
    expect(legal.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Términos y condiciones', '/legal/terminos'],
      ['Política de privacidad', '/legal/privacidad'],
    ]);
  });

  it('shows the notifications bell online without x-site-id (F10)', async () => {
    const calls = renderPortal(
      PARENT,
      <PortalShell me={PARENT}>contenido</PortalShell>,
      familyApi('GUARDIAN'),
    );
    expect(await screen.findByRole('button', { name: 'Notificaciones' })).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/notifications/unread-count')).toBe(true),
    );
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });

  it('with the offline session opens only the QR page', () => {
    setSessionSource('device');
    const calls = renderPortal(
      PARENT,
      <PortalShell me={PARENT}>datos privados</PortalShell>,
      familyApi('GUARDIAN'),
    );
    // No bell (and no request) with the phone's offline session.
    expect(screen.queryByRole('button', { name: /^Notificaciones/ })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/notifications'))).toBe(false);
    expect(screen.queryByText('datos privados')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Esta pantalla necesita Internet' })).toBeTruthy();
    cleanup();
    nav.pathname = '/portal/qr';
    renderPortal(PARENT, <PortalShell me={PARENT}>el qr</PortalShell>, familyApi('GUARDIAN'));
    expect(screen.getByText('el qr')).toBeTruthy();
  });
});

describe('PortalHome', () => {
  it('lists the children of a guardian, never sends x-site-id and leaves their QR on the phone', async () => {
    const kids = [
      studentSummary(),
      studentSummary({ id: SISTER_ID, firstName: 'Ana', lastName: 'Quispe Huamán' }),
    ];
    const calls = renderPortal(PARENT, <PortalHome />, familyApi('GUARDIAN', kids));
    expect(await screen.findByRole('heading', { name: 'Ana Quispe Huamán' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mateo Quispe Huamán' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Pagos: con deuda vencida')).toHaveLength(2));
    expect(
      screen
        .getAllByRole('link', { name: 'Ver QR' })
        .map((a) => a.getAttribute('href'))
        .sort(),
    ).toEqual([`/portal/qr#${STUDENT_ID}`, `/portal/qr#${SISTER_ID}`].sort());
    await waitFor(async () => {
      expect(await loadFamilyQr(PARENT.id, SISTER_ID)).toMatchObject({ qrVersion: 4 });
      expect(await loadFamilyQr(PARENT.id, STUDENT_ID)).toMatchObject({ firstName: 'Mateo' });
    });
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('opens the record of a student account right away and never asks for money', async () => {
    const calls = renderPortal(KID, <PortalHome />, familyApi('STUDENT'));
    expect(await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Horario' })).toBeTruthy();
    expect(await screen.findByText('Lunes')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Asistencias' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Pagos' })).toBeNull();
    expect(screen.queryByText(/Cuota:/)).toBeNull();
    await screen.findByText(
      '1 disponible. Para usarla, avisa en el local el día que asista a otra clase.',
    );
    expect(calls.some((c) => c.path.endsWith('/billing'))).toBe(false);
  });

  it('explains an account without students', async () => {
    renderPortal(PARENT, <PortalHome />, familyApi('GUARDIAN', []));
    expect(await screen.findByText(/todavía no tiene alumnos vinculados/)).toBeTruthy();
  });
});

describe('child record', () => {
  it('shows schedule, the month calendar, payments and credits read-only', async () => {
    nav.pathname = '/portal/alumno';
    nav.search = `id=${STUDENT_ID}`;
    const calls = renderPortal(PARENT, <ChildRecordPage />, familyApi('GUARDIAN'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mateo Quispe Huamán' }),
    ).toBeTruthy();
    expect(await screen.findByText(/Cuota: Mensualidad/)).toBeTruthy();
    // calendar of November 2026 with the record of the 9th
    expect(await screen.findByText('lunes, 9 de noviembre: Presente')).toBeTruthy();
    expect(screen.getByText('miércoles, 11 de noviembre (hoy)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mes siguiente' }).hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path.includes('/attendance?from=2026-10-01&to=2026-10-31&'))).toBe(
        true,
      ),
    );
    // payments: a notice, never an action
    expect(await screen.findByText(/vencido\. Puedes pagar en el local/)).toBeTruthy();
    expect(screen.getByText(/Recibo /)).toBeTruthy();
    for (const name of [/Cobrar/, /Registrar pago/, /Exonerar/, /Anular/, /Generar QR/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(calls.every((c) => c.method === 'GET' && c.headers['x-site-id'] === undefined)).toBe(
      true,
    );
  });

  it('never calls the API with an id that is not a UUID, and hides a child of another family', async () => {
    nav.search = 'id=../users';
    const calls = renderPortal(PARENT, <ChildRecordPage />, familyApi('GUARDIAN'));
    expect(screen.getByText(/No encontramos a este alumno en tu cuenta/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    cleanup();
    nav.search = `id=${SISTER_ID}`;
    renderPortal(PARENT, <ChildRecordPage />, familyApi('GUARDIAN'));
    expect(await screen.findByText(/No encontramos a este alumno en tu cuenta/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Pagos' })).toBeNull();
  });
});
