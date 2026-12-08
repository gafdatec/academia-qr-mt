// @vitest-environment happy-dom
import { EnrollmentCreateSchema, limaToday } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENROLLMENT_ID,
  enrollment,
  feePlan,
  GROUP_2_ID,
  GROUP_ID,
  group,
  PLAN_ID,
  slot,
} from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID, student } from '@/test/fixtures';
import { openMenuItem, renderAdmin } from '@/test/render-admin';
import { StudentEnrollments } from './student-enrollments';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const OTHER = group({
  id: GROUP_2_ID,
  name: 'Sub-8',
  minBirthYear: 2018,
  maxBirthYear: 2019,
  openEnrollments: 0,
  schedules: [slot({ weekday: 'TUESDAY' })],
});

function base(call: ApiCall): Response {
  if (call.path.startsWith('/enrollments?')) return json(page([enrollment()]));
  if (call.path === `/students/${STUDENT_ID}/schedule`) {
    return json({
      studentId: STUDENT_ID,
      items: [
        {
          enrollmentId: ENROLLMENT_ID,
          status: 'ACTIVE',
          startDate: '2026-03-15',
          group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12', coachName: null },
          schedules: group().schedules,
          feePlan: enrollment().feePlan,
          discountAmount: '0.00',
          discountPercent: 0,
        },
      ],
    });
  }
  if (call.path.startsWith('/groups?')) return json(page([group(), OTHER]));
  if (call.path.startsWith('/fee-plans?')) return json(page([feePlan()]));
  if (call.method === 'POST' && call.path === '/enrollments') {
    return json(
      enrollment({ group: { ...enrollment().group, id: GROUP_2_ID, name: 'Sub-8' } }),
      201,
    );
  }
  return problem(404, 'NOT_FOUND');
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};
const setValue = (id: string, value: string) => fireEvent.input(byId(id), { target: { value } });
const choose = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });

function renderSection(role = SITE_ADMIN, handler = base, s = student()) {
  const done = vi.fn();
  const calls = renderAdmin(
    role,
    <StudentEnrollments student={s} canWrite={role.role !== 'GENERAL_ADMIN'} onDone={done} />,
    handler,
  );
  return { calls, done };
}

// B36: the fixtures use fixed dates of early December 2026 (deadline 06/12, billing anchor 05/12);
// only Date is faked so the test does not depend on the day it runs (timers stay real).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T17:00:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

describe('StudentEnrollments', () => {
  it('shows groups, schedule, fee and payment day; never with x-site-id', async () => {
    const { calls } = renderSection();
    const link = await screen.findByRole('link', { name: 'Sub-12 tarde' });
    expect(link.getAttribute('href')).toBe(`/admin/grupos/ficha?id=${GROUP_ID}`);
    expect(await screen.findByText('Lun y Mié 16:00–17:30')).toBeTruthy();
    expect(screen.getByText(/Paga el 15 de cada mes/)).toBeTruthy();
    expect(calls.find((c) => c.path.startsWith('/enrollments?'))?.path).toBe(
      `/enrollments?page=1&pageSize=100&status=OPEN&studentId=${STUDENT_ID}`,
    );
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });

  it('enrolls in a group of the student site with a discount and a billing anchor', async () => {
    const { calls, done } = renderSection();
    fireEvent.click(await screen.findByRole('button', { name: /Matricular/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Sub-8' });
    const groups = calls.find((c) => c.path.startsWith('/groups?'));
    expect(groups?.path).toBe('/groups?page=1&pageSize=100&status=ACTIVE');
    expect(groups?.headers['x-site-id']).toBe(SITE_A_ID);

    choose('enroll-group', GROUP_2_ID);
    // Born 2015, Sub-8 is for 2018–2019: the out-of-category box appears.
    const outOfCategory = await within(dialog).findByLabelText(/Matricular fuera de su categoría/);
    await within(dialog).findByRole('option', { name: /Mensualidad/ });
    choose('enroll-plan', PLAN_ID);
    choose('enroll-kind', 'PERCENT');
    setValue('enroll-percent', '50');
    setValue('enroll-reason', 'Hermano inscrito');
    expect(await within(dialog).findByText('S/ 60.00')).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText(/Ya pagó este mes fuera del sistema/));
    const anchor = '2026-12-05';
    setValue('enroll-anchor', anchor);
    fireEvent.click(outOfCategory);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Matricular' }));

    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.stringMatching(/Sub-8/)));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.headers['x-site-id']).toBeUndefined();
    expect(post?.body).toEqual({
      studentId: STUDENT_ID,
      groupId: GROUP_2_ID,
      feePlanId: PLAN_ID,
      discountAmount: '0.00',
      discountPercent: 50,
      discountReason: 'Hermano inscrito',
      startDate: limaToday(),
      billingAnchorDate: anchor,
      allowOutOfCategory: true,
    });
    expect(EnrollmentCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('cannot enroll an inactive student; GENERAL_ADMIN has no actions', async () => {
    renderSection(SITE_ADMIN, base, student({ status: 'SUSPENDED' }));
    const button = (await screen.findByRole('button', { name: /Matricular/ })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    cleanup();

    renderSection(me({ role: 'GENERAL_ADMIN' }));
    expect(await screen.findByText('Sub-12 tarde')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Matricular/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Acciones para/ })).toBeNull();
  });

  it('changes the discount and ends the enrollment', async () => {
    const { calls, done } = renderSection(SITE_ADMIN, (call) => {
      if (call.method === 'PATCH') return json(enrollment({ discountAmount: '20.00' }));
      if (call.method === 'POST')
        return json(enrollment({ status: 'ENDED', endDate: limaToday() }));
      return base(call);
    });
    await openMenuItem('Acciones para la matrícula en Sub-12 tarde', 'Cambiar plan o descuento');
    let dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: /Mensualidad/ });
    choose('enrollment-plan-kind', 'AMOUNT');
    setValue('enrollment-plan-amount', '20');
    setValue('enrollment-plan-reason', 'Beca parcial');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      discountAmount: '20',
      discountPercent: 0,
      discountReason: 'Beca parcial',
    });

    await openMenuItem('Acciones para la matrícula en Sub-12 tarde', 'Finalizar matrícula');
    dialog = await screen.findByRole('dialog', { name: 'Finalizar matrícula' });
    setValue('enrollment-end-reason', 'Cambio de grupo');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Finalizar' }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(2));
    const end = calls.find((c) => c.method === 'POST');
    expect(end?.path).toBe(`/enrollments/${ENROLLMENT_ID}/end`);
    expect(end?.body).toEqual({ endDate: limaToday(), reason: 'Cambio de grupo' });
  });
});
