// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import type { DebtReminderPreviewDto } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentBilling } from '@/app/(admin)/admin/alumnos/ficha/student-billing';
import { BillingScreen } from '@/app/(admin)/admin/pagos/billing-screen';
import { resetOfflineDb } from '@/lib/offline/db';
import { account, charge, payment } from '@/test/billing-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, SITE_B_ID, STUDENT_ID, student } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const GENERAL = me({ role: 'GENERAL_ADMIN' });

const preview: DebtReminderPreviewDto = {
  overdueStudents: 12,
  alreadySentToday: 3,
  withoutRecipient: 1,
  toSend: 8,
  emailEnabled: true,
  provider: 'log',
};

function api(over: { account?: ReturnType<typeof account>; one?: () => Response } = {}) {
  return (call: ApiCall): Response => {
    if (call.path === `/students/${STUDENT_ID}/billing`) return json(over.account ?? account());
    if (call.path === `/students/${STUDENT_ID}/debt-reminder` && call.method === 'POST') {
      return (
        over.one?.() ?? json({ studentId: STUDENT_ID, outcome: 'QUEUED', overdueAmount: '150.00' })
      );
    }
    if (call.path === '/debt-reminders/preview') return json(preview);
    if (call.path === '/debt-reminders' && call.method === 'POST') {
      return json({ queued: 8, alreadySent: 3, withoutRecipient: 1 });
    }
    if (call.path.startsWith('/charges?')) return json(page([charge()]));
    if (call.path.startsWith('/payments?')) return json(page([payment()]));
    return problem(404, 'NOT_FOUND');
  };
}

const posts = (calls: ApiCall[], path: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === path);

beforeEach(resetOfflineDb);
afterEach(async () => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  await resetOfflineDb();
});

describe('F16 · debt reminders by email', () => {
  it('GENERAL_ADMIN can send the reminder of one student (and nothing else of billing)', async () => {
    const calls = renderAdmin(GENERAL, <StudentBilling student={student()} />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Enviar aviso de deuda/ }));
    expect(screen.queryByRole('button', { name: /Registrar pago/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Nuevo cargo/ })).toBeNull();
    const dialog = await screen.findByRole('dialog', { name: 'Enviar aviso de deuda' });
    expect(within(dialog).getByText(/S\/\s?150\.00/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar correo' }));
    expect(await screen.findByText(/Se envió el aviso de deuda de Mateo/)).toBeTruthy();
    const [sent] = posts(calls, `/students/${STUDENT_ID}/debt-reminder`);
    expect(sent?.body).toBeUndefined();
    expect(sent?.headers['x-site-id']).toBeUndefined();
  });

  it('no overdue money → no button; an API refusal stays inside the dialog', async () => {
    renderAdmin(
      SITE_ADMIN,
      <StudentBilling student={student()} />,
      api({ account: account({ overdueAmount: '0.00', overdueCharges: 0, status: 'UP_TO_DATE' }) }),
    );
    expect(await screen.findByText('Cuotas y cargos')).toBeTruthy();
    await screen.findByRole('button', { name: /Registrar pago/ });
    expect(screen.queryByRole('button', { name: /Enviar aviso de deuda/ })).toBeNull();
    cleanup();

    renderAdmin(
      SITE_ADMIN,
      <StudentBilling student={student()} />,
      api({ one: () => problem(409, 'GUARDIAN_WITHOUT_EMAIL') }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Enviar aviso de deuda/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Enviar aviso de deuda' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar correo' }));
    expect(await within(dialog).findByText(/no tiene un apoderado que reciba avisos/)).toBeTruthy();
  });

  it('"Enviar avisos a todos los morosos": preview, test-mode notice, send with x-site-id', async () => {
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, api());
    fireEvent.click(
      await screen.findByRole('button', { name: /Enviar avisos a todos los morosos/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Avisos de deuda por correo' });
    expect(await within(dialog).findByText('12 alumnos tienen pagos vencidos.')).toBeTruthy();
    expect(within(dialog).getByText(/no salen del servidor/)).toBeTruthy();
    const previewCall = calls.find((c) => c.path === '/debt-reminders/preview');
    expect(previewCall?.headers['x-site-id']).toBe(SITE_A_ID);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar 8 correos' }));
    expect(await screen.findByText(/Se enviaron 8 avisos de deuda/)).toBeTruthy();
    const [bulk] = posts(calls, '/debt-reminders');
    expect(bulk?.headers['x-site-id']).toBe(SITE_A_ID);
  });

  it('only on "Vencidas"; with every site selected it asks for one site first', async () => {
    renderAdmin(SITE_ADMIN, <BillingScreen />, api());
    await screen.findByRole('button', { name: /Enviar avisos a todos los morosos/ });
    fireEvent.click(screen.getByRole('button', { name: 'Pagadas' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Enviar avisos a todos los morosos/ }),
      ).toBeNull(),
    );
    cleanup();
    resetListState(); // F19: "Pagadas" stays in the URL; start the second screen from the default

    const twoSites = me({
      role: 'GENERAL_ADMIN',
      sites: [
        { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' },
        { id: SITE_B_ID, code: 'LIM-02', name: 'San Borja' },
      ],
    });
    const calls = renderAdmin(twoSites, <BillingScreen />, api());
    expect(await screen.findByText(/elige un local en el selector de arriba/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Enviar avisos a todos los morosos/ })).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/debt-reminders'))).toBe(false);
  });
});
