// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { OfflinePaymentCommandSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEd25519Support } from '@/lib/attendance/local-check';
import { resetOfflineDb } from '@/lib/offline/db';
import { listCommands } from '@/lib/offline/queue';
import { toWire } from '@/lib/offline/sync';
import { qrKit } from '@/test/attendance-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, STUDENT_ID } from '@/test/fixtures';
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
    if (call.path.startsWith('/offline/roster?'))
      return json(
        rosterDto(
          {
            debts: [
              {
                studentId: STUDENT_ID,
                overdueCharges: 1,
                overdueAmount: '150.00',
                nextDueDate: null,
              },
            ],
          },
          kit.publicKey,
        ),
      );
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

const goOffline = async () => {
  await screen.findByText(/Copia para usar sin conexión/);
  setOnline(false);
  fireEvent(window, new Event('offline'));
};

describe('offline payments from the scanner (F8)', () => {
  it('"Cobro sin conexión": copy search, provisional receipt, queued PAYMENT', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json({})),
    );
    await goOffline();
    fireEvent.click(await screen.findByRole('button', { name: /Cobro sin conexión/ }));
    const dialog = await screen.findByRole('dialog');
    typeInto('Alumno', 'Lucía', dialog);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Lucía Rojas' }));
    typeInto('Monto recibido (S/)', '0', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cobro' }));
    expect(await within(dialog).findByText('El monto debe ser mayor que 0.')).toBeTruthy();
    typeInto('Monto recibido (S/)', '50', dialog);
    fireEvent.change(within(dialog).getByLabelText('Método'), { target: { value: 'PLIN' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cobro' }));
    const receipt = await screen.findByRole('article', { name: /Recibo P-[0-9A-F]{4}-0001/ });
    expect(receipt.textContent).toContain('Recibo provisional');
    expect(receipt.textContent).toContain('Lucía Rojas');
    expect(receipt.textContent).toContain('Plin');
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(await screen.findByText(/Cobro de Lucía Rojas por S\/\s50\.00 guardado/)).toBeTruthy();
    const [queued] = await listCommands(SITE_ADMIN.id);
    expect(queued).toMatchObject({
      type: 'PAYMENT',
      state: 'pending',
      payload: { amount: '50', method: 'PLIN' },
    });
    if (!queued) throw new Error('nothing queued');
    expect(OfflinePaymentCommandSchema.safeParse(toWire(queued)).success).toBe(true);
  });

  it('a reading with a debt alert offers to charge that student offline', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json({})),
    );
    await goOffline();
    await read(await kit.sign());
    expect(await screen.findByText(/Cuota vencida: 1 cargo/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cobrar sin conexión/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Cambiar' })).toBeNull();
    expect(within(dialog).getByText(/debe S\/\s150\.00 vencido/)).toBeTruthy();
  });

  it('online, the header has no offline payment button', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json({})),
    );
    await screen.findByText(/Copia para usar sin conexión/);
    expect(screen.queryByRole('button', { name: /Cobro sin conexión/ })).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Asistencias del día/ })).toBeTruthy(),
    );
  });
});
