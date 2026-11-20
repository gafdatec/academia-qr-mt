// @vitest-environment happy-dom
import {
  type ChargeDto,
  InstallmentPlanSchema,
  limaToday,
  ManualChargeCreateSchema,
} from '@alq/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentBilling } from '@/app/(admin)/admin/alumnos/ficha/student-billing';
import { ReceiptScreen } from '@/app/(admin)/admin/pagos/recibo/receipt-screen';
import { account, CHARGE_ID, charge, PAYMENT_ID, payment } from '@/test/billing-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, STUDENT_ID, student } from '@/test/fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(`id=${PAYMENT_ID}`),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const today = limaToday();

/** The first charge after a payment of S/ 50 out of S/ 150. */
const partly = charge({
  amountPaid: '50.00',
  balance: '100.00',
  status: 'PARTIALLY_PAID',
});
const planned: ChargeDto = {
  ...partly,
  overdue: false,
  overdueAmount: '0.00',
  nextDueDate: '2026-12-02',
  installments: [
    { number: 1, amount: '50.00', dueDate: '2026-10-15', paid: '50.00', status: 'PAID' },
    { number: 2, amount: '100.00', dueDate: '2026-12-02', paid: '0.00', status: 'PENDING' },
  ],
  installmentNote: 'Paga a fin de mes',
};

function api(over: (call: ApiCall) => Response | null = () => null) {
  return (call: ApiCall): Response => {
    const answer = over(call);
    if (answer) return answer;
    if (call.path === `/students/${STUDENT_ID}/billing`) return json(account());
    if (call.path === '/payments' && call.method === 'POST') {
      const p = payment({
        amount: '50.00',
        allocations: [{ chargeId: CHARGE_ID, description: 'Mensualidad', amount: '50.00' }],
      });
      return json({ payment: p, replayed: false, issuedChargeIds: [] }, 201);
    }
    if (call.path === `/charges/${CHARGE_ID}` && call.method === 'GET') return json(partly);
    if (call.path === `/charges/${CHARGE_ID}/installments` && call.method === 'PUT') {
      return json(planned);
    }
    if (call.path === `/charges/${CHARGE_ID}/installments` && call.method === 'DELETE') {
      return json(partly);
    }
    return problem(404, 'NOT_FOUND');
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F15 · pago a cuenta', () => {
  it('a payment below the balance asks "¿cuándo paga el resto?" and saves the plan', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Registrar pago/ }));
    const pay = await screen.findByRole('dialog');
    typeInto('Monto recibido (S/)', '50', pay);
    fireEvent.click(within(pay).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText(/Se registró el pago de S\/\s50\.00/)).toBeTruthy();

    const dialog = await screen.findByRole('dialog', {
      name: 'Pago a cuenta: ¿cuándo paga el resto?',
    });
    expect(dialog.textContent).toContain('falta S/');
    expect(within(dialog).getByRole('button', { name: 'El resto en 15 días' })).toBeTruthy();
    expect(dialog.textContent).toContain('Cubierta con lo ya pagado');
    fireEvent.click(within(dialog).getByRole('button', { name: /El resto en 2 partes/ }));
    expect(within(dialog).getAllByLabelText('Monto (S/)')).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cronograma' }));
    expect(await screen.findByText(/Cronograma guardado para/)).toBeTruthy();

    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe(`/charges/${CHARGE_ID}/installments`);
    expect(InstallmentPlanSchema.safeParse(put?.body).success).toBe(true);
    const parts = InstallmentPlanSchema.parse(put?.body).parts;
    expect(parts.map((p) => p.amount)).toEqual(['50.00', '50.00', '50.00']);
    expect(parts[0]?.dueDate).toBe('2026-10-15');
  });

  it('"Ahora no" closes the question without touching the charge', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentBilling student={student()} />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Registrar pago/ }));
    const pay = await screen.findByRole('dialog');
    typeInto('Monto recibido (S/)', '50', pay);
    fireEvent.click(within(pay).getByRole('button', { name: 'Registrar pago' }));
    const dialog = await screen.findByRole('dialog', { name: /cuándo paga el resto/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ahora no' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('a wrong plan is explained before sending anything', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentBilling student={student()} />,
      api((call) =>
        call.path === `/students/${STUDENT_ID}/billing`
          ? json(account({ charges: [partly] }))
          : null,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Pago a cuenta/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Cronograma de pago' });
    const amounts = within(dialog).getAllByLabelText('Monto (S/)');
    fireEvent.change(amounts[1] as HTMLElement, { target: { value: '90' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cronograma' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/faltan S\/\s10\.00/);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('a charge with a plan shows its parts, the next date and can drop the plan', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentBilling student={student()} />,
      api((call) =>
        call.path === `/students/${STUDENT_ID}/billing`
          ? json(account({ charges: [planned] }))
          : null,
      ),
    );
    expect(await screen.findByText('Pago a cuenta · cronograma')).toBeTruthy();
    expect(screen.getByText(/Próxima fecha 02\/12\/2026/)).toBeTruthy();
    expect(screen.getByText('Acuerdo: Paga a fin de mes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Cronograma$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Cronograma de pago' });
    expect(
      (within(dialog).getByLabelText('Nota del acuerdo (opcional)') as HTMLInputElement).value,
    ).toBe('Paga a fin de mes');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar cronograma' }));
    expect(await screen.findByText(/Se quitó el cronograma/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(
      `/charges/${CHARGE_ID}/installments`,
    );
  });

  it('a new manual charge can be paid in parts (halves)', async () => {
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentBilling student={student()} />,
      api((call) =>
        call.path === '/charges' && call.method === 'POST'
          ? json({ ...charge(), concept: 'UNIFORM', description: 'Uniforme', netAmount: '120.00' })
          : null,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo cargo/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Concepto'), { target: { value: 'UNIFORM' } });
    typeInto(/^Monto \(S\/\)$/, '120', dialog);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Pagar en partes/ }));
    expect(within(dialog).getAllByLabelText('Vence el').length).toBeGreaterThan(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear cargo' }));
    expect(await screen.findByText(/Se creó el cargo/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/charges');
    expect(ManualChargeCreateSchema.safeParse(post?.body).success).toBe(true);
    expect(post?.body).toMatchObject({
      amount: '120',
      installments: { parts: [{ amount: '60.00', dueDate: today }, { amount: '60.00' }] },
    });
  });

  it('the receipt says "A cuenta" with what is still owed and the next date', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ReceiptScreen />,
      api((call) =>
        call.path === `/payments/${PAYMENT_ID}`
          ? json(payment({ amount: '50.00' }))
          : call.path === `/charges/${CHARGE_ID}`
            ? json(planned)
            : null,
      ),
    );
    const receipt = await screen.findByRole('article', { name: 'Recibo LIM-01-000123' });
    expect(await within(receipt).findByText(/A cuenta · saldo al/)).toBeTruthy();
    expect(receipt.textContent).toMatch(/próxima fecha 02\/12\/2026/);
  });
});
