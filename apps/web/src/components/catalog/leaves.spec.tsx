// @vitest-environment happy-dom
import { addDaysIso, LeaveCreateSchema, type LeaveDto, limaToday } from '@alq/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentEnrollments } from '@/app/(admin)/admin/alumnos/ficha/student-enrollments';
import { ChildSchedule } from '@/app/(portal)/portal/alumno/child-schedule';
import { ENROLLMENT_ID, enrollment, GROUP_ID, slot } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, STUDENT_ID, student } from '@/test/fixtures';
import { PARENT, renderPortal } from '@/test/portal-fixtures';
import { openMenuItem, renderAdmin, typeInto } from '@/test/render-admin';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const LEAVE_ID = '0190a000-0000-7000-8000-0000000000f1';
const today = limaToday();
const next = addDaysIso(today, 20);
const leaveEnd = addDaysIso(today, 13);

function leave(over: Partial<LeaveDto> = {}): LeaveDto {
  return {
    id: LEAVE_ID,
    enrollmentId: ENROLLMENT_ID,
    studentId: STUDENT_ID,
    startDate: today,
    endDate: leaveEnd,
    days: 14,
    reason: 'Esguince de tobillo',
    shiftDays: 14,
    state: 'ACTIVE',
    cancelledAt: null,
    createdAt: '2026-11-17T15:00:00.000Z',
    ...over,
  };
}

const result = (over: Partial<LeaveDto> = {}) => ({
  leave: leave(over),
  shiftedCharges: 1,
  nextPeriodStart: addDaysIso(next, 14),
});

