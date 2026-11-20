import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  asExisting,
  asNew,
  cleanupPeople,
  newGuardian,
  type StudentBody,
  studentPayload,
} from './support/people.js';

describe('Student guardian links (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s3: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s3] = [await fx.site(1), await fx.site(3)];
    api.sessions.site = await login(
      app,
      (await fx.user('site', 'SITE_ADMIN', { sites: [s1] })).username,
    );
    api.sessions.system = await login(app, (await fx.user('system', 'SYSTEM_ADMIN')).username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const tag = () => fx.tag;

  it('links: add, limit 4, no duplicates, promote primary, unlink with heir, keep the last', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const first = st.guardians[0]?.guardianId ?? '';
    const add = (body: object) =>
      api.call('site', 'post', `/students/${st.id}/guardians`).send(body);
    const second = await add(asNew(newGuardian(tag()), { relationship: 'FATHER' }));
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const secondId =
      (second.body as StudentBody).guardians.find((g) => g.guardianId !== first)?.guardianId ?? '';
    const g1 = await fx.db.guardian.findUniqueOrThrow({ where: { id: first } });
    expect((await add(asExisting(g1.documentNumber))).body.code).toBe('GUARDIAN_ALREADY_LINKED');
    await add(asNew(newGuardian(tag())));
    await add(asNew(newGuardian(tag())));
    const fifth = await add(asNew(newGuardian(tag())));
    expect([fifth.status, fifth.body.code]).toEqual([409, 'GUARDIAN_LIMIT_REACHED']);

    const promote = await api
      .call('site', 'patch', `/students/${st.id}/guardians/${secondId}`)
      .send({ isPrimary: true });
    expect(promote.status).toBe(200);
    const primaries = (promote.body as StudentBody).guardians.filter((g) => g.isPrimary);
    expect(primaries.map((g) => g.guardianId)).toEqual([secondId]);
    expect(
      (
        await api
          .call('site', 'patch', `/students/${st.id}/guardians/${secondId}`)
          .send({ isPrimary: false })
      ).status,
    ).toBe(400);

    expect(
      (await api.call('site', 'delete', `/students/${st.id}/guardians/${secondId}`)).status,
    ).toBe(204);
    const after = (await api.call('site', 'get', `/students/${st.id}`)).body as StudentBody;
    expect(after.guardians).toHaveLength(3);
    expect(after.guardians.filter((g) => g.isPrimary).map((g) => g.guardianId)).toEqual([first]);
    for (const g of after.guardians.slice(1)) {
      expect(
        (await api.call('site', 'delete', `/students/${st.id}/guardians/${g.guardianId}`)).status,
      ).toBe(204);
    }
    const last = await api.call('site', 'delete', `/students/${st.id}/guardians/${first}`);
    expect([last.status, last.body.code]).toEqual([409, 'STUDENT_NEEDS_GUARDIAN']);
  });

  it('links of a student out of scope look missing', async () => {
    const theirs = await api.createStudent('system', studentPayload(tag()), s3);
    const g = newGuardian(tag());
    const res = await api.call('site', 'post', `/students/${theirs.id}/guardians`).send(asNew(g));
    expect(res.status).toBe(404);
    expect(await fx.db.guardian.count({ where: { documentNumber: g.documentNumber } })).toBe(0);
  });

  it('link settings: relationship and notifications change and are audited', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const gid = st.guardians[0]?.guardianId ?? '';
    const res = await api
      .call('site', 'patch', `/students/${st.id}/guardians/${gid}`)
      .send({ relationship: 'LEGAL_GUARDIAN', receivesNotifications: false });
    expect(res.status).toBe(200);
    expect((res.body as StudentBody).guardians[0]).toMatchObject({
      relationship: 'LEGAL_GUARDIAN',
    });
    const link = await fx.db.studentGuardian.findFirstOrThrow({ where: { studentId: st.id } });
    expect(link.receivesNotifications).toBe(false);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'student', entityId: st.id, action: 'UPDATE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject({
      guardianLink: { guardianId: gid, receivesNotifications: false },
    });
    const unknown = await api
      .call('site', 'patch', `/students/${st.id}/guardians/${crypto.randomUUID()}`)
      .send({ isPrimary: true });
    expect(unknown.status).toBe(404);
  });

  it('a new primary guardian on link demotes the previous one', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const res = await api
      .call('site', 'post', `/students/${st.id}/guardians`)
      .send(asNew(newGuardian(tag()), { relationship: 'FATHER', isPrimary: true }));
    expect(res.status).toBe(201);
    const primaries = (res.body as StudentBody).guardians.filter((g) => g.isPrimary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.guardianId).not.toBe(st.guardians[0]?.guardianId);
  });
});
