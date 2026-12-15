import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  asNew,
  cleanupPeople,
  familyLogin,
  newGuardian,
  type StudentBody,
  studentPayload,
} from './support/people.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(100, 1),
]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

describe('Student photos (e2e, local storage driver)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let dir: string;
  let s1: string;
  let s2: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'alq-e2e-photos-'));
    app = await createTestApp({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: dir });
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    api.sessions.site = await login(
      app,
      (await fx.user('site', 'SITE_ADMIN', { sites: [s1] })).username,
    );
    api.sessions.other = await login(
      app,
      (await fx.user('other', 'SITE_ADMIN', { sites: [s2] })).username,
    );
    api.sessions.general = await login(app, (await fx.user('general', 'GENERAL_ADMIN')).username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  const tag = () => fx.tag;
  const withConsent = () =>
    api.createStudent(
      'site',
      studentPayload(tag(), { guardians: [asNew(newGuardian(tag(), { imageConsent: true }))] }),
    );
  const upload = (who: string, id: string, body: Buffer, type: string) =>
    api.call(who, 'put', `/students/${id}/photo`).set('Content-Type', type).send(body);
  const photoPath = async (id: string) =>
    (await fx.db.student.findUniqueOrThrow({ where: { id }, select: { photoPath: true } }))
      .photoPath;
  const fileOf = (key: string) => join(dir, 'student-photos', key);
  const fetchSigned = (url: string) => request(app.getHttpServer()).get(new URL(url).pathname);

  it('no image consent from any guardian: 409 CONSENT_REQUIRED and nothing stored', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const res = await upload('site', st.id, JPEG, 'image/jpeg');
    expect([res.status, res.body.code]).toEqual([409, 'CONSENT_REQUIRED']);
    expect(existsSync(join(dir, 'student-photos', 'students', st.id))).toBe(false);
  });

  it('upload → signed URL → bytes; the key never leaves the API', async () => {
    const st = await withConsent();
    expect((await upload('site', st.id, JPEG, 'image/jpeg')).status).toBe(204);
    const key = await photoPath(st.id);
    expect(key).toMatch(
      new RegExp(`^academies/[0-9a-f-]{36}/students/${st.id}/[0-9a-f-]{36}\\.jpg$`),
    );
    const dto = await api.call('site', 'get', `/students/${st.id}`);
    expect(dto.body.hasPhoto).toBe(true);
    expect(JSON.stringify(dto.body)).not.toContain(String(key));
    const signed = await api.call('site', 'get', `/students/${st.id}/photo-url`);
    expect(signed.status).toBe(200);
    expect(signed.headers['cache-control']).toContain('no-store');
    expect(signed.body.url).not.toContain(String(key));
    const img = await fetchSigned(signed.body.url).buffer(true);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(img.body as Buffer, JPEG)).toBe(0);
  });

  it('signed URLs cannot be tampered with', async () => {
    const st = await withConsent();
    await upload('site', st.id, PNG, 'image/png');
    const { url } = (await api.call('site', 'get', `/students/${st.id}/photo-url`)).body as {
      url: string;
    };
    const token = url.split('/').pop() ?? '';
    const [payload, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ k: `students/${st.id}/x.png`, e: 9e15 })).toString(
      'base64url',
    );
    for (const bad of [`${forged}.${mac}`, `${payload}.${mac?.slice(1)}`, 'garbage']) {
      expect((await request(app.getHttpServer()).get(`/api/v1/storage/local/${bad}`)).status).toBe(
        404,
      );
    }
  });

  it('the declared type must match the real bytes; svg/text refused; > 1 MB refused', async () => {
    const st = await withConsent();
    const lie = await upload('site', st.id, PNG, 'image/jpeg');
    expect([lie.status, lie.body.code]).toEqual([400, 'INVALID_IMAGE']);
    const svg = await upload('site', st.id, SVG, 'image/png');
    expect([svg.status, svg.body.code]).toEqual([400, 'INVALID_IMAGE']);
    const text = await upload('site', st.id, Buffer.from('hello'), 'text/plain');
    expect([text.status, text.body.code]).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
    const gif = await upload('site', st.id, Buffer.from('GIF89a'), 'image/gif');
    expect(gif.status).toBe(415);
    const big = await upload(
      'site',
      st.id,
      Buffer.concat([JPEG, Buffer.alloc(1_000_001)]),
      'image/jpeg',
    );
    expect([big.status, big.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(await photoPath(st.id)).toBeNull();
  });

  it('replacing a photo deletes the previous object; DELETE removes it', async () => {
    const st = await withConsent();
    await upload('site', st.id, JPEG, 'image/jpeg');
    const first = String(await photoPath(st.id));
    expect((await upload('site', st.id, PNG, 'image/png')).status).toBe(204);
    const second = String(await photoPath(st.id));
    expect(second).toMatch(/\.png$/);
    expect(existsSync(fileOf(first))).toBe(false);
    expect(existsSync(fileOf(second))).toBe(true);
    expect((await api.call('site', 'delete', `/students/${st.id}/photo`)).status).toBe(204);
    expect(existsSync(fileOf(second))).toBe(false);
    expect((await api.call('site', 'get', `/students/${st.id}/photo-url`)).status).toBe(404);
    expect((await api.call('site', 'delete', `/students/${st.id}/photo`)).status).toBe(404);
  });

  it('who may see or change the photo: scope, families, read-only staff', async () => {
    const st = await withConsent();
    await upload('site', st.id, JPEG, 'image/jpeg');
    expect((await api.call('other', 'get', `/students/${st.id}/photo-url`)).status).toBe(404);
    expect((await upload('other', st.id, JPEG, 'image/jpeg')).status).toBe(404);
    expect((await api.call('general', 'get', `/students/${st.id}/photo-url`)).status).toBe(200);
    expect((await upload('general', st.id, JPEG, 'image/jpeg')).body.code).toBe('READ_ONLY_ROLE');
    const g = await familyLogin(
      fx,
      app,
      login,
      'guardian',
      st.guardians[0]?.guardianId ?? '',
      'photo-g',
    );
    api.sessions.g = g.session;
    expect((await api.call('g', 'get', `/students/${st.id}/photo-url`)).status).toBe(200);
    expect((await upload('g', st.id, JPEG, 'image/jpeg')).status).toBe(403);
  });

  it('withdrawing the last image consent removes the photo (Ley 29733), audited', async () => {
    const st = await withConsent();
    await upload('site', st.id, JPEG, 'image/jpeg');
    const key = String(await photoPath(st.id));
    const gid = st.guardians[0]?.guardianId ?? '';
    api.sessions.g2 = (await familyLogin(fx, app, login, 'guardian', gid, 'consent-g')).session;
    const res = await api.call('g2', 'patch', '/guardians/me').send({ imageConsent: false });
    expect(res.status).toBe(200);
    expect(res.body.imageConsentAt).toBeNull();
    expect(await photoPath(st.id)).toBeNull();
    expect(existsSync(fileOf(key))).toBe(false);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'student', entityId: st.id, action: 'UPDATE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject({ photo: null, reason: 'image consent withdrawn' });
  });

  it('a photo survives while another guardian keeps the consent; unlinking that one drops it', async () => {
    const st = await api.createStudent(
      'site',
      studentPayload(tag(), {
        guardians: [
          asNew(newGuardian(tag())),
          asNew(newGuardian(tag(), { imageConsent: true }), { relationship: 'FATHER' }),
        ],
      }),
    );
    await upload('site', st.id, JPEG, 'image/jpeg');
    const consenting = (st as StudentBody).guardians.find((g) => g.imageConsent)?.guardianId;
    const other = (st as StudentBody).guardians.find((g) => !g.imageConsent)?.guardianId;
    expect(
      (await api.call('site', 'patch', `/guardians/${other}`).send({ imageConsent: false })).status,
    ).toBe(200);
    expect(await photoPath(st.id)).not.toBeNull();
    expect(
      (await api.call('site', 'delete', `/students/${st.id}/guardians/${consenting}`)).status,
    ).toBe(204);
    expect(await photoPath(st.id)).toBeNull();
  });
});
