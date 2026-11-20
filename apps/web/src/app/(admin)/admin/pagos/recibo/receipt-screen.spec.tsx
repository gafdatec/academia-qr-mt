// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAYMENT_ID, payment } from '@/test/billing-fixtures';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { ReceiptScreen } from './receipt-screen';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const answer =
  (p = payment()) =>
  (call: ApiCall) =>
    call.path === `/payments/${PAYMENT_ID}` ? json(p) : problem(404, 'NOT_FOUND');

beforeEach(() => {
  nav.search = `id=${PAYMENT_ID}`;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ReceiptScreen (F8)', () => {
  it('prints the receipt: number, site, lines, method; the internal note only on screen', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderAdmin(SITE_ADMIN, <ReceiptScreen />, answer());
    const receipt = await screen.findByRole('article', { name: 'Recibo LIM-01-000123' });
    expect(receipt.classList.contains('print-receipt')).toBe(true);
    expect(receipt.textContent).toContain('Recibo de pago N.º LIM-01-000123');
    expect(receipt.textContent).toContain('Local LIM-01 · Lima Centro');
    expect(receipt.textContent).toContain('Mensualidad 15/10 al 14/11');
    expect(receipt.textContent).toContain('Yape · Op. 00981234');
    expect(receipt.textContent).toContain('No es un comprobante electrónico SUNAT');
    expect(receipt.textContent).not.toContain('Pagó la mamá');
    expect(screen.getByText(/Pagó la mamá/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Imprimir/ }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('marks a voided payment and an offline one', async () => {
    renderAdmin(
      SITE_ADMIN,
      <ReceiptScreen />,
      answer(
        payment({
          status: 'VOIDED',
          voidedAt: '2026-11-09T16:00:00.000Z',
          voidReason: 'Yape rechazado',
          capturedOffline: true,
          provisionalNumber: 'P-7F3A-0004',
        }),
      ),
    );
    expect(await screen.findByText(/Anulado el/)).toBeTruthy();
    expect(screen.getByText('Yape rechazado')).toBeTruthy();
    expect(screen.getByText(/Registrado sin conexión como P-7F3A-0004/)).toBeTruthy();
  });

  it('never calls the API with an invalid id; 404 → not found', async () => {
    nav.search = 'id=../../users';
    const calls = renderAdmin(SITE_ADMIN, <ReceiptScreen />, answer());
    expect(await screen.findByText(/No encontramos este pago/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    cleanup();
    nav.search = `id=${PAYMENT_ID}`;
    renderAdmin(SITE_ADMIN, <ReceiptScreen />, () => problem(404, 'NOT_FOUND'));
    expect(await screen.findByText(/No encontramos este pago/)).toBeTruthy();
  });
});
