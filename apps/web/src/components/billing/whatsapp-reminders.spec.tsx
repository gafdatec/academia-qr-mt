// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { DEFAULT_WHATSAPP_TEMPLATE, type WhatsappSettingsDto } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentBilling } from '@/app/(admin)/admin/alumnos/ficha/student-billing';
import { BillingScreen } from '@/app/(admin)/admin/pagos/billing-screen';
import { resetOfflineDb } from '@/lib/offline/db';
import { account, charge, debtor, payment, whatsappPreview } from '@/test/billing-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { GUARDIAN_ID, me, SITE_A_ID, STUDENT_ID, student } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const SYSTEM = me({ role: 'SYSTEM_ADMIN' });
const GENERAL = me({ role: 'GENERAL_ADMIN' });
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const SETTINGS: WhatsappSettingsDto = {
  template: DEFAULT_WHATSAPP_TEMPLATE,
  paymentMethods: '',
  isDefault: true,
  updatedAt: null,
};

function api(over: { debtors?: ReturnType<typeof debtor>[]; record?: () => Response } = {}) {
  return (call: ApiCall): Response => {
    const items = over.debtors ?? [debtor({ reminderCount: 1 })];
    if (call.path.startsWith('/debtors?')) {
      return json({ items, page: 1, pageSize: 25, total: items.length, totalOverdue: '150.00' });
    }
    if (call.path.startsWith(`/students/${STUDENT_ID}/whatsapp-reminder`)) {
      if (call.method === 'POST') {
        return over.record?.() ?? json({ studentId: STUDENT_ID, outcome: 'RECORDED', charges: 1 });
      }
      return json(whatsappPreview());
    }
    if (call.path === '/whatsapp-reminders/settings') {
      if (call.method === 'PUT')
        return json({ ...SETTINGS, ...(call.body as object), isDefault: false });
      return json(SETTINGS);
    }
    if (call.path === `/students/${STUDENT_ID}/billing`) return json(account());
    if (call.path.startsWith('/charges?')) {
      return json({ items: [charge({ reminderCount: 2 })], page: 1, pageSize: 25, total: 1 });
    }
    if (call.path.startsWith('/payments?')) {
      return json({ items: [payment()], page: 1, pageSize: 25, total: 1 });
    }
    return problem(404, 'NOT_FOUND');
  };
}

function openDebtors() {
  window.history.replaceState(null, '', '/admin/pagos?ver=debtors');
}

beforeEach(resetOfflineDb);
afterEach(async () => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  await resetOfflineDb();
});

describe('F39 · debt reminders by WhatsApp', () => {
  it('"Deudores" lists the debtors of the site with their counter', async () => {
    openDebtors();
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, api());
    expect(await screen.findByText('1 alumno debe S/ 150.00 vencidos.')).toBeTruthy();
    expect(screen.getByText(/Recordado 1 vez por WhatsApp/)).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/debtors?'));
    expect(list?.path).toBe('/debtors?page=1&pageSize=25');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
  });

  it('the dialog shows the API message and opens wa.me, recording it once (UUID v7)', async () => {
    openDebtors();
    const calls = renderAdmin(GENERAL, <BillingScreen />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Recordar por WhatsApp/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Recordar por WhatsApp' });
    expect(await within(dialog).findByText(/tiene un pago pendiente de S\/ 150\.00/)).toBeTruthy();
    expect(within(dialog).getByText(/Rosa Huamán · \+51 ••• ••• 321/)).toBeTruthy();
    const link = within(dialog).getByRole('link', { name: /Abrir WhatsApp/ });
    expect(link.getAttribute('href')).toBe(whatsappPreview().url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // The browser opens the link itself; here only the recording is checked.
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(await screen.findByText(/Se abrió WhatsApp con el recordatorio de Mateo/)).toBeTruthy();
    const posts = calls.filter(
      (c) => c.method === 'POST' && c.path === `/students/${STUDENT_ID}/whatsapp-reminder`,
    );
    expect(posts).toHaveLength(1);
    const body = posts[0]?.body as { guardianId: string; clientRef: string };
    expect(body.guardianId).toBe(GUARDIAN_ID);
    expect(body.clientRef).toMatch(V7);
  });

  it('no WhatsApp number: the button is off and says why; an API refusal stays in the dialog', async () => {
    openDebtors();
    renderAdmin(SITE_ADMIN, <BillingScreen />, api({ debtors: [debtor({ hasWhatsapp: false })] }));
    const button = await screen.findByRole('button', { name: /Recordar por WhatsApp/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/no puede recibir WhatsApp/).length).toBeGreaterThan(0);
    cleanup();
    resetListState();

    openDebtors();
    renderAdmin(
      SITE_ADMIN,
      <BillingScreen />,
      api({ record: () => problem(409, 'GUARDIAN_WITHOUT_WHATSAPP') }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Recordar por WhatsApp/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Recordar por WhatsApp' });
    const link = await within(dialog).findByRole('link', { name: /Abrir WhatsApp/ });
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(await within(dialog).findByText(/no tiene un celular que pueda recibir/)).toBeTruthy();
  });

  it('template: SYSTEM_ADMIN saves it; other admins only read it', async () => {
    openDebtors();
    const calls = renderAdmin(SYSTEM, <BillingScreen />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Plantilla de WhatsApp/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Plantilla de WhatsApp' });
    const text = (await within(dialog).findByLabelText('Mensaje')) as HTMLTextAreaElement;
    await waitFor(() => expect(text.value).toBe(DEFAULT_WHATSAPP_TEMPLATE));
    fireEvent.input(within(dialog).getByLabelText(/^Medios de pago/), {
      target: { value: 'Yape 999 888 777' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar plantilla' }));
    expect(await within(dialog).findByText('Plantilla guardada.')).toBeTruthy();
    const put = calls.find((c) => c.method === 'PUT' && c.path === '/whatsapp-reminders/settings');
    expect(put?.body).toEqual({
      template: DEFAULT_WHATSAPP_TEMPLATE,
      paymentMethods: 'Yape 999 888 777',
    });
    cleanup();
    resetListState();

    openDebtors();
    renderAdmin(SITE_ADMIN, <BillingScreen />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Plantilla de WhatsApp/ }));
    const readOnly = await screen.findByRole('dialog', { name: 'Plantilla de WhatsApp' });
    expect(await within(readOnly).findByText(/Solo el administrador del sistema/)).toBeTruthy();
    expect(within(readOnly).queryByRole('button', { name: 'Guardar plantilla' })).toBeNull();
    expect((within(readOnly).getByLabelText('Mensaje') as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it('student record: the WhatsApp button next to the email one; charges show their counter', async () => {
    renderAdmin(GENERAL, <StudentBilling student={student()} />, (call) =>
      call.path === `/students/${STUDENT_ID}/billing`
        ? json(account({ charges: [charge({ reminderCount: 2 })] }))
        : api()(call),
    );
    expect(await screen.findByRole('button', { name: /Recordar por WhatsApp/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Enviar aviso de deuda/ })).toBeTruthy();
    expect(screen.getByText('Recordado 2 veces por WhatsApp')).toBeTruthy();
  });
});
