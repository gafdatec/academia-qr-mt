// @vitest-environment happy-dom
import type { EmailOutboxItemDto, EmailStatsDto, MeResponse } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { canRetryEmail, emailOutboxPath } from '@/lib/email-outbox/email-outbox-api';
import { type ApiCall, fakeApi, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, site } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { EmailOutboxScreen } from './email-outbox-screen';

const STATS: EmailStatsDto = {
  today: '2026-11-11',
  sentToday: 37,
  sentThisMonth: 412,
  monthlyQuota: null as number | null,
  pending: 2,
  failed: 1,
  enabledTemplates: ['ATTENDANCE_CONFIRMATION', 'PASSWORD_RESET'],
  provider: 'log',
};

const email = (over: Partial<EmailOutboxItemDto> = {}): EmailOutboxItemDto => ({
  id: '0190a000-0000-7000-8000-0000000000e9',
  template: 'ATTENDANCE_CONFIRMATION',
  status: 'FAILED',
  toEmail: 'ro***@gmail.com',
  subject: 'Asistencia de Mateo – Lima Centro',
  attempts: 5,
  maxAttempts: 5,
  lastError: 'HTTP 429: rate limit',
  siteId: SITE_A_ID,
  relatedEntity: 'attendance',
  relatedId: null,
  nextAttemptAt: '2026-11-11T15:00:00.000Z',
  sentAt: null,
  createdAt: '2026-11-11T14:00:00.000Z',
  ...over,
});

const FAILED = email();
const RESET = email({
  id: '0190a000-0000-7000-8000-0000000000ea',
  template: 'PASSWORD_RESET',
  subject: 'Restablecer contraseña',
});
const RECEIPT = email({
  id: '0190a000-0000-7000-8000-0000000000eb',
  template: 'PAYMENT_RECEIPT',
  subject: 'Recibo LIM-01-000123',
});
const SENT = email({
  id: '0190a000-0000-7000-8000-0000000000ec',
  status: 'SENT',
  attempts: 1,
  lastError: null,
  sentAt: '2026-11-11T14:00:05.000Z',
  subject: 'Asistencia de Lucía',
});

function api(call: ApiCall): Response {
  const path = call.path.split('?')[0];
  if (path === '/email-outbox/stats') return json(STATS);
  if (path === '/email-outbox') return json(page([FAILED, RESET, RECEIPT, SENT], 4));
  if (path === `/email-outbox/${FAILED.id}/retry` && call.method === 'POST') {
    return json({ ...FAILED, status: 'PENDING', attempts: 0, lastError: null });
  }
  if (path?.startsWith('/sites')) return json(page([site()]));
  return problem(404, 'NOT_FOUND');
}

function renderScreen(user: MeResponse) {
  const calls = fakeApi(api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <EmailOutboxScreen />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('emailOutboxPath and canRetryEmail', () => {
  it('sends only the chosen filters and never the site header', () => {
    expect(
      emailOutboxPath({ status: 'ALL', template: 'ALL', siteId: null, from: '', to: '', page: 1 }),
    ).toBe('/email-outbox?page=1&pageSize=25');
    expect(
      emailOutboxPath({
        status: 'FAILED',
        template: 'PAYMENT_RECEIPT',
        siteId: SITE_A_ID,
        from: '2026-11-01',
        to: '2026-11-11',
        page: 2,
      }),
    ).toBe(
      `/email-outbox?page=2&pageSize=25&status=FAILED&template=PAYMENT_RECEIPT&siteId=${SITE_A_ID}&from=2026-11-01&to=2026-11-11`,
    );
  });

  it('retries only failed emails of enabled templates, never password resets', () => {
    const enabled = STATS.enabledTemplates;
    expect(canRetryEmail(FAILED, enabled)).toBe(true);
    expect(canRetryEmail(RESET, enabled)).toBe(false);
    expect(canRetryEmail(RECEIPT, enabled)).toBe(false);
    expect(canRetryEmail(SENT, enabled)).toBe(false);
    expect(canRetryEmail(FAILED, undefined)).toBe(false);
  });
});

describe('EmailOutboxScreen', () => {
  it('is for the system admin only (no request for the others)', () => {
    for (const role of ['SITE_ADMIN', 'GENERAL_ADMIN'] as const) {
      const calls = renderScreen(me({ role }));
      expect(screen.getByText('Sin acceso')).toBeTruthy();
      expect(calls).toHaveLength(0);
      cleanup();
    }
  });

  it('shows the sends of today and the month, the provider and the masked list', async () => {
    const calls = renderScreen(me());
    expect(await screen.findByText('Enviados hoy')).toBeTruthy();
    const summary = screen.getByRole('region', { name: 'Resumen de correos' });
    expect(within(summary).getByText('37')).toBeTruthy();
    expect(within(summary).getByText('412')).toBeTruthy();
    expect(within(summary).getByText(/Registro local/)).toBeTruthy();
    expect(within(summary).getByText('Asistencia, Restablecer contraseña')).toBeTruthy();
    expect(await screen.findByText('Asistencia de Mateo – Lima Centro')).toBeTruthy();
    expect(screen.getAllByText('ro***@gmail.com').length).toBe(4);
    expect(screen.getAllByText('Lima Centro', { exact: false }).length).toBeGreaterThan(0);
    // Only the failed attendance email offers a retry.
    expect(screen.getAllByRole('button', { name: 'Reintentar' })).toHaveLength(1);
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });

  it('retries after confirming and filters the failed ones', async () => {
    const calls = renderScreen(me());
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/auditoría/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/volvió a la cola de envío/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe(`/email-outbox/${FAILED.id}/retry`);
    fireEvent.click(screen.getByRole('button', { name: 'Ver fallidos' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/email-outbox?page=1&pageSize=25&status=FAILED')).toBe(
        true,
      ),
    );
  });
});
