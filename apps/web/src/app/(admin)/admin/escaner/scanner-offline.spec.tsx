// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEd25519Support } from '@/lib/attendance/local-check';
import { resetOfflineDb } from '@/lib/offline/db';
import { listCommands } from '@/lib/offline/queue';
import { qrKit } from '@/test/attendance-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { MONDAY_1605, rosterDto } from '@/test/offline-fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';
import { ScannerScreen } from './scanner-screen';

const camera = vi.hoisted(() => ({ onCode: null as null | ((text: string) => void) }));
vi.mock('@/lib/attendance/use-qr-camera', () => ({
  useQrCamera: (options: { onCode: (text: string) => void }) => {
    camera.onCode = options.onCode;
    return 'scanning';
  },
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
let kit: Awaited<ReturnType<typeof qrKit>>;

function api(scan: (call: ApiCall) => Response) {
  return (call: ApiCall): Response => {
    if (call.path === '/qr/public-key') return json(kit.publicKey);
    if (call.path === '/devices' && call.method === 'POST') return json({ id: 'device' });
    if (call.path.startsWith('/offline/roster?')) return json(rosterDto({}, kit.publicKey));
    if (call.path === '/attendance/scan') return scan(call);
    return problem(404, 'NOT_FOUND');
  };
}

const read = async (text: string) => {
  await waitFor(() => expect(camera.onCode).not.toBeNull());
  await camera.onCode?.(text);
};
const setOnline = (value: boolean) =>
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MONDAY_1605);
  await resetOfflineDb();
  kit = await qrKit();
  camera.onCode = null;
  resetEd25519Support();
  sessionStorage.clear();
  setOnline(true);
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setOnline(true);
  await resetOfflineDb();
});

describe('hybrid scanner (F7)', () => {
  it('queues the SAME reading when the request fails on the way', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => {
        throw new TypeError('Failed to fetch');
      }),
    );
    // The site copy is downloaded first (device registered, roster with the QR key).
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith('/offline/roster?'))).toBe(true),
    );
    await screen.findByText(/Copia para usar sin conexión: 2 alumnos/);
    await read(await kit.sign());
    expect(await screen.findByText('Presente · guardado sin conexión')).toBeTruthy();
    // card + recent list + F21 flash over the camera
    expect(screen.getAllByText('Mateo Quispe Huamán')).toHaveLength(3);
    expect(screen.getByTestId('scan-flash').textContent).toContain('Guardado en el celular');
    const scan = calls.find((c) => c.path === '/attendance/scan');
    const [queued] = await listCommands(SITE_ADMIN.id);
    expect(queued?.clientRef).toBe((scan?.body as { clientRef?: string } | undefined)?.clientRef);
    expect(queued).toMatchObject({ type: 'ATTENDANCE_SCAN', state: 'pending' });
    expect(screen.getByText('Presente · por enviar')).toBeTruthy();
  });

  it('works from the copy without a connection and never calls the scan endpoint', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json({})),
    );
    await screen.findByText(/Copia para usar sin conexión/);
    setOnline(false);
    fireEvent(window, new Event('offline'));
    await screen.findByText('Sin conexión: las lecturas se guardan en este celular.');
    const qr = await kit.sign();
    await read(qr);
    expect(await screen.findByText('Presente · guardado sin conexión')).toBeTruthy();
    // A second reading of the same student (after the repeat window) is not queued twice.
    vi.setSystemTime(new Date(MONDAY_1605.getTime() + 60_000));
    await read(qr);
    expect(await screen.findByText('Ya se registró en este celular')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/attendance/scan')).toHaveLength(0);
    expect(await listCommands(SITE_ADMIN.id)).toHaveLength(1);
  });

  it('records a manual attendance offline from the copy (search by DNI)', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json({})),
    );
    await screen.findByText(/Copia para usar sin conexión/);
    setOnline(false);
    fireEvent(window, new Event('offline'));
    fireEvent.click(await screen.findByRole('button', { name: /Registro manual/ }));
    typeInto('Alumno', '72345');
    fireEvent.click(await screen.findByRole('button', { name: 'Lucía Rojas' }));
    typeInto('Motivo', 'Olvidó su celular');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(
      await screen.findByText(/Se guardó presente de Lucía Rojas en Sub-12 tarde/),
    ).toBeTruthy();
    const [queued] = await listCommands(SITE_ADMIN.id);
    expect(queued).toMatchObject({
      type: 'ATTENDANCE_MANUAL',
      payload: { status: 'PRESENT', notes: 'Olvidó su celular' },
    });
  });
});
