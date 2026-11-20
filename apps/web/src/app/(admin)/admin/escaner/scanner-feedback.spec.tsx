// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEd25519Support } from '@/lib/attendance/local-check';
import { qrKit, scanResult } from '@/test/attendance-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { ScannerScreen } from './scanner-screen';

/** The camera is replaced by a hook that hands every "read" code to the test. */
const camera = vi.hoisted(() => ({
  onCode: null as null | ((text: string) => void),
  paused: false,
  active: false,
}));
vi.mock('@/lib/attendance/use-qr-camera', () => ({
  useQrCamera: (options: { onCode: (text: string) => void; paused: boolean; active: boolean }) => {
    camera.onCode = options.onCode;
    camera.paused = options.paused;
    camera.active = options.active;
    return 'scanning';
  },
}));
const sound = vi.hoisted(() => ({ cues: [] as string[], primed: 0 }));
vi.mock('@/lib/attendance/scanner-sound', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/attendance/scanner-sound')>();
  return {
    ...actual,
    playCue: (cue: string) => sound.cues.push(cue),
    primeScannerAudio: () => {
      sound.primed += 1;
    },
  };
});

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const DEBT = { hasOverdue: true, overdueCharges: 1, overdueAmount: '120.00' };
let kit: Awaited<ReturnType<typeof qrKit>>;

function api(scan: (call: ApiCall) => Response) {
  return (call: ApiCall): Response => {
    if (call.path === '/qr/public-key') return json(kit.publicKey);
    if (call.path === '/attendance/scan') return scan(call);
    return problem(404, 'NOT_FOUND');
  };
}

const ready = async (calls: ApiCall[]) => {
  await waitFor(() => expect(camera.onCode).not.toBeNull());
  await waitFor(() => expect(calls.some((c) => c.path === '/qr/public-key')).toBe(true));
};
const read = async (text: string) => {
  await camera.onCode?.(text);
};
/** A USB / Bluetooth reader: the whole code in one fast burst, then Enter. */
const typeWithReader = (text: string) => {
  for (const key of text) fireEvent.keyDown(window, { key });
  return fireEvent.keyDown(window, { key: 'Enter' });
};
const scans = (calls: ApiCall[]) => calls.filter((c) => c.path === '/attendance/scan');
const flash = () => screen.getByTestId('scan-flash');

