// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { PaymentCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOfflineDb } from '@/lib/offline/db';
import { OfflineProvider } from '@/lib/offline/offline-context';
import { listCommands } from '@/lib/offline/queue';
import { account, CHARGE_ID, charge, PAYMENT_ID, payment } from '@/test/billing-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID, studentSummary } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin, typeInto } from '@/test/render-admin';
import { BillingScreen } from './billing-screen';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function base(call: ApiCall): Response {
  if (call.path.startsWith('/charges?')) return json(page([charge()]));
  if (call.path.startsWith('/payments?')) return json(page([payment()]));
  if (call.path === `/students/${STUDENT_ID}/billing`) return json(account());
  if (call.path.startsWith('/students?')) return json(page([studentSummary()]));
  if (call.path === '/payments' && call.method === 'POST') {
    return json({ payment: payment(), replayed: false, issuedChargeIds: [] }, 201);
  }
  if (call.path === `/charges/${CHARGE_ID}/waive`) {
    return json(charge({ status: 'WAIVED', balance: '0.00', waivedReason: 'Beca' }));
  }
  if (call.path === `/payments/${PAYMENT_ID}/void`) {
    return json({ payment: payment({ status: 'VOIDED' }), replayed: false, issuedChargeIds: [] });
  }
  return problem(404, 'NOT_FOUND');
}

const posts = (calls: ApiCall[], path: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === path);

beforeEach(resetOfflineDb);
afterEach(async () => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  await resetOfflineDb();
});

describe('BillingScreen (F8)', () => {
  it('lists the overdue charges of the site with x-site-id; GENERAL_ADMIN only reads', async () => {
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.getByText('Vencida')).toBeTruthy();
    expect(screen.getByText('Falta S/ 150.00')).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/charges?'));
    expect(list?.path).toBe('/charges?page=1&pageSize=25&status=OVERDUE');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    cleanup();

    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <BillingScreen />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Registrar pago/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Cobrar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Exonerar/ })).toBeNull();
  });

  it('"Cobrar" pays that charge: chargeIds + a UUID v7 clientRef, receipt link', async () => {
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Cobrar/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Pendiente/)).toBeTruthy();
    expect(
      (within(dialog).getByRole('radio', { name: /Elegir cuotas/ }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: /Usar S\/\s150\.00/ }));
    fireEvent.change(within(dialog).getByLabelText('Método'), { target: { value: 'YAPE' } });
    typeInto('N.º de operación', '00981234', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText(/recibo N.º LIM-01-000123/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver e imprimir recibo' }).getAttribute('href')).toBe(
      `/admin/pagos/recibo?id=${PAYMENT_ID}`,
    );
    const [post] = posts(calls, '/payments');
    expect(post?.body).toMatchObject({
      studentId: STUDENT_ID,
      amount: '150.00',
      method: 'YAPE',
      operationNumber: '00981234',
      chargeIds: [CHARGE_ID],
    });
    expect((post?.body as { clientRef?: string } | undefined)?.clientRef).toMatch(V7);
    expect(post?.headers['x-site-id']).toBeUndefined();
    expect(PaymentCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('a retry after a network error reuses the clientRef; the replay says so', async () => {
    let attempt = 0;
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, (call) => {
      if (call.path === '/payments' && call.method === 'POST') {
        attempt += 1;
        if (attempt === 1) throw new TypeError('Failed to fetch');
        return json({ payment: payment(), replayed: true, issuedChargeIds: [] });
      }
      return base(call);
    });
    fireEvent.click(await screen.findByRole('button', { name: /Registrar pago/ }));
    const dialog = await screen.findByRole('dialog');
    typeInto('Alumno', 'Mateo', dialog);
    fireEvent.click(await within(dialog).findByRole('button', { name: /Mateo/ }));
    await within(dialog).findByText(/Pendiente/);
    typeInto('Monto recibido (S/)', '300', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect(await within(dialog).findByText(/no se cobrará dos veces/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText(/Este pago ya estaba registrado/)).toBeTruthy();
    const sent = posts(calls, '/payments');
    expect(sent).toHaveLength(2);
    const refs = sent.map((c) => (c.body as { clientRef?: string } | undefined)?.clientRef);
    expect(refs[0]).toMatch(V7);
    expect(refs[1]).toBe(refs[0]);
    expect(sent[0]?.body).not.toHaveProperty('chargeIds');
  });

  it('without a connection the same payment can be queued (same clientRef)', async () => {
    renderAdmin(
      SITE_ADMIN,
      <OfflineProvider me={SITE_ADMIN}>
        <BillingScreen />
      </OfflineProvider>,
      (call) => {
        if (call.path === '/payments' && call.method === 'POST')
          throw new TypeError('Failed to fetch');
        return base(call);
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cobrar/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Pendiente/);
    typeInto('Monto recibido (S/)', '150', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    fireEvent.click(
      await within(dialog).findByRole('button', { name: /Guardar como cobro sin conexión/ }),
    );
    expect(await screen.findByText(/guardado sin conexión \(P-[0-9A-F]{4}-0001\)/)).toBeTruthy();
    const queued = await listCommands(SITE_ADMIN.id);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.type).toBe('PAYMENT');
    expect(queued[0]?.siteId).toBe(SITE_A_ID);
  });

  it('maps CHARGE_NOT_OPEN to the charges and keeps the dialog open', async () => {
    renderAdmin(SITE_ADMIN, <BillingScreen />, (call) =>
      call.path === '/payments' && call.method === 'POST'
        ? problem(409, 'CHARGE_NOT_OPEN')
        : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cobrar/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Pendiente/);
    typeInto('Monto recibido (S/)', '150', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect((await within(dialog).findAllByText(/ya no está pendiente/)).length).toBeGreaterThan(0);
  });

  it('waives a charge and voids a payment with an audited reason', async () => {
    const calls = renderAdmin(SITE_ADMIN, <BillingScreen />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Exonerar/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Exonerar' }));
    expect(await within(dialog).findByText('Ingresa el motivo.')).toBeTruthy();
    typeInto('Motivo', 'Beca del mes', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Exonerar' }));
    expect(await screen.findByText(/Se exoneró/)).toBeTruthy();
    expect(posts(calls, `/charges/${CHARGE_ID}/waive`)[0]?.body).toEqual({
      reason: 'Beca del mes',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pagos recibidos' }));
    expect(await screen.findByText('N.º LIM-01-000123')).toBeTruthy();
    expect(calls.find((c) => c.path.startsWith('/payments?'))?.path).toBe(
      '/payments?page=1&pageSize=25&status=VALID',
    );
    fireEvent.click(screen.getByRole('button', { name: /Anular/ }));
    dialog = await screen.findByRole('dialog');
    typeInto('Motivo', 'Yape rechazado', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular pago' }));
    await waitFor(() => expect(screen.getByText(/Se anuló el recibo/)).toBeTruthy());
    expect(posts(calls, `/payments/${PAYMENT_ID}/void`)[0]?.body).toEqual({
      reason: 'Yape rechazado',
    });
  });
});
