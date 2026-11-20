// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { resetOfflineDb } from '@/lib/offline/db';
import { setSessionSource } from '@/lib/offline/session-cache';
import { saveFamilyQr } from '@/lib/portal/family-qr-store';
import { STUDENT_ID, studentSummary } from '@/test/fixtures';
import { familyApi, KID, PARENT, renderPortal, SISTER_ID, SVG } from '@/test/portal-fixtures';

const nav = vi.hoisted(() => ({ pathname: '/portal', search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
const { QrScreen } = await import('./qr/qr-screen');
const { ProfileScreen } = await import('./perfil/profile-screen');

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

describe('QrScreen', () => {
  it('shows the QR of the student in the hash and lets a guardian switch', async () => {
    const kids = [
      studentSummary(),
      studentSummary({ id: SISTER_ID, firstName: 'Ana', lastName: 'Quispe Huamán' }),
    ];
    window.location.hash = `#${SISTER_ID}`;
    renderPortal(PARENT, <QrScreen />, familyApi('GUARDIAN', kids));
    const img = await screen.findByRole('img', {
      name: 'Código QR de asistencia de Ana Quispe Huamán',
    });
    expect(img.getAttribute('src')?.startsWith('data:image/svg+xml')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mateo' }));
    expect(
      await screen.findByRole('img', { name: 'Código QR de asistencia de Mateo Quispe Huamán' }),
    ).toBeTruthy();
    expect(screen.getByText(/Quedó guardado en este celular/)).toBeTruthy();
  });

  it('without a connection shows the saved copy with its date and asks nothing else', async () => {
    await saveFamilyQr(
      PARENT.id,
      { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' },
      { qrVersion: 2, svg: SVG },
      Date.parse('2026-11-10T15:00:00.000Z'),
    );
    setSessionSource('device');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SessionProvider me={PARENT}>
          <QrScreen />
        </SessionProvider>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('img', { name: 'Código QR de asistencia de Mateo Quispe Huamán' }),
    ).toBeTruthy();
    expect(screen.getByText('Copia guardada en este celular')).toBeTruthy();
    expect(screen.getByText(/Guardada: 10\/11\/2026/)).toBeTruthy();
    // only the QR itself was tried; the student list is not asked with the offline session
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`/api/v1/students/${STUDENT_ID}/qr`]);
  });

  it('without a connection and without a copy says how to get one', async () => {
    setSessionSource('device');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SessionProvider me={PARENT}>
          <QrScreen />
        </SessionProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/No hay un código QR guardado en este celular/)).toBeTruthy();
  });
});

describe('ProfileScreen', () => {
  it('saves only the changed contact fields', async () => {
    const calls = renderPortal(PARENT, <ProfileScreen />, familyApi('GUARDIAN'));
    const phone = await screen.findByLabelText('Celular');
    expect(screen.getByText('DNI 40123456')).toBeTruthy();
    expect(screen.queryByLabelText(/^Correo/)).toBeNull(); // identity is not editable
    // F10 (decision 17): the checkbox is for general announcements only.
    expect(screen.getByLabelText(/^Recibir comunicados de la academia por correo/)).toBeTruthy();
    expect(
      screen.getByText(/aviso diario de asistencia llega al apoderado principal/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('No hay cambios por guardar.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    fireEvent.input(phone, { target: { value: '964 555 666' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Se guardaron tus datos de contacto.')).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe('/guardians/me');
    expect(patch?.body).toEqual({ phone: '964555666' });
  });

  it('withdraws the image consent only after the warning about the photos', async () => {
    const calls = renderPortal(PARENT, <ProfileScreen />, familyApi('GUARDIAN'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar autorización de foto' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/se borrarán de inmediato/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirar y borrar fotos' }));
    expect(await screen.findByText('Retiraste la autorización de foto.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ imageConsent: false });
    expect(await screen.findByRole('button', { name: 'Autorizar foto' })).toBeTruthy();
  });

  it('is not for student accounts (no request)', () => {
    const calls = renderPortal(KID, <ProfileScreen />, familyApi('STUDENT'));
    expect(screen.getByText(/Tus datos los administra la academia/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});
