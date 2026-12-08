// @vitest-environment happy-dom
import type { LegalDocumentDto, MeResponse, SubscriptionStatusDto } from '@alq/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, fakeApi, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { legalPreview, subscriptionStatus } from '@/test/subscription-fixtures';

let pathname = '/admin';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
const { SubscriptionGate } = await import('./subscription-gate');
const { makeQueryClient } = await import('@/lib/query-client');

const OWNER = me({ role: 'SYSTEM_ADMIN', sites: [] });
const PENDING = subscriptionStatus({ legalPending: true, legalDeadline: '2026-12-06' });

/** Terms 1.0 → 1.1 (new version), DPA already accepted, privacy with new academy data. */
function newVersion(): LegalDocumentDto[] {
  const [terms, dpa, privacy] = legalPreview({ dpa: true });
  if (!terms || !dpa || !privacy) throw new Error('fixture');
  return [
    {
      ...terms,
      version: '1.1',
      effectiveFrom: '2026-11-25',
      changes: ['Nuevo horario de soporte.', 'Plazo de aviso de 30 días.'],
      lastAcceptedVersion: '1.0',
    },
    { ...dpa, lastAcceptedVersion: '1.0' },
    { ...privacy, lastAcceptedVersion: '1.0' },
  ];
}

interface Setup {
  status?: SubscriptionStatusDto;
  preview?: (call: ApiCall) => Response;
  accept?: (call: ApiCall) => Response;
}

function renderGate(user: MeResponse, setup: Setup = {}) {
  let status = setup.status ?? PENDING;
  const calls = fakeApi((call) => {
    if (call.path === '/subscription/status') return json(status);
    if (call.path === '/legal/preview') return setup.preview?.(call) ?? json(newVersion());
    if (call.path === '/legal/acceptances' && call.method === 'POST') {
      if (setup.accept) return setup.accept(call);
      status = { ...status, legalPending: false, legalDeadline: null };
      return json({ acceptanceIds: ['a1', 'a2'], status });
    }
    return problem(404, 'NOT_FOUND');
  });
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SubscriptionGate me={user} enabled>
        <p>Pantalla</p>
      </SubscriptionGate>
    </QueryClientProvider>,
  );
  return calls;
}

const dialog = () =>
  screen.findByRole('dialog', { name: 'Hay una nueva versión de los documentos' });
const acceptButton = (d: HTMLElement) =>
  within(d).getByRole('button', { name: 'Aceptar documentos' }) as HTMLButtonElement;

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
  pathname = '/admin';
});

describe('LegalUpdateDialog (F23)', () => {
  it('asks the system admin on entry, with what changed and the deadline', async () => {
    const calls = renderGate(OWNER);
    const d = await dialog();
    expect(within(d).getByText(/Tienes hasta el 06\/12\/2026 para aceptarlos/)).toBeTruthy();
    const terms = within(d).getByRole('region', { name: 'Términos y condiciones del servicio' });
    expect(within(terms).getByText('Cambió de la versión 1.0 a la 1.1.')).toBeTruthy();
    expect(within(terms).getByText('Qué cambió')).toBeTruthy();
    expect(within(terms).getByText('Plazo de aviso de 30 días.')).toBeTruthy();
    const privacy = within(d).getByRole('region', { name: 'Política de privacidad' });
    expect(within(privacy).getByText(/Cambiaron los datos de tu academia/)).toBeTruthy();
    expect(within(privacy).queryByText('Qué cambió')).toBeNull();
    expect(within(d).getByText(/Contrato de encargo de tratamiento de datos: ya aceptado/));
    // Not dismissible: no working X, Escape does nothing.
    expect((within(d).getByRole('button', { name: 'Cerrar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.keyDown(d, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Pantalla')).toBeTruthy();

    expect(acceptButton(d).disabled).toBe(true);
    fireEvent.click(within(d).getByLabelText(/He leído y acepto: Términos/));
    expect(acceptButton(d).disabled).toBe(true);
    fireEvent.click(within(d).getByLabelText(/He leído y acepto: Política/));
    fireEvent.click(acceptButton(d));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      acceptances: [
        { documentId: 'terms', version: '1.1', contentHash: '1'.repeat(64) },
        { documentId: 'privacy', version: '1.0', contentHash: '3'.repeat(64) },
      ],
    });
  });

  it('"Revisar después" hides it until other texts are pending', async () => {
    renderGate(OWNER);
    const d = await dialog();
    fireEvent.click(within(d).getByRole('button', { name: 'Revisar después' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Pantalla')).toBeTruthy();
  });

  it('re-reads the documents when they changed meanwhile', async () => {
    let reads = 0;
    renderGate(OWNER, {
      preview: () => {
        reads += 1;
        return json(newVersion());
      },
      accept: () => problem(409, 'LEGAL_DOCUMENT_CHANGED'),
    });
    const d = await dialog();
    fireEvent.click(within(d).getByLabelText(/He leído y acepto: Términos/));
    fireEvent.click(within(d).getByLabelText(/He leído y acepto: Política/));
    fireEvent.click(acceptButton(d));
    await waitFor(() => expect(reads).toBe(2));
    expect(within(d).getByRole('alert')).toBeTruthy();
    expect(
      (within(d).getByLabelText(/He leído y acepto: Términos/) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it('sends the owner to "Mi plan" when the billing data are missing', async () => {
    renderGate(OWNER, { preview: () => problem(409, 'ACADEMY_PROFILE_REQUIRED') });
    const d = await screen.findByRole('dialog', { name: 'Documentos del servicio' });
    expect(within(d).getByText(/completa los datos de facturación y contrato/)).toBeTruthy();
    expect(within(d).getByRole('link', { name: 'Ir a Mi plan' }).getAttribute('href')).toBe(
      '/admin/mi-plan',
    );
    expect(within(d).queryByRole('button', { name: 'Aceptar documentos' })).toBeNull();
  });

  it('also opens over the suspended screen (deadline passed)', async () => {
    renderGate(OWNER, {
      status: subscriptionStatus({
        state: 'SUSPENDED',
        reason: 'LEGAL_ACCEPTANCE',
        legalPending: true,
        legalDeadline: '2026-11-01',
        accessUntil: '2026-11-01',
      }),
    });
    const d = await dialog();
    expect(within(d).getByText(/Venció el plazo para aceptarlos/)).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'El servicio está suspendido', hidden: true }),
    ).toBeTruthy();
  });

  it('never asks other roles, nor when nothing is pending', async () => {
    const calls = renderGate(me({ role: 'GENERAL_ADMIN', sites: [] }));
    expect(await screen.findByText('Pantalla')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === '/subscription/status')).toBe(true));
    expect(calls.some((c) => c.path === '/legal/preview')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    const ownerCalls = renderGate(OWNER, { status: subscriptionStatus() });
    expect(await screen.findByText('Pantalla')).toBeTruthy();
    await waitFor(() =>
      expect(ownerCalls.some((c) => c.path === '/subscription/status')).toBe(true),
    );
    expect(ownerCalls.some((c) => c.path === '/legal/preview')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
