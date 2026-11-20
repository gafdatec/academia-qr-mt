import type { MeResponse } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: vi.fn(), useRouter: vi.fn() }));
const { gateRedirect } = await import('./auth-gate');

const me = (over: Partial<MeResponse> = {}): MeResponse => ({
  id: '0190a000-0000-7000-8000-000000000001',
  username: 'admin@alq.test',
  role: 'SITE_ADMIN',
  firstName: 'Ana',
  lastName: 'Pérez',
  email: 'admin@alq.test',
  mustChangePassword: false,
  sites: [],
  ...over,
});

describe('gateRedirect', () => {
  it('sends anonymous users to the login page, remembering where they were', () => {
    expect(gateRedirect(null, 'admin', '/admin/alumnos')).toBe('/ingresar?next=%2Fadmin%2Falumnos');
    expect(gateRedirect(null, 'password-change', '/cambiar-contrasena')).toBe('/ingresar');
  });

  it('forces the password change before any area', () => {
    expect(gateRedirect(me({ mustChangePassword: true }), 'admin', '/admin')).toBe(
      '/cambiar-contrasena?next=%2Fadmin',
    );
    expect(gateRedirect(me({ mustChangePassword: true }), 'password-change', '/x')).toBeNull();
  });

  it('moves users to their own area', () => {
    expect(gateRedirect(me({ role: 'GUARDIAN' }), 'admin', '/admin')).toBe('/portal');
    expect(gateRedirect(me({ role: 'GENERAL_ADMIN' }), 'portal', '/portal')).toBe('/admin');
    expect(gateRedirect(me(), 'admin', '/admin')).toBeNull();
    expect(gateRedirect(me({ role: 'STUDENT' }), 'portal', '/portal')).toBeNull();
  });
});
