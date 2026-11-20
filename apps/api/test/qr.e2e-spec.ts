import { parseQrPayload, verifyQrSignature } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { qrOf } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  cleanupPeople,
  familyLogin,
  type StudentBody,
  studentPayload,
} from './support/people.js';

describe('QR codes: read, verify, rotate (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let child: StudentBody;
  let stranger: StudentBody;
  let publicKey: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    const [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
    child = await api.createStudent('site', studentPayload(fx.tag));
    stranger = await api.createStudent('site', studentPayload(fx.tag));
    const g = child.guardians[0]?.guardianId ?? '';
    api.sessions.guardian = (await familyLogin(fx, app, login, 'guardian', g, 'guardian')).session;
    api.sessions.student = (
      await familyLogin(fx, app, login, 'student', child.id, 'student')
    ).session;
    publicKey = (await api.call('site', 'get', '/qr/public-key')).body.publicKey;
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('GET /qr/public-key: signed-in users only, raw Ed25519 key', async () => {
    const res = await api.call('guardian', 'get', '/qr/public-key');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ algorithm: 'Ed25519' });
    expect(res.body.publicKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const anon = await request(app.getHttpServer()).get('/api/v1/qr/public-key');
    expect(anon.status).toBe(401);
  });

  it('staff get a signed payload + SVG, no-store; the signature verifies offline', async () => {
    const res = await api.call('site', 'get', `/students/${child.id}/qr`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ studentId: child.id, qrVersion: 1, rotatedAt: null });
    expect(res.body.svg.startsWith('<svg')).toBe(true);
    const parsed = parseQrPayload(res.body.payload);
    expect(parsed?.studentId).toBe(child.id);
    if (!parsed) throw new Error('parse failed');
    expect(await verifyQrSignature(parsed, publicKey)).toBe(true);
    // The QR carries no personal data.
    expect(res.body.payload).not.toContain(child.documentNumber);
  });

  it('families: own child / self only; other sites 404; GENERAL_ADMIN reads', async () => {
    const own = await qrOf(api, 'site', child.id);
    expect(await qrOf(api, 'guardian', child.id)).toBe(own);
    expect(await qrOf(api, 'student', child.id)).toBe(own);
    expect(await qrOf(api, 'general', child.id)).toBe(own);
    for (const who of ['guardian', 'student', 'other']) {
      const res = await api.call(who, 'get', `/students/${stranger.id}/qr`);
      expect(res.status, who).toBe(404);
    }
    expect((await api.call('other', 'get', `/students/${child.id}/qr`)).status).toBe(404);
  });

  it('rotate: managers only, version + 1, new payload, audited with the reason', async () => {
    const before = await qrOf(api, 'site', stranger.id);
    const path = `/students/${stranger.id}/qr/rotate`;
    expect((await api.call('guardian', 'post', path).send({})).status).toBe(403);
    expect((await api.call('student', 'post', path).send({})).status).toBe(403);
    const ro = await api.call('general', 'post', path).send({});
    expect([ro.status, ro.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    expect((await api.call('other', 'post', path).send({})).status).toBe(404);
    expect((await api.call('site', 'post', path).send({ qrVersion: 9 })).status).toBe(400);

    const res = await api.call('site', 'post', path).send({ reason: 'Celular perdido' });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.qrVersion).toBe(2);
    expect(res.body.rotatedAt).not.toBeNull();
    expect(res.body.payload).not.toBe(before);
    expect(await qrOf(api, 'site', stranger.id)).toBe(res.body.payload);
    const audit = await fx.db.auditLog.findFirst({
      where: { action: 'QR_ROTATED', entityId: stranger.id },
      select: { before: true, after: true, entity: true },
    });
    expect(audit).toMatchObject({
      entity: 'student',
      before: { qrVersion: 1 },
      after: { qrVersion: 2, reason: 'Celular perdido' },
    });
  });

  it('deleted students have no QR', async () => {
    const gone = await api.createStudent('site', studentPayload(fx.tag));
    expect((await api.call('site', 'delete', `/students/${gone.id}`)).status).toBe(204);
    expect((await api.call('site', 'get', `/students/${gone.id}/qr`)).status).toBe(404);
    expect((await api.call('site', 'post', `/students/${gone.id}/qr/rotate`).send({})).status).toBe(
      404,
    );
  });
});
