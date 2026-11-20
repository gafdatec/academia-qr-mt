import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, asNew, cleanupPeople, newGuardian, studentPayload } from './support/people.js';

const SECRET = 'cron-secret-b16-e2e-0123456789abcdefghijkl';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

/** B16 · deleting a student removes the photo; maintenance retries leftovers. */
describe('B16 · photos of deleted students (e2e, local storage driver)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'alq-e2e-b16-'));
    app = await createTestApp({
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: dir,
      CRON_SECRET: SECRET,
    });
    fx = new Fixtures(app);
    api = new Api(app);
    const s1 = await fx.site(1);
    api.sessions.site = await login(
      app,
      (await fx.user('site', 'SITE_ADMIN', { sites: [s1] })).username,
    );
    api.sessions.sys = await login(app, (await fx.user('sys', 'SYSTEM_ADMIN')).username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  const withPhoto = async () => {
    const st = await api.createStudent(
      'site',
      studentPayload(fx.tag, { guardians: [asNew(newGuardian(fx.tag, { imageConsent: true }))] }),
    );
    const up = await api
      .call('site', 'put', `/students/${st.id}/photo`)
      .set('Content-Type', 'image/jpeg')
      .send(JPEG);
    expect(up.status).toBe(204);
    const key = String(await photoPath(st.id));
    expect(existsSync(fileOf(key))).toBe(true);
    return { id: st.id, key };
  };
  const photoPath = async (id: string) =>
    (await fx.db.student.findUniqueOrThrow({ where: { id }, select: { photoPath: true } }))
      .photoPath;
  const fileOf = (key: string) => join(dir, 'student-photos', key);
  const cron = () =>
    api.call('none', 'post', '/cron/maintenance').set('Authorization', `Bearer ${SECRET}`);

  it('deleting a student removes the object and the reference, audited; restore has no photo', async () => {
    const { id, key } = await withPhoto();
    expect((await api.call('site', 'delete', `/students/${id}`)).status).toBe(204);
    expect(await photoPath(id)).toBeNull();
    expect(existsSync(fileOf(key))).toBe(false);
    const logs = await fx.db.auditLog.findMany({
      where: { entity: 'student', entityId: id, action: { in: ['DELETE', 'UPDATE'] } },
      orderBy: { createdAt: 'desc' },
      select: { action: true, actorId: true, after: true },
    });
    expect(logs.find((l) => l.action === 'DELETE')?.after).toMatchObject({
      photo: 'scheduled for removal',
    });
    expect(logs.find((l) => l.action === 'UPDATE' && l.actorId === null)?.after).toEqual({
      photo: 'removed: student deleted',
    });
    const restored = await api.call('sys', 'post', `/students/${id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.hasPhoto).toBe(false);
  });

  it('a student without photo is deleted as before (no photo note in the audit)', async () => {
    const st = await api.createStudent('site', studentPayload(fx.tag));
    expect((await api.call('site', 'delete', `/students/${st.id}`)).status).toBe(204);
    const del = await fx.db.auditLog.findFirst({
      where: { entity: 'student', entityId: st.id, action: 'DELETE' },
      select: { after: true },
    });
    expect(del?.after).not.toHaveProperty('photo');
  });

  it('maintenance removes leftovers (pre-B16 rows, failed bucket calls) once', async () => {
    const live = await withPhoto();
    const { id, key } = await withPhoto();
    // A deleted student that still has a photo, as before B16 (marked right before the run so
    // a maintenance run of another e2e file does not get it first).
    await fx.db.student.update({ where: { id }, data: { deletedAt: new Date() } });
    const first = await cron();
    expect(first.status).toBe(200);
    expect(first.body.deletedStudentPhotosRemoved).toBeGreaterThanOrEqual(1);
    expect(await photoPath(id)).toBeNull();
    expect(existsSync(fileOf(key))).toBe(false);
    // Live students keep their photo.
    expect(await photoPath(live.id)).toBe(live.key);
    expect(existsSync(fileOf(live.key))).toBe(true);
    const second = await cron();
    expect(second.status).toBe(200);
    expect(typeof second.body.deletedStudentPhotosRemoved).toBe('number');
    expect(await photoPath(live.id)).toBe(live.key);
  });
});
