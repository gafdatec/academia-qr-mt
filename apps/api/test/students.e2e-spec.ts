import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  asExisting,
  asNew,
  cleanupPeople,
  familyLogin,
  newGuardian,
  type StudentBody,
  studentPayload,
} from './support/people.js';

describe('Students (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string; // SITE_ADMIN "site" manages s1; "multi" manages s1 + s2
  let s2: string;
  let s3: string; // nobody but all-sites roles
  let inactive: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2, s3, inactive] = [
      await fx.site(1),
      await fx.site(2),
      await fx.site(3),
      await fx.site(4),
    ];
    await fx.db.site.update({ where: { id: inactive }, data: { status: 'INACTIVE' } });
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      multi: await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const tag = () => fx.tag;
  const audits = (entity: string, entityId: string, action: string) =>
    fx.db.auditLog.findMany({ where: { entity, entityId, action: action as never } });

  it('SITE_ADMIN creates a student with a new guardian: 201, primary, consent, audits', async () => {
    const g = newGuardian(tag(), { email: '  Mixed.Case@Test.Local ', imageConsent: true });
    const st = await api.createStudent('site', studentPayload(tag(), { guardians: [asNew(g)] }));
    expect(st.site.id).toBe(s1);
    expect(st.status).toBe('ACTIVE');
    expect(st.guardians).toHaveLength(1);
    expect(st.guardians[0]).toMatchObject({
      isPrimary: true,
      email: 'mixed.case@test.local',
      imageConsent: true,
    });
    const guardian = await fx.db.guardian.findUniqueOrThrow({
      where: { id: st.guardians[0]?.guardianId },
    });
    expect(guardian.dataConsentAt).not.toBeNull();
    const [created] = await audits('student', st.id, 'CREATE');
    expect(JSON.stringify(created?.after)).not.toContain(st.documentNumber);
    expect(JSON.stringify(created?.after)).toContain(st.documentNumber.slice(-3));
    expect(await audits('guardian', guardian.id, 'CREATE')).toHaveLength(1);
  });

  it('site comes from x-site-id; a multi-site admin without it gets 400 SITE_REQUIRED', async () => {
    const res = await api.call('multi', 'post', '/students').send(studentPayload(tag()));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('SITE_REQUIRED');
    const st = await api.createStudent('multi', studentPayload(tag()), s2);
    expect(st.site.id).toBe(s2);
  });

  it('refuses sites out of scope, mismatching header/body and inactive sites', async () => {
    const out = await api
      .call('site', 'post', '/students')
      .send(studentPayload(tag(), { siteId: s3 }));
    expect([out.status, out.body.code]).toEqual([400, 'VALIDATION_FAILED']); // differs from its only site
    const other = await api
      .call('multi', 'post', '/students')
      .send(studentPayload(tag(), { siteId: s3 }));
    expect([other.status, other.body.code]).toEqual([403, 'SITE_FORBIDDEN']);
    const mismatch = await api
      .call('multi', 'post', '/students', s1)
      .send(studentPayload(tag(), { siteId: s2 }));
    expect(mismatch.status).toBe(400);
    const off = await api.call('system', 'post', '/students', inactive).send(studentPayload(tag()));
    expect([off.status, off.body.code]).toEqual([409, 'SITE_NOT_ACTIVE']);
  });

  it('duplicate student document: 409 STUDENT_ALREADY_EXISTS', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const res = await api
      .call('site', 'post', '/students')
      .send(studentPayload(tag(), { documentNumber: st.documentNumber }));
    expect([res.status, res.body.code]).toEqual([409, 'STUDENT_ALREADY_EXISTS']);
  });

  it('a NEW guardian whose document exists: 409 and nothing is created', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const g = await fx.db.guardian.findUniqueOrThrow({
      where: { id: st.guardians[0]?.guardianId },
    });
    const payload = studentPayload(tag(), {
      guardians: [asNew(newGuardian(tag(), { documentNumber: g.documentNumber }))],
    });
    const res = await api.call('site', 'post', '/students').send(payload);
    expect([res.status, res.body.code]).toEqual([409, 'GUARDIAN_ALREADY_EXISTS']);
    expect(res.body.errors[0].path).toBe('guardians.0.guardian.documentNumber');
    expect(await fx.db.student.count({ where: { documentNumber: payload.documentNumber } })).toBe(
      0,
    );
  });

  it('siblings share one guardian linked by document; unknown documents answer 404', async () => {
    const first = await api.createStudent('site', studentPayload(tag()));
    const g = await fx.db.guardian.findUniqueOrThrow({
      where: { id: first.guardians[0]?.guardianId },
    });
    const second = await api.createStudent(
      'multi',
      studentPayload(tag(), { guardians: [asExisting(g.documentNumber)] }),
      s2,
    );
    expect(second.guardians[0]?.guardianId).toBe(g.id);
    const res = await api
      .call('site', 'post', '/students')
      .send(studentPayload(tag(), { guardians: [asExisting('11111111')] }));
    expect([res.status, res.body.code]).toEqual([404, 'GUARDIAN_NOT_FOUND']);
  });

  it('rejects invalid payloads with 400 VALIDATION_FAILED', async () => {
    for (const bad of [
      { status: 'WITHDRAWN' },
      { qrVersion: 9 },
      { guardians: [] },
      { documentNumber: '1234' },
      { birthDate: '2026-04-01', enrollmentDate: '2026-03-01' },
      { guardians: [asNew(newGuardian(tag(), { dataConsent: false as true }))] },
      {
        guardians: [{ mode: 'existing', guardianId: crypto.randomUUID(), relationship: 'FATHER' }],
      },
    ]) {
      const res = await api
        .call('site', 'post', '/students')
        .send(studentPayload(tag(), bad as never));
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('GENERAL_ADMIN reads every site but cannot write', async () => {
    const res = await api.call('general', 'post', '/students', s1).send(studentPayload(tag()));
    expect([res.status, res.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    const st = await api.createStudent('system', studentPayload(tag()), s3);
    const got = await api.call('general', 'get', `/students/${st.id}`);
    expect(got.status).toBe(200);
    expect(got.body.guardians[0].phone).toBe('987654321');
  });

  it('SITE_ADMIN only lists/reads/edits students of its sites (others look missing)', async () => {
    const mine = await api.createStudent('site', studentPayload(tag()));
    const theirs = await api.createStudent('system', studentPayload(tag()), s3);
    const list = await api.call(
      'site',
      'get',
      `/students?pageSize=100&q=${encodeURIComponent(`S ${tag()}`)}`,
    );
    const ids = (list.body.items as StudentBody[]).map((s) => s.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    expect((await api.call('site', 'get', `/students/${theirs.id}`)).status).toBe(404);
    expect(
      (await api.call('site', 'patch', `/students/${theirs.id}`).send({ firstName: 'Hack' }))
        .status,
    ).toBe(404);
    expect((await api.call('site', 'delete', `/students/${theirs.id}`)).status).toBe(404);
  });

  it('q searches by name or document; status filter works', async () => {
    const st = await api.createStudent('site', studentPayload(tag(), { firstName: 'Buscable' }));
    const byDoc = await api.call('site', 'get', `/students?q=${st.documentNumber.slice(2)}`);
    expect((byDoc.body.items as StudentBody[]).map((s) => s.id)).toContain(st.id);
    const byName = await api.call('site', 'get', `/students?q=buscable&status=ACTIVE`);
    expect((byName.body.items as StudentBody[]).map((s) => s.id)).toContain(st.id);
    const none = await api.call('site', 'get', `/students?q=buscable&status=WITHDRAWN`);
    expect((none.body.items as StudentBody[]).map((s) => s.id)).not.toContain(st.id);
  });

  it('a guardian sees only their children, without notes, accounts or co-guardian contacts', async () => {
    const g = newGuardian(tag());
    const child = await api.createStudent(
      'site',
      studentPayload(tag(), {
        notes: 'Nota interna',
        guardians: [asNew(g), asNew(newGuardian(tag()), { relationship: 'FATHER' })],
      }),
    );
    const stranger = await api.createStudent('site', studentPayload(tag()));
    const guardianId = child.guardians.find((x) => x.relationship === 'MOTHER')?.guardianId ?? '';
    api.sessions.guardian = (
      await familyLogin(fx, app, login, 'guardian', guardianId, 'guardian-a')
    ).session;
    const list = await api.call('guardian', 'get', '/students');
    expect((list.body.items as StudentBody[]).map((s) => s.id)).toEqual([child.id]);
    const got = await api.call('guardian', 'get', `/students/${child.id}`);
    expect(got.status).toBe(200);
    expect(got.body.notes).toBeNull();
    expect(got.body.account).toBeNull();
    expect(
      got.body.guardians.every(
        (x: StudentBody['guardians'][0]) => x.phone === null && x.email === null,
      ),
    ).toBe(true);
    expect((await api.call('guardian', 'get', `/students/${stranger.id}`)).status).toBe(404);
    const edit = await api
      .call('guardian', 'patch', `/students/${child.id}`)
      .send({ firstName: 'X' });
    expect([edit.status, edit.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('a student account sees only itself', async () => {
    const me = await api.createStudent('site', studentPayload(tag()));
    const other = await api.createStudent('site', studentPayload(tag()));
    api.sessions.student = (
      await familyLogin(fx, app, login, 'student', me.id, 'student-a')
    ).session;
    const list = await api.call('student', 'get', '/students');
    expect((list.body.items as StudentBody[]).map((s) => s.id)).toEqual([me.id]);
    expect((await api.call('student', 'get', `/students/${other.id}`)).status).toBe(404);
    expect((await api.call('student', 'get', '/guardians')).status).toBe(403);
  });

  it('PATCH updates fields, checks the document pair and dates, audits masked diffs', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const bad = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ documentType: 'PASSPORT' });
    expect(bad.status).toBe(200); // 8 digits is a valid passport number too
    const wrong = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ documentType: 'DNI', documentNumber: 'AB12345' });
    expect([wrong.status, wrong.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const dates = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ birthDate: '2026-03-02' });
    expect(dates.status).toBe(400);
    const newDoc = String((Number(st.documentNumber) % 89_999_999) + 10_000_000);
    const ok = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ documentType: 'DNI', documentNumber: newDoc, status: 'SUSPENDED' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ documentNumber: newDoc, status: 'SUSPENDED' });
    const updates = await audits('student', st.id, 'UPDATE');
    const text = JSON.stringify(updates.map((a) => [a.before, a.after]));
    expect(text).not.toContain(newDoc);
    expect(text).not.toContain(st.documentNumber);
    const noop = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ status: 'SUSPENDED' });
    expect(noop.status).toBe(200);
    expect(await audits('student', st.id, 'UPDATE')).toHaveLength(updates.length);
  });
});
