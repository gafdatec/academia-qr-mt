import { addDaysIso, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanupCatalog,
  createGroup,
  createPlan,
  type EnrollmentBody,
  enroll,
} from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, studentPayload } from './support/people.js';

describe('Enrollments (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string; // "site" manages s1; "multi" manages s1 + s2
  let s2: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
      multi: await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const newStudent = (birthDate = '2015-06-15', site?: string) =>
    api.createStudent(site ? 'multi' : 'site', studentPayload(fx.tag, { birthDate }), site);

  it('enrolls a student with plan and discount; defaults and audit', async () => {
    const g = await createGroup(api, 'site', undefined);
    const plan = await createPlan(api, 'site', undefined, { amount: '120.00' });
    const st = await newStudent();
    const e = await enroll(api, 'site', undefined, {
      studentId: st.id,
      groupId: g.id,
      feePlanId: plan.id,
      discountAmount: '20.5',
      discountReason: 'Hermanos',
    });
    expect(e).toMatchObject({
      status: 'ACTIVE',
      endDate: null,
      discountAmount: '20.50',
      outOfCategory: false,
      feePlan: { id: plan.id, amount: '120.00' },
    });
    // student enrollmentDate (2026-03-01) is in the past: start defaults to today in Lima
    expect(e.startDate).toBe(limaToday());
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'enrollment', entityId: e.id, action: 'CREATE' },
    });
    expect(audit?.after).toMatchObject({
      studentId: st.id,
      groupId: g.id,
      discountAmount: '20.50',
    });
    expect(JSON.stringify(audit?.after)).not.toContain(st.documentNumber);
    const list = await api.call('site', 'get', `/enrollments?studentId=${st.id}`);
    expect(list.body.items.map((x: EnrollmentBody) => x.id)).toEqual([e.id]);
  });

  it('rejects duplicates, other-site groups/plans, inactive groups and non-active students', async () => {
    const g = await createGroup(api, 'multi', s1);
    const st = await newStudent('2015-06-15', s1);
    await enroll(api, 'multi', s1, { studentId: st.id, groupId: g.id });
    const dup = await api
      .call('multi', 'post', '/enrollments', s1)
      .send({ studentId: st.id, groupId: g.id });
    expect([dup.status, dup.body.code]).toEqual([409, 'ENROLLMENT_ALREADY_EXISTS']);
    // multi sees both sites without x-site-id: mismatch is a 409, not a 404
    const g2 = await createGroup(api, 'multi', s2);
    const cross = await api
      .call('multi', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g2.id });
    expect([cross.status, cross.body.code]).toEqual([409, 'ENROLLMENT_SITE_MISMATCH']);
    const plan2 = await createPlan(api, 'multi', s2);
    const g3 = await createGroup(api, 'multi', s1);
    const crossPlan = await api
      .call('multi', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g3.id, feePlanId: plan2.id });
    expect(crossPlan.body.code).toBe('ENROLLMENT_SITE_MISMATCH');
    // a SITE_ADMIN of s1 does not see s2 at all
    const hidden = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g2.id });
    expect(hidden.status).toBe(404);
    await api
      .call('multi', 'patch', `/groups/${g3.id}`, s1)
      .send({ status: 'INACTIVE' })
      .expect(200);
    const inactive = await api
      .call('multi', 'post', '/enrollments', s1)
      .send({ studentId: st.id, groupId: g3.id });
    expect(inactive.body.code).toBe('GROUP_NOT_ACTIVE');
    const susp = await newStudent();
    await api
      .call('site', 'patch', `/students/${susp.id}`)
      .send({ status: 'SUSPENDED' })
      .expect(200);
    const g4 = await createGroup(api, 'site', undefined);
    const notActive = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: susp.id, groupId: g4.id });
    expect(notActive.body.code).toBe('STUDENT_NOT_ACTIVE');
  });

  it('capacity counts ACTIVE and PAUSED; concurrent requests never overfill', async () => {
    const g = await createGroup(api, 'site', undefined, { capacity: 1 });
    const [a, b] = [await newStudent(), await newStudent()];
    const results = await Promise.all(
      [a, b].map((st) =>
        api.call('site', 'post', '/enrollments').send({ studentId: st.id, groupId: g.id }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('GROUP_FULL');
    const winner = results.find((r) => r.status === 201)?.body as EnrollmentBody;
    await api
      .call('site', 'patch', `/enrollments/${winner.id}`)
      .send({ status: 'PAUSED' })
      .expect(200);
    const loser = winner.student.id === a.id ? b : a;
    const still = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: loser.id, groupId: g.id });
    expect(still.body.code).toBe('GROUP_FULL');
    await api.call('site', 'post', `/enrollments/${winner.id}/end`).send({}).expect(200);
    await enroll(api, 'site', undefined, { studentId: loser.id, groupId: g.id });
  });

  it('category by birth year: 409 unless allowOutOfCategory (flagged and audited)', async () => {
    const g = await createGroup(api, 'site', undefined, { minBirthYear: 2016, maxBirthYear: 2017 });
    const st = await newStudent('2012-01-10');
    const res = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g.id });
    expect([res.status, res.body.code, res.body.birthYear]).toEqual([
      409,
      'STUDENT_OUT_OF_CATEGORY',
      2012,
    ]);
    const e = await enroll(api, 'site', undefined, {
      studentId: st.id,
      groupId: g.id,
      allowOutOfCategory: true,
    });
    expect(e.outOfCategory).toBe(true);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'enrollment', entityId: e.id },
    });
    expect(audit?.after).toMatchObject({ outOfCategory: true });
  });

  it('discount rules and archived plans', async () => {
    const g = await createGroup(api, 'site', undefined);
    const plan = await createPlan(api, 'site', undefined, { amount: '50.00' });
    const st = await newStudent();
    const tooBig = await api.call('site', 'post', '/enrollments').send({
      studentId: st.id,
      groupId: g.id,
      feePlanId: plan.id,
      discountAmount: '50.01',
      discountReason: 'Beca',
    });
    expect([tooBig.status, tooBig.body.errors?.[0]?.path]).toEqual([400, 'discountAmount']);
    const noPlan = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g.id, discountAmount: '5', discountReason: 'Beca' });
    expect(noPlan.status).toBe(400);
    const e = await enroll(api, 'site', undefined, {
      studentId: st.id,
      groupId: g.id,
      feePlanId: plan.id,
    });
    const reasonless = await api
      .call('site', 'patch', `/enrollments/${e.id}`)
      .send({ discountAmount: '10' });
    expect(reasonless.body.errors?.[0]?.path).toBe('discountReason');
    const withReason = await api
      .call('site', 'patch', `/enrollments/${e.id}`)
      .send({ discountAmount: '10', discountReason: 'Beca parcial' });
    expect(withReason.body.discountAmount).toBe('10.00');
    const cleared = await api
      .call('site', 'patch', `/enrollments/${e.id}`)
      .send({ discountAmount: '0' });
    expect([cleared.body.discountAmount, cleared.body.discountReason]).toEqual(['0.00', null]);
    await api.call('site', 'patch', `/fee-plans/${plan.id}`).send({ isActive: false }).expect(200);
    // the archived plan may stay on the enrollment, but is never newly chosen
    const keep = await api
      .call('site', 'patch', `/enrollments/${e.id}`)
      .send({ discountAmount: '1', discountReason: 'Ajuste' });
    expect(keep.status).toBe(200);
    const st2 = await newStudent();
    const archived = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st2.id, groupId: g.id, feePlanId: plan.id });
    expect(archived.body.code).toBe('FEE_PLAN_NOT_ACTIVE');
  });

  it('dates: not before the student enrollment date, max 60 days ahead; end rules', async () => {
    const g = await createGroup(api, 'site', undefined);
    const st = await newStudent();
    const early = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g.id, startDate: '2026-02-28' });
    expect(early.body.errors?.[0]?.path).toBe('startDate');
    const far = await api
      .call('site', 'post', '/enrollments')
      .send({ studentId: st.id, groupId: g.id, startDate: addDaysIso(limaToday(), 61) });
    expect(far.body.errors?.[0]?.path).toBe('startDate');
    const ahead = addDaysIso(limaToday(), 10);
    const e = await enroll(api, 'site', undefined, {
      studentId: st.id,
      groupId: g.id,
      startDate: ahead,
    });
    const future = await api
      .call('site', 'post', `/enrollments/${e.id}/end`)
      .send({ endDate: addDaysIso(ahead, 1) });
    expect(future.body.errors?.[0]?.path).toBe('endDate');
    const ended = await api
      .call('site', 'post', `/enrollments/${e.id}/end`)
      .send({ reason: 'Se retiró' });
    expect([ended.body.status, ended.body.endDate]).toEqual(['ENDED', ahead]);
    const again = await api.call('site', 'post', `/enrollments/${e.id}/end`).send({});
    expect(again.body.code).toBe('ENROLLMENT_ENDED');
    const patch = await api
      .call('site', 'patch', `/enrollments/${e.id}`)
      .send({ status: 'ACTIVE' });
    expect(patch.body.code).toBe('ENROLLMENT_ENDED');
    const all = await api.call('site', 'get', `/enrollments?studentId=${st.id}&status=ALL`);
    expect(all.body.total).toBe(1);
    const open = await api.call('site', 'get', `/enrollments?studentId=${st.id}`);
    expect(open.body.total).toBe(0);
  });

  it('open enrollments block deleting, moving and withdrawing the student (incl. PAUSED)', async () => {
    const g = await createGroup(api, 'multi', s1);
    const st = await newStudent('2015-06-15', s1);
    const e = await enroll(api, 'multi', s1, { studentId: st.id, groupId: g.id });
    await api
      .call('multi', 'patch', `/enrollments/${e.id}`, s1)
      .send({ status: 'PAUSED' })
      .expect(200);
    const del = await api.call('multi', 'delete', `/students/${st.id}`, s1);
    expect(del.body.code).toBe('STUDENT_HAS_ACTIVE_ENROLLMENTS');
    const move = await api.call('multi', 'patch', `/students/${st.id}`, s1).send({ siteId: s2 });
    expect(move.body.code).toBe('STUDENT_HAS_ACTIVE_ENROLLMENTS');
    const withdraw = await api
      .call('multi', 'patch', `/students/${st.id}`, s1)
      .send({ status: 'WITHDRAWN' });
    expect(withdraw.body.code).toBe('STUDENT_HAS_ACTIVE_ENROLLMENTS');
    // resuming needs an ACTIVE student
    await api
      .call('multi', 'patch', `/students/${st.id}`, s1)
      .send({ status: 'SUSPENDED' })
      .expect(200);
    const resume = await api
      .call('multi', 'patch', `/enrollments/${e.id}`, s1)
      .send({ status: 'ACTIVE' });
    expect(resume.body.code).toBe('STUDENT_NOT_ACTIVE');
    await api.call('multi', 'post', `/enrollments/${e.id}/end`, s1).send({}).expect(200);
    expect(
      (await api.call('multi', 'patch', `/students/${st.id}`, s1).send({ status: 'WITHDRAWN' }))
        .status,
    ).toBe(200);
  });
});
