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
