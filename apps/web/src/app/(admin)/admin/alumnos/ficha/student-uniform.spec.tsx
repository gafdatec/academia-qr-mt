// @vitest-environment happy-dom
import {
  limaToday,
  type StudentUniformDto,
  UniformDeliveryCreateSchema,
  type UniformDeliveryDto,
} from '@alq/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentsScreen } from '@/app/(admin)/admin/alumnos/students-screen';
import { ChildUniform } from '@/app/(portal)/portal/alumno/child-uniform';
import { CHARGE_ID } from '@/test/billing-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, STUDENT_ID, student, studentSummary } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { PARENT, renderPortal } from '@/test/portal-fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';
import { StudentUniform } from './student-uniform';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const DELIVERY_ID = '0190a000-0000-7000-8000-0000000000d1';
const today = limaToday();

function delivery(over: Partial<UniformDeliveryDto> = {}): UniformDeliveryDto {
  return {
    id: DELIVERY_ID,
    studentId: STUDENT_ID,
    chargeId: CHARGE_ID,
    deliveredOn: '2026-11-10',
    items: 'Camiseta, short y medias · talla 12',
    receivedBy: 'Rosa Quispe (mamá)',
    notes: 'Falta el buzo',
    deliveredBy: { id: 'u1', firstName: 'Ana', lastName: 'Torres' },
    revokedAt: null,
    revokeReason: null,
    createdAt: '2026-11-10T15:00:00.000Z',
    ...over,
  };
}

const pendingUniform: StudentUniformDto = {
  studentId: STUDENT_ID,
  status: 'PENDING',
  pendingCharges: [{ id: CHARGE_ID, description: 'Uniforme talla 12', balance: '40.00' }],
  deliveries: [],
};
const deliveredUniform: StudentUniformDto = {
  studentId: STUDENT_ID,
  status: 'DELIVERED',
  pendingCharges: [],
  deliveries: [delivery()],
};

const api =
  (uniform: StudentUniformDto) =>
  (call: ApiCall): Response => {
    const path = `/students/${STUDENT_ID}/uniform-deliveries`;
    if (call.path === path && call.method === 'GET') return json(uniform);
    if (call.path === path && call.method === 'POST') return json(delivery(), 201);
    if (call.path === `/uniform-deliveries/${DELIVERY_ID}/revoke`) {
      return json(delivery({ revokedAt: '2026-11-17T10:00:00.000Z', revokeReason: 'Error' }));
    }
    if (call.path.startsWith('/students?')) return json(page([studentSummary()]));
    return problem(404, 'NOT_FOUND');
  };

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('F15 · uniform', () => {
  it('pending charge → "Registrar entrega" with the charge preselected', async () => {
    const done = vi.fn();
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentUniform student={student()} canWrite onDone={done} />,
      api(pendingUniform),
    );
    expect(await screen.findByText('Pendiente de entrega')).toBeTruthy();
    expect(screen.getByText(/falta pagar S\/\s40\.00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Registrar entrega/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar entrega de uniforme' });
    expect((within(dialog).getByLabelText('Cargo del uniforme') as HTMLSelectElement).value).toBe(
      CHARGE_ID,
    );
    expect((within(dialog).getByLabelText('Fecha de entrega') as HTMLInputElement).value).toBe(
      today,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar entrega' }));
    expect(await within(dialog).findByText('Ingresa qué se entregó.')).toBeTruthy();
    typeInto('Qué se entregó', 'Camiseta y short talla 12', dialog);
    typeInto('Quién lo recibió (opcional)', 'Rosa Quispe (mamá)', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar entrega' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalled());
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      chargeId: CHARGE_ID,
      deliveredOn: today,
      items: 'Camiseta y short talla 12',
      receivedBy: 'Rosa Quispe (mamá)',
      notes: null,
    });
    expect(UniformDeliveryCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('a delivery shows who, when and what; "Anular" asks for the reason', async () => {
    const done = vi.fn();
    const calls = renderAdmin(
      SITE_ADMIN,
      <StudentUniform student={student()} canWrite onDone={done} />,
      api(deliveredUniform),
    );
    expect(await screen.findByText('Entregado el 10/11/2026 por Ana Torres')).toBeTruthy();
    expect(screen.getByText(/recibió Rosa Quispe/)).toBeTruthy();
    expect(screen.getByText('Nota: Falta el buzo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Anular/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anular entrega de uniforme' });
    typeInto('Motivo', 'Se registró en el alumno equivocado', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular entrega' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      reason: 'Se registró en el alumno equivocado',
    });
  });

  it('read-only roles see the state without buttons', async () => {
    renderAdmin(
      me({ role: 'GENERAL_ADMIN' }),
      <StudentUniform student={student()} canWrite={false} onDone={vi.fn()} />,
      api(pendingUniform),
    );
    expect(await screen.findByText('Pendiente de entrega')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Registrar entrega|Anular/ })).toBeNull();
  });

  it('the students list filters "Uniforme pendiente" through the API', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, api(pendingUniform));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Uniforme pendiente/ }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path.includes('uniform=pending'))).toBe(true),
    );
    const last = calls.filter((c) => c.path.startsWith('/students?')).at(-1);
    expect(last?.path).toBe('/students?page=1&pageSize=25&status=ACTIVE&uniform=pending');
  });

  it('families read it in the portal (nothing when no uniform was charged)', async () => {
    renderPortal(PARENT, <ChildUniform studentId={STUDENT_ID} />, api(deliveredUniform));
    expect(await screen.findByText('Entregado')).toBeTruthy();
    expect(screen.getByText(/Entregado el 10\/11\/2026: Camiseta/)).toBeTruthy();
    cleanup();
    renderPortal(
      PARENT,
      <ChildUniform studentId={STUDENT_ID} />,
      api({ ...pendingUniform, status: 'NONE', pendingCharges: [] }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Uniforme')).toBeNull();
  });
});
