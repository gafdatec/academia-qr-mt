import { SITE_HEADER } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN, type Session } from './support/fixtures.js';

/** UUID v7 with random tail (time part fixed: only the version nibble matters). */
const v7 = () => `0190f1d2-8a6b-7${crypto.randomUUID().slice(15)}`;

describe('Devices (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let http: ReturnType<typeof request>;
  let s1: string;
  let s2: string;
  const as: Record<string, Session> = {};

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    http = request(app.getHttpServer());
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    as.system = await login(app, (await fx.user('system', 'SYSTEM_ADMIN')).username);
    as.general = await login(app, (await fx.user('general', 'GENERAL_ADMIN')).username);
    as.site = await login(app, (await fx.user('site', 'SITE_ADMIN', { sites: [s1] })).username);
    as.other = await login(app, (await fx.user('other', 'SITE_ADMIN', { sites: [s2] })).username);
  });
  afterAll(async () => {
    await fx.cleanup();
    await app.close();
  });

  const register = (who: string, body: object) =>
    http
      .post('/api/v1/devices')
      .set('Origin', ORIGIN)
      .set('Cookie', as[who]?.cookie ?? '')
      .send(body);

  it('a SITE_ADMIN registers a device idempotently on their site', async () => {
    const id = v7();
    const first = await register('site', { id, label: 'Celular Miraflores' }).expect(200);
    expect(first.body).toMatchObject({
      id,
      label: 'Celular Miraflores',
      siteId: s1,
      revokedAt: null,
    });
    const again = await register('site', { id, label: 'Celular Miraflores 2' }).expect(200);
    expect(again.body.label).toBe('Celular Miraflores 2');
    expect(
      await fx.db.auditLog.count({ where: { entity: 'device', entityId: id, action: 'CREATE' } }),
    ).toBe(1);
  });

  it('rejects foreign sites, non-v7 ids and ids owned by another user', async () => {
    expect(
      (await register('site', { id: v7(), label: 'Equipo X', siteId: s2 }).expect(403)).body.code,
    ).toBe('SITE_FORBIDDEN');
    await register('site', { id: crypto.randomUUID(), label: 'Equipo X' }).expect(400);
    const id = v7();
    await register('site', { id, label: 'Mine' }).expect(200);
    expect((await register('other', { id, label: 'Steal' }).expect(409)).body.code).toBe(
      'DEVICE_CONFLICT',
    );
  });

  it('GENERAL_ADMIN lists all devices but cannot register or revoke', async () => {
    const list = await http
      .get('/api/v1/devices')
      .set('Cookie', as.general?.cookie ?? '')
      .expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(2);
    expect((await register('general', { id: v7(), label: 'Equipo X' }).expect(403)).body.code).toBe(
      'READ_ONLY_ROLE',
    );
  });

  it('a SITE_ADMIN only lists their own devices', async () => {
    await register('other', { id: v7(), label: 'Otro' }).expect(200);
    const res = await http
      .get('/api/v1/devices?pageSize=100')
      .set('Cookie', as.site?.cookie ?? '')
      .expect(200);
    expect(res.body.items.every((d: { siteId: string }) => d.siteId === s1)).toBe(true);
    expect(res.body.items.some((d: { label: string }) => d.label === 'Otro')).toBe(false);
  });

  it('only SYSTEM_ADMIN revokes; a revoked device cannot be re-registered', async () => {
    const id = v7();
    await register('site', { id, label: 'Perdido' }).expect(200);
    const denied = await http
      .post(`/api/v1/devices/${id}/revoke`)
      .set('Origin', ORIGIN)
      .set('Cookie', as.site?.cookie ?? '')
      .expect(403);
    expect(denied.body.code).toBe('FORBIDDEN');

    const revoke = () =>
      http
        .post(`/api/v1/devices/${id}/revoke`)
        .set('Origin', ORIGIN)
        .set('Cookie', as.system?.cookie ?? '');
    const res = await revoke().expect(200);
    expect(res.body.revokedAt).not.toBeNull();
    await revoke().expect(200); // idempotent
    expect(await fx.db.auditLog.count({ where: { entityId: id, action: 'DEVICE_REVOKED' } })).toBe(
      1,
    );
    expect((await register('site', { id, label: 'Perdido' }).expect(403)).body.code).toBe(
      'DEVICE_REVOKED',
    );

    await http
      .post(`/api/v1/devices/${v7()}/revoke`)
      .set('Origin', ORIGIN)
      .set('Cookie', as.system?.cookie ?? '')
      .expect(404);
  });

  it('the device site can come from the x-site-id header of a SYSTEM_ADMIN', async () => {
    const res = await register('system', { id: v7(), label: 'Admin' })
      .set(SITE_HEADER, s2)
      .expect(200);
    expect(res.body.siteId).toBe(s2);
  });
});
