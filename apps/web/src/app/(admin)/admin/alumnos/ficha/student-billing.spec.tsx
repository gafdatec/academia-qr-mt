// @vitest-environment happy-dom
import { ManualChargeCreateSchema, PaymentCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { account, CHARGE_2_ID, credit, payment } from '@/test/billing-fixtures';
import { ENROLLMENT_ID } from '@/test/catalog-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, STUDENT_ID, student } from '@/test/fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';
import { StudentBilling } from './student-billing';
import { StudentCredits } from './student-credits';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.path === `/students/${STUDENT_ID}/billing`) return json(account());
  if (call.path === `/students/${STUDENT_ID}/makeup-credits`) {
    return json([credit(), credit({ id: '0190a000-0000-7000-8000-000000000cc2', state: 'USED' })]);
  }
  if (call.path === '/payments' && call.method === 'POST') {
    return json(
      { payment: payment({ amount: '450.00' }), replayed: false, issuedChargeIds: ['x'] },
      201,
    );
  }
  if (call.path === '/charges' && call.method === 'POST') {
    return json(
      {
        ...account().charges[0],
        concept: 'UNIFORM',
        description: 'Uniforme talla 10',
        netAmount: '85.00',
      },
      201,
    );
  }
  return problem(404, 'NOT_FOUND');
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('student account (F8)', () => {
  it('shows status, debt, the fee of each enrollment, charges and payments (no header)', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, base);
    expect(await screen.findByText('Con deuda vencida')).toBeTruthy();
    expect(screen.getByText(/S\/\s150\.00 al mes/)).toBeTruthy();
    expect(screen.getAllByText(/descuento S\/\s20\.00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/paga el 15 de cada mes/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Cobrar/ })).toHaveLength(2);
    expect(screen.getByRole('link', { name: /Recibo/ })).toBeTruthy();
    const get = calls.find((c) => c.path === `/students/${STUDENT_ID}/billing`);
    expect(get?.headers['x-site-id']).toBeUndefined();
  });

  it('pago adelantado: 3 months of one enrollment', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Registrar pago/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Pago adelantado/ }));
    fireEvent.change(within(dialog).getByLabelText('Matrícula'), {
      target: { value: ENROLLMENT_ID },
    });
    typeInto('Meses a adelantar', '3', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: /Usar S\/\s450\.00/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText(/Se registró el pago de S\/\s450\.00/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/payments');
    expect(post?.body).toMatchObject({
      amount: '450.00',
      enrollmentId: ENROLLMENT_ID,
      advancePeriods: 3,
    });
    expect(PaymentCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('"Cobrar" on the second charge preselects it', async () => {
    renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, base);
    fireEvent.click((await screen.findAllByRole('button', { name: /Cobrar/ }))[1] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    const boxes = await within(dialog).findAllByRole('checkbox');
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([false, true]);
    expect(account().charges[1]?.id).toBe(CHARGE_2_ID);
  });

  it('creates a manual charge (uniforme)', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo cargo/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Concepto'), { target: { value: 'UNIFORM' } });
    expect((within(dialog).getByLabelText('Detalle') as HTMLInputElement).value).toBe('Uniforme');
    typeInto('Detalle', 'Uniforme talla 10', dialog);
    typeInto('Monto (S/)', '85', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear cargo' }));
    expect(await screen.findByText(/Se creó el cargo "Uniforme talla 10"/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/charges');
    expect(post?.body).toMatchObject({ studentId: STUDENT_ID, concept: 'UNIFORM', amount: '85' });
    expect(ManualChargeCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('GENERAL_ADMIN reads the account without money buttons', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <StudentBilling student={student()} />, base);
    expect(await screen.findByText('Con deuda vencida')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Registrar pago|Cobrar|Exonerar|Anular|Nuevo cargo/ }),
    ).toBeNull();
  });

  it('lists makeup classes with their state', async () => {
    renderAdmin(SITE_ADMIN, <StudentCredits student={student()} />, base);
    expect(await screen.findByText(/1 disponible/)).toBeTruthy();
    expect(screen.getByText('Disponible')).toBeTruthy();
    expect(screen.getByText('Usada')).toBeTruthy();
    expect(screen.getByText(/Vence el 09\/12\/2026/)).toBeTruthy();
  });
});
