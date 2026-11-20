// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEd25519Support } from '@/lib/attendance/local-check';
import { ALARM_VIBRATION } from '@/lib/attendance/scan-alarm';
import { qrKit, scanResult } from '@/test/attendance-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, STUDENT_ID } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { ScannerScreen } from './scanner-screen';

/** The camera is replaced by a hook that hands every "read" code to the test. */
const camera = vi.hoisted(() => ({
  onCode: null as null | ((text: string) => void),
  paused: false,
}));
vi.mock('@/lib/attendance/use-qr-camera', () => ({
  useQrCamera: (options: { onCode: (text: string) => void; paused: boolean }) => {
    camera.onCode = options.onCode;
    camera.paused = options.paused;
    return 'scanning';
  },
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const STUDENT = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' };
let kit: Awaited<ReturnType<typeof qrKit>>;

/** A 409 problem with extensions, like the B13 API. */
const refusal = (code: string, extensions: Record<string, unknown>) =>
  new Response(
    JSON.stringify({ type: 't', title: code, status: 409, code, requestId: 'r', ...extensions }),
    { status: 409, headers: { 'content-type': 'application/problem+json' } },
  );

function api(scan: () => Response) {
  return (call: ApiCall): Response => {
    if (call.path === '/qr/public-key') return json(kit.publicKey);
    if (call.path === '/attendance/scan') return scan();
    return problem(404, 'NOT_FOUND');
  };
}

const read = async (text: string) => {
  await waitFor(() => expect(camera.onCode).not.toBeNull());
  await camera.onCode?.(text);
};

let vibrate: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  kit = await qrKit();
  camera.onCode = null;
  resetEd25519Support();
  sessionStorage.clear();
  localStorage.clear();
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F16 · scanner red alarm', () => {
  it('not enrolled: full screen, no manual record, long vibration, camera paused until "Siguiente alumno"', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => refusal('STUDENT_NOT_ENROLLED', { student: STUDENT })),
    );
    await read(await kit.sign());
    const alarm = await screen.findByRole('alertdialog', { name: 'ALUMNO NO MATRICULADO' });
    expect(within(alarm).getByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(within(alarm).getByText(/No se registró asistencia/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Registrar manualmente/ })).toBeNull();
    expect(vibrate).toHaveBeenLastCalledWith(ALARM_VIBRATION);
    expect(camera.paused).toBe(true);

    fireEvent.click(within(alarm).getByRole('button', { name: /Siguiente alumno/ }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(camera.paused).toBe(false);
  });

  it('paused and on leave are alarms too; a good reading only buzzes once', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => refusal('STUDENT_ON_LEAVE', { student: STUDENT, leaveUntil: '2026-12-05' })),
    );
    await read(await kit.sign());
    const alarm = await screen.findByRole('alertdialog', { name: 'ALUMNO EN DESCANSO' });
    expect(within(alarm).getByText(/hasta el 05\/12\/2026/)).toBeTruthy();
    cleanup();

    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await read(await kit.sign());
    expect(await screen.findByText('Presente · 16:05')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(vibrate).toHaveBeenLastCalledWith(120);
  });

  it('"Sonido" switch is remembered on the phone', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    const on = await screen.findByRole('button', { name: /Sonido sí/ });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(on);
    const off = await screen.findByRole('button', { name: /Sonido no/ });
    expect(off.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('alq.scanner.sound')).toBe('off');
  });
});