function api(e = enrollment({ nextPeriodStart: next })) {
  return (call: ApiCall): Response => {
    if (call.path.startsWith('/enrollments?')) return json(page([e]));
    if (call.path === `/students/${STUDENT_ID}/schedule`) {
      return json({
        studentId: STUDENT_ID,
        items: [
          {
            enrollmentId: ENROLLMENT_ID,
            status: 'ACTIVE',
            startDate: '2026-03-15',
            group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12', coachName: null },
            schedules: [slot()],
            feePlan: e.feePlan,
            discountAmount: '0.00',
            discountPercent: 0,
            leave: e.leave,
          },
        ],
      });
    }
    if (call.path === `/enrollments/${ENROLLMENT_ID}/leaves`) {
      return call.method === 'POST' ? json(result(), 201) : json([leave()]);
    }
    if (call.path === `/leaves/${LEAVE_ID}/end-early`) {
      return json(result({ endDate: addDaysIso(today, 4), days: 5, shiftDays: 5 }));
    }
    if (call.path === `/leaves/${LEAVE_ID}/cancel`) {
      return json(result({ state: 'CANCELLED', shiftDays: 0 }));
    }
    return problem(404, 'NOT_FOUND');
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fmt = (iso: string) => iso.split('-').reverse().join('/');

describe('F15 · descanso', () => {
  it('"Registrar descanso" shows how the due dates move before confirming', async () => {
    const done = vi.fn();
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentEnrollments student={student()} canWrite onDone={done} />,
      api(),
    );
    await openMenuItem('Acciones para la matrícula en Sub-12 tarde', 'Registrar descanso');
    const dialog = await screen.findByRole('dialog', { name: 'Registrar descanso' });
    const preview = within(dialog).getByRole('status');
    expect(preview.textContent).toContain('14 días');
    expect(preview.textContent).toContain(
      `Próxima cuota: ${fmt(next)} → ${fmt(addDaysIso(next, 14))}`,
    );
    fireEvent.input(within(dialog).getByLabelText('Hasta (inclusive)'), {
      target: { value: addDaysIso(today, 4) },
    });
    expect((await within(dialog).findByRole('status')).textContent).toContain('5 días');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar descanso' }));
    expect(await within(dialog).findByText('Ingresa el motivo.')).toBeTruthy();
    typeInto('Motivo', 'Esguince de tobillo', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar descanso' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalled());
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      startDate: today,
      endDate: addDaysIso(today, 4),
      reason: 'Esguince de tobillo',
    });
    expect(LeaveCreateSchema.safeParse(post?.body).success).toBe(true);
    expect(done.mock.calls[0]?.[0]).toMatch(
      /Los vencimientos se corrieron 14 días\. Se movieron 1 cuota\./,
    );
  });

  it('a plan that does not move dates says so; paused enrollments cannot rest', async () => {
    renderAdmin(
      SITE_ADMIN,
      <StudentEnrollments student={student()} canWrite onDone={vi.fn()} />,
      api(enrollment({ feePlan: null })),
    );
    await openMenuItem('Acciones para la matrícula en Sub-12 tarde', 'Registrar descanso');
    const dialog = await screen.findByRole('dialog', { name: 'Registrar descanso' });
    expect(within(dialog).getByRole('status').textContent).toContain(
      'Su plan no corre los vencimientos',
    );
    cleanup();
    renderAdmin(
      SITE_ADMIN,
      <StudentEnrollments student={student()} canWrite onDone={vi.fn()} />,
      api(enrollment({ status: 'PAUSED' })),
    );
    fireEvent.keyDown(
      await screen.findByRole('button', { name: 'Acciones para la matrícula en Sub-12 tarde' }),
      { key: 'Enter' },
    );
    expect(await screen.findByRole('menuitem', { name: /Reanudar/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Registrar descanso/ })).toBeNull();
  });

  it('a leave in force: badge, history, "Terminar antes" and "Anular"', async () => {
    const done = vi.fn();
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentEnrollments student={student()} canWrite onDone={done} />,
      api(enrollment({ leave: { id: LEAVE_ID, startDate: today, endDate: leaveEnd } })),
    );
    expect(await screen.findByText(`En descanso hasta el ${fmt(leaveEnd)}`)).toBeTruthy();
    expect(
      await screen.findByText(/vencimientos corridos 14 días · Esguince de tobillo/),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Terminar antes/ }));
    const end = await screen.findByRole('dialog', { name: 'Terminar descanso antes' });
    fireEvent.input(within(end).getByLabelText('Último día de descanso'), {
      target: { value: addDaysIso(today, 4) },
    });
    expect((await within(end).findByRole('status')).textContent).toContain('Se devuelven 9 días');
    fireEvent.click(within(end).getByRole('button', { name: 'Terminar descanso' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(calls.find((c) => c.path.endsWith('/end-early'))?.body).toEqual({
      lastDay: addDaysIso(today, 4),
    });

    fireEvent.click(screen.getByRole('button', { name: /Anular/ }));
    const cancel = await screen.findByRole('dialog', { name: 'Anular descanso' });
    typeInto('Motivo', 'Se registró por error', cancel);
    fireEvent.click(within(cancel).getByRole('button', { name: 'Anular descanso' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(2));
    expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({
      reason: 'Se registró por error',
    });
  });

  it('read-only roles see the history without actions', async () => {
    renderAdmin(
      me({ role: 'GENERAL_ADMIN' }),
      <StudentEnrollments student={student()} canWrite={false} onDone={vi.fn()} />,
      api(enrollment({ leave: { id: LEAVE_ID, startDate: today, endDate: leaveEnd } })),
    );
    expect(await screen.findByText(/Esguince de tobillo/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Terminar antes|Anular/ })).toBeNull();
  });

  it('the family schedule shows the leave', async () => {
    renderPortal(
      PARENT,
      <ChildSchedule studentId={STUDENT_ID} showFees />,
      api(enrollment({ leave: { id: LEAVE_ID, startDate: today, endDate: leaveEnd } })),
    );
    expect(await screen.findByText(`En descanso hasta el ${fmt(leaveEnd)}`)).toBeTruthy();
    expect(screen.getByText(/Sus fechas de pago se corren esos días/)).toBeTruthy();
  });
});
