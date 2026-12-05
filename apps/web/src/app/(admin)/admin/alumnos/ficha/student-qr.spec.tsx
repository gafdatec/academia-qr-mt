// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attendance } from '@/test/attendance-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, STUDENT_ID, student } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { StudentRecordPage } from './student-record';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 41 41"><path d="M0 0h1"/></svg>\n';
const qr = (version: number) => ({
  studentId: STUDENT_ID,
  qrVersion: version,
  rotatedAt: version > 1 ? '2026-11-09T20:00:00.000Z' : null,
  payload: 'ALQR1.x',
  svg: SVG,
});

function base(call: ApiCall): Response {
  if (call.path === `/students/${STUDENT_ID}`) return json(student());
  if (call.path === `/students/${STUDENT_ID}/qr`) return json(qr(1));
  if (call.path === `/students/${STUDENT_ID}/qr/rotate`) return json(qr(2));
  if (call.path.startsWith(`/students/${STUDENT_ID}/attendance?`)) {
    return json(
      page([attendance({ method: 'MANUAL', notes: 'Olvidó su celular', status: 'LATE' })]),
    );
  }
  return problem(404, 'NOT_FOUND');
}

beforeEach(() => {
  nav.search = `id=${STUDENT_ID}`;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Student record: QR and attendance history', () => {
  it('loads the QR only on demand, as an image, and drops it when hidden', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <StudentRecordPage />, base);
    expect(await screen.findByText('Código QR de asistencia')).toBeTruthy();
    expect(await screen.findByText('Motivo: Olvidó su celular')).toBeTruthy();
    expect(calls.find((c) => c.path.startsWith(`/students/${STUDENT_ID}/attendance?`))?.path).toBe(
      `/students/${STUDENT_ID}/attendance?page=1&pageSize=10`,
    );
    expect(calls.some((c) => c.path === `/students/${STUDENT_ID}/qr`)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Mostrar QR/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Código QR de asistencia' });
    const image = (await within(dialog).findByAltText(
      /Código QR de asistencia de/,
    )) as HTMLImageElement;
    expect(image.getAttribute('src')).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    expect(within(dialog).getByText('Versión 1')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: /Descargar/ })).toBeTruthy();
    expect(document.querySelector('svg path[d="M0 0h1"]')).toBeNull(); // never injected as markup
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByAltText(/Código QR de asistencia de/)).toBeNull());
  });

  it('rotates after confirming, with an optional reason', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <StudentRecordPage />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Generar QR nuevo/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.input(within(dialog).getByLabelText('Motivo (opcional)'), {
      target: { value: '  perdió   el celular ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Generar QR nuevo' }));
    expect(await screen.findByText(/Se generó el QR nuevo .* \(versión 2\)/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe(`/students/${STUDENT_ID}/qr/rotate`);
    expect(post?.body).toEqual({ reason: 'perdió el celular' });
  });

  it('GENERAL_ADMIN sees the QR and history but cannot rotate or correct', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <StudentRecordPage />, base);
    expect(await screen.findByText('Motivo: Olvidó su celular')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Mostrar QR/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Generar QR nuevo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Corregir/ })).toBeNull();
    await waitFor(() => expect(screen.getByText('Tardanza')).toBeTruthy());
  });
});
