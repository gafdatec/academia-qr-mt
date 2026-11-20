// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEd25519Support } from '@/lib/attendance/local-check';
import { attendance, CREDIT_ID, qrKit, scanResult } from '@/test/attendance-fixtures';
import { GROUP_ID, group } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, SITE_B_ID, STUDENT_ID } from '@/test/fixtures';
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
let kit: Awaited<ReturnType<typeof qrKit>>;

function api(scan: (call: ApiCall) => Response) {
  return (call: ApiCall): Response => {
    if (call.path === '/qr/public-key') return json(kit.publicKey);
    if (call.path === '/attendance/scan') return scan(call);
    if (call.path.startsWith('/groups?')) return json(page([group()]));
    if (call.path === `/students/${STUDENT_ID}/makeup-credits`) {
      return json([
        {
          id: CREDIT_ID,
          studentId: STUDENT_ID,
          siteId: SITE_A_ID,
          state: 'AVAILABLE',
          expiresOn: '2099-12-31',
          cancellation: {
            id: CREDIT_ID,
            groupName: 'Sub-12 tarde',
            sessionDate: '2026-11-02',
            reason: 'Lluvia',
          },
          usedAttendanceId: null,
          usedAt: null,
          createdAt: '2026-11-02T15:00:00.000Z',
        },
      ]);
    }
    if (call.path === '/attendance' && call.method === 'POST') {
      return json(attendance({ method: 'MANUAL', status: 'PRESENT' }), 201);
    }
    return problem(404, 'NOT_FOUND');
  };
}

const read = async (text: string) => {
  await waitFor(() => expect(camera.onCode).not.toBeNull());
  await camera.onCode?.(text);
};
const scans = (calls: ApiCall[]) => calls.filter((c) => c.path === '/attendance/scan');
const bodyOf = (call: ApiCall | undefined) => {
  if (!call) throw new Error('no call');
  return call.body as { qr: string; clientRef: string };
};

beforeEach(async () => {
  kit = await qrKit();
  camera.onCode = null;
  resetEd25519Support();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ScannerScreen', () => {
  it('GENERAL_ADMIN has no scanner (read-only) and calls nothing', () => {
    const calls = renderAdmin(
      me({ role: 'GENERAL_ADMIN' }),
      <ScannerScreen />,
      api(() => json({})),
    );
    expect(screen.getByText('Sin acceso')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('with several sites and "all" selected, asks for the site first', async () => {
    const two = me({
      role: 'SITE_ADMIN',
      sites: [
        { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' },
        { id: SITE_B_ID, code: 'LIM-02', name: 'San Borja' },
      ],
    });
    const calls = renderAdmin(
      two,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    fireEvent.click(screen.getByRole('button', { name: /LIM-02 · San Borja/ }));
    expect(await screen.findByText('Local LIM-02 · San Borja')).toBeTruthy();
    await read(await kit.sign());
    await waitFor(() => expect(scans(calls)).toHaveLength(1));
    expect(scans(calls)[0]?.headers['x-site-id']).toBe(SITE_B_ID);
  });

  it('a valid code is sent once with the site header and a UUID v7; shows name, status and debt', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() =>
        json(
          scanResult({
            debt: { hasOverdue: true, overdueCharges: 2, overdueAmount: '240.00' },
          }),
        ),
      ),
    );
    const code = await kit.sign();
    await waitFor(() => expect(calls.some((c) => c.path === '/qr/public-key')).toBe(true));
    await read(code);
    expect(await screen.findByText('Presente · 16:05')).toBeTruthy();
    expect(screen.getAllByText('Mateo Quispe Huamán').length).toBeGreaterThan(0);
    expect(screen.getByText(/Cuota vencida: 2 cargos por S\/\s?240\.00/)).toBeTruthy();
    const [scan] = scans(calls);
    expect(scan?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(bodyOf(scan).qr).toBe(code);
    expect(bodyOf(scan).clientRef).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(Object.keys(scan?.body as object).sort()).toEqual(['clientRef', 'qr']);
    // The same code again right away is ignored (the student is still holding it up).
    await read(code);
    expect(scans(calls)).toHaveLength(1);
  });

  it('refuses foreign texts and forged codes without calling the API', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => json(scanResult())),
    );
    await waitFor(() => expect(calls.some((c) => c.path === '/qr/public-key')).toBe(true));
    await read('https://example.com/promo');
    expect(await screen.findByText('No es un QR de la academia')).toBeTruthy();
    const forged = await (await qrKit()).sign();
    await read(forged);
    expect(await screen.findByText('QR no válido')).toBeTruthy();
    expect(scans(calls)).toHaveLength(0);
  });

  it('NO_CLASS_NOW offers a manual record (makeup credit) without x-site-id', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(
        () =>
          new Response(
            JSON.stringify({
              type: 'urn:alq:problem:no-class-now',
              title: 'No class',
              status: 409,
              code: 'NO_CLASS_NOW',
              student: { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' },
              todaySlots: [
                {
                  groupId: GROUP_ID,
                  groupName: 'Sub-12 tarde',
                  startTime: '18:00',
                  endTime: '19:30',
                },
              ],
              makeupCredits: 1,
            }),
            { status: 409, headers: { 'content-type': 'application/problem+json' } },
          ),
      ),
    );
    await read(await kit.sign());
    expect(await screen.findByText('Sin clase en este horario')).toBeTruthy();
    expect(screen.getByText('Hoy: Sub-12 tarde · 18:00–19:30')).toBeTruthy();
    expect(screen.getByText(/Tiene 1 crédito de recuperación/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar manualmente' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect((within(dialog).getByLabelText('Grupo') as HTMLSelectElement).value).toBe(GROUP_ID),
    );
    fireEvent.click(within(dialog).getByLabelText(/Clase de recuperación/));
    await within(dialog).findByLabelText('Crédito de recuperación');
    fireEvent.input(within(dialog).getByLabelText('Motivo'), {
      target: { value: 'Recupera la clase del lunes' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText(/Se registró presente de Mateo Quispe Huamán/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/attendance');
    expect(post?.headers['x-site-id']).toBeUndefined();
    expect(post?.body).toMatchObject({
      studentId: STUDENT_ID,
      groupId: GROUP_ID,
      status: 'PRESENT',
      notes: 'Recupera la clase del lunes',
      makeupCreditId: CREDIT_ID,
    });
    // Group options come from the scanner's site.
    expect(calls.find((c) => c.path.startsWith('/groups?'))?.headers['x-site-id']).toBe(SITE_A_ID);
  });

  it('a rate limit keeps the clientRef for "Reintentar" (F7: network errors go to the queue)', async () => {
    let fail = true;
    const calls = renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => {
        if (fail) {
          fail = false;
          return problem(429, 'RATE_LIMITED');
        }
        return json(scanResult({ result: 'ALREADY_RECORDED' }));
      }),
    );
    await read(await kit.sign());
    expect(await screen.findByText('No se pudo registrar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByText('Ya estaba registrado')).toBeTruthy();
    const [first, second] = scans(calls);
    expect(bodyOf(second).clientRef).toBe(bodyOf(first).clientRef);
  });

  it('shows the API refusals in Spanish', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ScannerScreen />,
      api(() => problem(409, 'QR_REVOKED')),
    );
    await read(await kit.sign());
    expect(await screen.findByText('QR reemplazado')).toBeTruthy();
    expect(screen.getByText(/fue reemplazado por uno nuevo/)).toBeTruthy();
  });
});
