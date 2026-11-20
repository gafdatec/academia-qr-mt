import { describe, expect, it } from 'vitest';
import {
  areaForRole,
  homeForRole,
  loginPathFor,
  postLoginPath,
  ROUTES,
  safeNextPath,
} from './routes';

describe('areaForRole / homeForRole', () => {
  it('sends staff to /admin and families to /portal', () => {
    expect(homeForRole('SYSTEM_ADMIN')).toBe('/admin');
    expect(homeForRole('GENERAL_ADMIN')).toBe('/admin');
    expect(homeForRole('SITE_ADMIN')).toBe('/admin');
    expect(homeForRole('GUARDIAN')).toBe('/portal');
    expect(areaForRole('STUDENT')).toBe('portal');
  });
});

describe('safeNextPath (open-redirect guard)', () => {
  it('keeps same-area relative paths with query and hash', () => {
    expect(safeNextPath('/admin/alumnos?page=2#x', 'SITE_ADMIN')).toBe('/admin/alumnos?page=2#x');
    expect(safeNextPath('/admin', 'SYSTEM_ADMIN')).toBe('/admin');
    expect(safeNextPath('/portal/hijos', 'GUARDIAN')).toBe('/portal/hijos');
  });

  it.each([
    null,
    '',
    'admin',
    'https://evil.example/admin',
    '//evil.example/admin',
    '/\\evil.example/admin',
    '/admin\\..\\x',
    '/admin\n/x',
    ' /admin',
    'javascript:alert(1)',
    '/administrator',
    '/ingresar',
    `/admin/${'a'.repeat(600)}`,
  ])('rejects %j', (value) => {
    expect(safeNextPath(value, 'SYSTEM_ADMIN')).toBeNull();
  });

  it.each([
    ['fullwidth solidus U+FF0F', '/\uFF0Fevil.example/admin'],
    ['fullwidth solidus inside the area', '/admin/\uFF0F\uFF0Fevil.example'],
    ['division slash U+2215', '/\u2215evil.example'],
    ['fraction slash U+2044', '/\u2044\u2044evil.example'],
    ['fullwidth reverse solidus U+FF3C', '/\uFF3Cevil.example'],
    ['fullwidth dots to leave the area', '/admin/\uFF0E\uFF0E/portal'],
    ['ideographic full stop U+3002', '/admin/\u3002\u3002/x'],
    ['non-breaking space', '/admin\u00A0/x'],
    ['line separator U+2028', '/admin\u2028/x'],
    ['zero-width space', '/admin/\u200Bx'],
    ['right-to-left override', '/admin/\u202Ex'],
    ['accented letter', '/admin/configuraci\u00F3n'],
  ])('rejects homoglyphs and invisible characters: %s', (_name, value) => {
    expect(safeNextPath(value, 'SYSTEM_ADMIN')).toBeNull();
  });

  it('keeps percent-encoded non-ASCII paths of the own area', () => {
    expect(safeNextPath('/admin/configuraci%C3%B3n', 'SYSTEM_ADMIN')).toBe(
      '/admin/configuraci%C3%B3n',
    );
    expect(safeNextPath('/admin/%EF%BC%8F', 'SYSTEM_ADMIN')).toBe('/admin/%EF%BC%8F');
  });

  it.each([
    '/%EF%BC%8Fevil.com',
    '/%252F%252Fevil.com',
    '/%2F%2Fevil.com',
    '/%5C%5Cevil.com',
    '/admin%2F..%2F..%2Fportal',
    '/%2e%2e/admin',
  ])('double/encoded tricks never leave the own area or the origin: %s', (value) => {
    const result = safeNextPath(value, 'SYSTEM_ADMIN');
    if (result === null) return;
    expect(result === '/admin' || result.startsWith('/admin/')).toBe(true);
    expect(new URL(result, 'https://alq.example').origin).toBe('https://alq.example');
  });

  it('keeps double-encoded slashes inside the own area as an inert path', () => {
    const result = safeNextPath('/admin/%252F%252Fevil.com', 'SYSTEM_ADMIN');
    expect(result).toBe('/admin/%252F%252Fevil.com');
    expect(new URL(result ?? '', 'https://alq.example').host).toBe('alq.example');
    expect(safeNextPath('/%252Fadmin', 'SYSTEM_ADMIN')).toBeNull();
  });

  it('rejects paths of the other area', () => {
    expect(safeNextPath('/admin', 'GUARDIAN')).toBeNull();
    expect(safeNextPath('/portal', 'SITE_ADMIN')).toBeNull();
  });

  it('normalizes dot segments before checking the area', () => {
    expect(safeNextPath('/admin/../portal', 'SITE_ADMIN')).toBeNull();
    expect(safeNextPath('/portal/../admin/x', 'SITE_ADMIN')).toBe('/admin/x');
  });
});

describe('postLoginPath', () => {
  it('uses next when valid, otherwise the role home', () => {
    expect(postLoginPath({ role: 'SITE_ADMIN', mustChangePassword: false }, '/admin/x')).toBe(
      '/admin/x',
    );
    expect(postLoginPath({ role: 'GUARDIAN', mustChangePassword: false }, '/admin/x')).toBe(
      '/portal',
    );
  });

  it('goes through the password change first when required', () => {
    expect(postLoginPath({ role: 'SYSTEM_ADMIN', mustChangePassword: true }, null)).toBe(
      `${ROUTES.changePassword}?next=%2Fadmin`,
    );
  });
});

describe('loginPathFor', () => {
  it('remembers protected paths only', () => {
    expect(loginPathFor('/admin/alumnos')).toBe('/ingresar?next=%2Fadmin%2Falumnos');
    expect(loginPathFor('/cambiar-contrasena')).toBe('/ingresar');
  });
});
