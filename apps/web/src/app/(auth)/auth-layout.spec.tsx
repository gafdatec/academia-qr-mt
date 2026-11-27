// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import AuthLayout from './layout';

afterEach(cleanup);

describe('AuthLayout (F23)', () => {
  it('links the public terms and privacy policy under every account screen', () => {
    render(
      <AuthLayout>
        <h1>Ingresa a tu cuenta</h1>
      </AuthLayout>,
    );
    const legal = within(screen.getByRole('navigation', { name: 'Documentos legales' }));
    expect(legal.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Términos y condiciones', '/legal/terminos'],
      ['Política de privacidad', '/legal/privacidad'],
    ]);
    // Never the DPA: it carries the owner's document (B17).
    expect(screen.queryByText(/encargo/i)).toBeNull();
  });
});

describe('AuthLayout (F31)', () => {
  it('uses a brand-color panel (no club stripes) that is decorative for screen readers', () => {
    render(
      <AuthLayout>
        <h1>Ingresa a tu cuenta</h1>
      </AuthLayout>,
    );
    const panel = screen.getByTestId('auth-panel');
    expect(panel.getAttribute('aria-hidden')).toBe('true');
    expect(panel.className).not.toContain('bg-stripes');
    expect(panel.className).toContain('bg-brand-900');
    // The form stays outside the decorative panel.
    expect(panel.contains(screen.getByRole('heading', { name: 'Ingresa a tu cuenta' }))).toBe(
      false,
    );
  });
});
