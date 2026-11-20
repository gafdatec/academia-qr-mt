// @vitest-environment happy-dom
import { FeePlanCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feePlan, PLAN_ID } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { FeePlansScreen } from './fee-plans-screen';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.path.startsWith('/fee-plans?')) return json(page([feePlan()]));
  if (call.method === 'POST') return json(feePlan({ name: 'Mensualidad 2' }), 201);
  if (call.method === 'PATCH') return json(feePlan({ isActive: false }));
  return problem(404, 'NOT_FOUND');
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};
const setValue = (id: string, value: string) => fireEvent.input(byId(id), { target: { value } });

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('FeePlansScreen', () => {
  it('lists active plans of the site with x-site-id; GENERAL_ADMIN reads only', async () => {
    const calls = renderAdmin(SITE_ADMIN, <FeePlansScreen />, base);
    expect(await screen.findByText('Mensualidad')).toBeTruthy();
    expect(screen.getByText(/Mensual desde el día de matrícula/)).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/fee-plans?'));
    expect(list?.path).toBe('/fee-plans?page=1&pageSize=25&state=active');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    cleanup();

    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <FeePlansScreen />, base);
    expect(await screen.findByText('Mensualidad')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nuevo plan/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Archivar/ })).toBeNull();
  });

  it('creates a plan with the amount as a string and the site in the body', async () => {
    const calls = renderAdmin(SITE_ADMIN, <FeePlansScreen />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo plan/ }));
    const dialog = await screen.findByRole('dialog');
    setValue('plan-name', 'Mensualidad 2');
    setValue('plan-amount', '0');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear plan' }));
    expect(await within(dialog).findByText('El monto debe ser mayor que 0.')).toBeTruthy();
    setValue('plan-amount', '95,5');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear plan' }));
    expect(await screen.findByText('Se creó el plan Mensualidad 2.')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      siteId: SITE_A_ID,
      name: 'Mensualidad 2',
      amount: '95.5',
      billingMode: 'ENROLLMENT_CYCLE',
      dueDay: null,
      sessionsPerCycle: null,
    });
    expect(FeePlanCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('locks the billing mode while the plan has open enrollments; archives with PATCH', async () => {
    const calls = renderAdmin(SITE_ADMIN, <FeePlansScreen />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Forma de cobro')).toBeNull();
    expect(within(dialog).getByText(/No se puede cambiar mientras tenga matrículas/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /Archivar/ }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archivar' }));
    expect(await screen.findByText(/Se archivó el plan/)).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/fee-plans/${PLAN_ID}`);
    expect(patch?.body).toEqual({ isActive: false });
  });

  it('maps FEE_PLAN_IN_USE to the amount', async () => {
    renderAdmin(SITE_ADMIN, <FeePlansScreen />, (call) =>
      call.method === 'PATCH' ? problem(409, 'FEE_PLAN_IN_USE') : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    const dialog = await screen.findByRole('dialog');
    setValue('plan-amount', '10');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(byId('plan-amount').getAttribute('aria-invalid')).toBe('true'));
  });
});
