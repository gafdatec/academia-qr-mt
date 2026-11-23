import type { UserRole } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, adminNavFor, isNavItemActive } from './admin-nav';

const ids = (role: UserRole) => adminNavFor(role).flatMap((s) => s.items.map((i) => i.id));

describe('adminNavFor', () => {
  it('gives the system admin every entry', () => {
    expect(ids('SYSTEM_ADMIN')).toEqual(ADMIN_NAV.flatMap((s) => s.items.map((i) => i.id)));
  });

  it('keeps the general admin read-only: no scanner, no users', () => {
    const general = ids('GENERAL_ADMIN');
    expect(general).not.toContain('scanner');
    expect(general).not.toContain('users');
    expect(general).toContain('audit');
    expect(general).toContain('billing');
  });

  it('gives the site admin the scanner but no users nor audit', () => {
    const site = ids('SITE_ADMIN');
    expect(site).toContain('scanner');
    expect(site).toContain('sites');
    expect(site).not.toContain('users');
    expect(site).not.toContain('audit');
  });

  it('gives families nothing of the admin area', () => {
    expect(ids('GUARDIAN')).not.toContain('dashboard');
    expect(ids('STUDENT')).not.toContain('dashboard');
  });

  it('opens every screen: no entry is "Pronto" any more (F11 opened reports and audit)', () => {
    for (const item of ADMIN_NAV.flatMap((s) => s.items)) {
      expect(item.pendingTask, item.id).toBeUndefined();
    }
  });

  it('links reports to all staff and the audit log to system and general admins (F11)', () => {
    const all = ADMIN_NAV.flatMap((s) => s.items);
    expect(all.find((i) => i.id === 'reports')?.href).toBe('/admin/reportes');
    expect(all.find((i) => i.id === 'audit')?.href).toBe('/admin/auditoria');
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(ids(role)).toContain('reports');
    }
    expect(ids('SYSTEM_ADMIN')).toContain('audit');
    expect(ids('GENERAL_ADMIN')).toContain('audit');
  });

  it('shows the email support view only to the system admin (F10, notifications.manage)', () => {
    expect(ids('SYSTEM_ADMIN')).toContain('emails');
    for (const role of ['GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(ids(role)).not.toContain('emails');
    }
    const item = ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === 'emails');
    expect(item?.href).toBe('/admin/correos');
    expect(item?.pendingTask).toBeUndefined();
  });

  it('links "Mi plan" for every staff role and never for families (F22)', () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(ids(role)).toContain('my-plan');
    }
    expect(ids('GUARDIAN')).not.toContain('my-plan');
    const item = ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === 'my-plan');
    expect(item?.href).toBe('/admin/mi-plan');
    expect(isNavItemActive('/admin/mi-plan', '/admin/mi-plan')).toBe(true);
  });

  it('lists the data about to be anonymized for system and general admins (F24)', () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN'] as const) {
      expect(ids(role)).toContain('retention');
    }
    for (const role of ['SITE_ADMIN', 'GUARDIAN', 'STUDENT'] as const) {
      expect(ids(role)).not.toContain('retention');
    }
    const item = ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === 'retention');
    expect(item?.href).toBe('/admin/datos-por-anonimizar');
    expect(item?.label).toBe('Datos por anonimizar');
  });

  it('opens the bulk load only to the system admin (F17, permission imports)', () => {
    expect(ids('SYSTEM_ADMIN')).toContain('imports');
    for (const role of ['GENERAL_ADMIN', 'SITE_ADMIN', 'GUARDIAN', 'STUDENT'] as const) {
      expect(ids(role)).not.toContain('imports');
    }
    const item = ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === 'imports');
    expect(item?.href).toBe('/admin/carga-masiva');
    expect(item?.label).toBe('Carga masiva');
  });

  it('shows billing to all staff and class cancellations with attendance read (F8)', () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(ids(role)).toEqual(expect.arrayContaining(['billing', 'cancellations']));
    }
    expect(ADMIN_NAV.flatMap((s) => s.items).find((i) => i.id === 'cancellations')?.href).toBe(
      '/admin/clases-canceladas',
    );
  });

  it('shows the sync tray only to roles that take attendance; devices to all staff', () => {
    expect(ids('SITE_ADMIN')).toEqual(expect.arrayContaining(['sync', 'devices']));
    expect(ids('GENERAL_ADMIN')).not.toContain('sync');
    expect(ids('GENERAL_ADMIN')).toContain('devices');
  });

  it('shows groups and fee plans to all staff (same groups.read permission as the API)', () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      expect(ids(role)).toEqual(expect.arrayContaining(['groups', 'fee-plans']));
    }
  });

  it('keeps the menu entry active on a record page', () => {
    expect(isNavItemActive('/admin/alumnos/ficha', '/admin/alumnos')).toBe(true);
    expect(isNavItemActive('/admin/apoderados/ficha/', '/admin/apoderados')).toBe(true);
    expect(isNavItemActive('/admin/alumnos/ficha', '/admin/apoderados')).toBe(false);
    expect(isNavItemActive('/admin/grupos/ficha', '/admin/grupos')).toBe(true);
  });

  it('uses unique ids and Spanish /admin URLs', () => {
    const all = ADMIN_NAV.flatMap((s) => s.items);
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    for (const item of all) expect(item.href).toMatch(/^\/admin(\/[a-z-]+)?$/);
  });
});

describe('isNavItemActive', () => {
  it('matches the dashboard only on /admin', () => {
    expect(isNavItemActive('/admin', '/admin')).toBe(true);
    expect(isNavItemActive('/admin/', '/admin')).toBe(true);
    expect(isNavItemActive('/admin/notificaciones', '/admin')).toBe(false);
  });

  it('matches sub-pages but not look-alike prefixes', () => {
    expect(isNavItemActive('/admin/alumnos/123', '/admin/alumnos')).toBe(true);
    expect(isNavItemActive('/admin/alumnos-x', '/admin/alumnos')).toBe(false);
  });
});