let vibrate: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  kit = await qrKit();
  camera.onCode = null;
  sound.cues = [];
  sound.primed = 0;
  resetEd25519Support();
  sessionStorage.clear();
  localStorage.clear();
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('F21 · scanner answers in sight', () => {
  it('the camera opens only with "Empezar a escanear", and that touch wakes the sound', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    const start = await screen.findByRole('button', { name: /Empezar a escanear/ });
    expect(camera.active).toBe(false);
    fireEvent.pointerDown(start);
    fireEvent.click(start);
    await waitFor(() => expect(camera.active).toBe(true));
    expect(sound.primed).toBeGreaterThan(0);
    expect(screen.getByText('0 registrados')).toBeTruthy();
  });

  it('a good reading: green flash over the camera, beep + buzz, counter, closes by itself', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await ready(calls);
    await read(await kit.sign());
    await waitFor(() => expect(flash().getAttribute('data-tone')).toBe('success'));
    expect(within(flash()).getByRole('status').textContent).toContain('Asistencia registrada');
    expect(within(flash()).getByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.getByText('1 registrado')).toBeTruthy();
    expect(sound.cues).toEqual(['success']);
    expect(vibrate).toHaveBeenLastCalledWith(120);
    // The camera waits while the answer is on screen (no repeated readings behind it).
    expect(camera.paused).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('scan-flash')).toBeNull(), { timeout: 3000 });
    expect(camera.paused).toBe(false);
    // The detailed card stays below.
    expect(screen.getByText('Presente · 16:05')).toBeTruthy();
  });

  it('an overdue fee waits for "Entendido" (requirement 4: the alert must be seen)', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult({ debt: DEBT }))),
    );
    await ready(calls);
    await read(await kit.sign());
    const alert = await within(await screen.findByTestId('scan-flash')).findByRole('alert');
    expect(alert.textContent).toMatch(/Cuota vencida · S\/\s?120\.00/);
    expect(sound.cues).toEqual(['debt']);
    expect(vibrate).toHaveBeenLastCalledWith([120, 80, 120]);
    expect(camera.paused).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    await waitFor(() => expect(screen.queryByTestId('scan-flash')).toBeNull());
    expect(camera.paused).toBe(false);
    expect(screen.getByText('1 registrado')).toBeTruthy();
  });

  it('the same code 12 s later: "Ya leído hace 12 s" on the phone, no second request', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-09T21:05:00.000Z'));
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await ready(calls);
    const code = await kit.sign();
    await read(code);
    await waitFor(() => expect(scans(calls)).toHaveLength(1));
    vi.setSystemTime(new Date('2026-11-09T21:05:12.000Z'));
    await read(code);
    await waitFor(() => expect(flash().textContent).toContain('Ya leído hace 12 s'));
    expect(flash().textContent).toContain('Mateo Quispe Huamán · no se registra dos veces');
    expect(sound.cues).toEqual(['success', 'again']);
    // Still holding it up: no more notices, no requests.
    vi.setSystemTime(new Date('2026-11-09T21:05:20.000Z'));
    await read(code);
    expect(scans(calls)).toHaveLength(1);
    expect(sound.cues).toHaveLength(2);
    expect(screen.getByText('1 registrado')).toBeTruthy();
  });

  it('a USB / Bluetooth reader goes through the same checks as the camera', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await ready(calls);
    const code = await kit.sign();
    const enter = typeWithReader(code);
    expect(enter).toBe(false); // its Enter never reaches the page
    await waitFor(() => expect(scans(calls)).toHaveLength(1));
    expect(scans(calls)[0]?.body).toMatchObject({ qr: code });
    expect(await screen.findByText('Presente · 16:05')).toBeTruthy();
    // A forged code typed by a reader is refused locally, like a camera reading.
    typeWithReader(await (await qrKit()).sign());
    expect(await screen.findByText('QR no válido')).toBeTruthy();
    expect(scans(calls)).toHaveLength(1);
  });

  it('a reader with another keyboard language or Caps Lock gets a specific message', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await ready(calls);
    const code = await kit.sign();
    typeWithReader(code.replaceAll('-', "'").replaceAll('_', '?').replace('.', "'"));
    expect(await screen.findByText('El lector usa otro idioma de teclado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    await waitFor(() => expect(screen.queryByTestId('scan-flash')).toBeNull());
    const swapped = [...code].map((c) =>
      c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(),
    );
    typeWithReader(swapped.join(''));
    expect(await screen.findByText('Bloq Mayús está activado')).toBeTruthy();
    expect(scans(calls)).toHaveLength(0);
  });

  it('while "Entendido" waits, a reader read is not sent: error tone + hint', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult({ debt: DEBT }))),
    );
    await ready(calls);
    await read(await kit.sign());
    const ok = await screen.findByRole('button', { name: 'Entendido' });
    const other = await (await qrKit()).sign();
    typeWithReader(other);
    expect(await screen.findByText('Toca «Entendido» para seguir leyendo QR.')).toBeTruthy();
    expect(sound.cues).toEqual(['debt', 'error']);
    expect(scans(calls)).toHaveLength(1);
    expect(ok.isConnected).toBe(true);
  });

  it('typing in a field is never a reading', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await ready(calls);
    const code = await kit.sign();
    const input = document.createElement('input');
    document.body.append(input);
    for (const key of code) fireEvent.keyDown(input, { key });
    fireEvent.keyDown(input, { key: 'Enter' });
    input.remove();
    expect(scans(calls)).toHaveLength(0);
  });
});
