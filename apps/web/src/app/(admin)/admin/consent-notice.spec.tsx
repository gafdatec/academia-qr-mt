// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { guardian, me, SITE_A_ID } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { ConsentNotice } from './consent-notice';

const PENDING = guardian({ dataConsentAt: null });

function api(total: number) {
  return (call: ApiCall): Response =>
    call.path.startsWith('/guardians?') ? json(page([PENDING], total)) : problem(404, 'NOT_FOUND');
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F17 · dashboard notice of guardians without the data consent', () => {
  it('counts them for the active site and links to the filtered list', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <ConsentNotice />, api(4));
    expect(
      await screen.findByText(/4 apoderados no tienen registrada la autorización de datos/),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Revisar en Apoderados' }).getAttribute('href')).toBe(
      '/admin/apoderados?autorizacion=pendiente',
    );
    expect(calls[0]?.path).toBe('/guardians?page=1&pageSize=1&consent=pending');
    expect(calls[0]?.headers['x-site-id']).toBe(SITE_A_ID);
  });

  it('singular for one; hidden with none', async () => {
    renderAdmin(me(), <ConsentNotice />, api(1));
    expect(await screen.findByText(/1 apoderado no tiene registrada/)).toBeTruthy();
    cleanup();
    renderAdmin(me(), <ConsentNotice />, () => json(page([], 0)));
    await settle();
    expect(screen.queryByRole('region', { name: /sin autorización/ })).toBeNull();
  });

  it('is not shown (nor asked) to the read-only general admin', async () => {
    const calls = renderAdmin(me({ role: 'GENERAL_ADMIN' }), <ConsentNotice />, api(4));
    await settle();
    expect(calls).toHaveLength(0);
    expect(screen.queryByText(/autorización de datos/)).toBeNull();
  });
});
