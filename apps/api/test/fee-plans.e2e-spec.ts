import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupCatalog, createGroup, createPlan, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, studentPayload } from './support/people.js';

describe('Fee plans (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('creates plans with money as strings and mode defaults; audited', async () => {
    const res = await api
      .call('site', 'post', '/fee-plans')
      .send({ name: 'Mensualidad e2e', amount: '120.5' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      amount: '120.50',
      currency: 'PEN',
      billingMode: 'ENROLLMENT_CYCLE',
      cycleDays: null, // B10: monthly on the enrollment day
      dueDay: null,
      isActive: true,
      openEnrollments: 0,
    });
    expect(res.body.site.id).toBe(s1);
    const cal = await api
      .call('site', 'post', '/fee-plans')
      .send({ name: 'Mes calendario', amount: '100', billingMode: 'CALENDAR_MONTH', dueDay: 5 });
    expect([cal.status, cal.body.cycleDays, cal.body.dueDay]).toEqual([201, null, 5]);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'fee_plan', entityId: res.body.id, action: 'CREATE' },
    });
    expect(audit?.after).toMatchObject({ amount: '120.50' });
  });

  it('rejects floats, incoherent billing fields and duplicate names', async () => {
    const float = await api.call('site', 'post', '/fee-plans').send({ name: 'Float', amount: 120 });
    expect([float.status, float.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const pkg = await api
      .call('site', 'post', '/fee-plans')
      .send({ name: 'Paquete', amount: '100', billingMode: 'SESSION_PACKAGE' });
    expect(pkg.body.errors?.[0]?.path).toBe('sessionsPerCycle');
    const plan = await createPlan(api, 'site', undefined);
    const p = await api.call('site', 'get', `/fee-plans/${plan.id}`);
    const dup = await api
      .call('site', 'post', '/fee-plans')
      .send({ name: p.body.name.toLowerCase(), amount: '10' });
    expect([dup.status, dup.body.code]).toEqual([409, 'FEE_PLAN_NAME_TAKEN']);
    const patch = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ billingMode: 'CALENDAR_MONTH' });
    expect([patch.status, patch.body.errors?.map((e: { path: string }) => e.path)]).toEqual([
      400,
      ['dueDay'],
    ]);
    const monthly = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ cycleDays: 30 });
    expect([monthly.status, monthly.body.errors?.[0]?.path]).toEqual([400, 'cycleDays']);
    const switched = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ billingMode: 'CALENDAR_MONTH', dueDay: 10 });
    expect([switched.status, switched.body.billingMode]).toEqual([200, 'CALENDAR_MONTH']);
  });

  it('scope: other sites are 404; GENERAL reads only; families 403', async () => {
    const other = await createPlan(api, 'system', s2);
    expect((await api.call('site', 'get', `/fee-plans/${other.id}`)).status).toBe(404);
    expect(
      (await api.call('site', 'patch', `/fee-plans/${other.id}`).send({ amount: '1' })).status,
    ).toBe(404);
    expect((await api.call('general', 'get', `/fee-plans/${other.id}`)).status).toBe(200);
    const w = await api.call('general', 'patch', `/fee-plans/${other.id}`).send({ amount: '1' });
    expect(w.body.code).toBe('READ_ONLY_ROLE');
  });

  it('open enrollments pin the billing mode and the minimum amount; archive keeps them', async () => {
    const plan = await createPlan(api, 'site', undefined, { amount: '100.00' });
    const g = await createGroup(api, 'site', undefined);
    const st = await api.createStudent('site', studentPayload(fx.tag));
    await enroll(api, 'site', undefined, {
      studentId: st.id,
      groupId: g.id,
      feePlanId: plan.id,
      discountAmount: '30',
      discountReason: 'Beca deportiva',
    });
    const mode = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ billingMode: 'SESSION_PACKAGE', sessionsPerCycle: 12 });
    expect([mode.status, mode.body.code]).toEqual([409, 'FEE_PLAN_IN_USE']);
    const cheap = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ amount: '29.99' });
    expect([cheap.status, cheap.body.maxDiscount]).toEqual([409, '30.00']);
    const ok = await api.call('site', 'patch', `/fee-plans/${plan.id}`).send({ amount: '30' });
    expect([ok.status, ok.body.amount, ok.body.openEnrollments]).toEqual([200, '30.00', 1]);
    const archived = await api
      .call('site', 'patch', `/fee-plans/${plan.id}`)
      .send({ isActive: false });
    expect(archived.body.isActive).toBe(false);
    const active = await api.call('site', 'get', '/fee-plans?pageSize=100');
    expect(active.body.items.some((p: { id: string }) => p.id === plan.id)).toBe(false);
    const inactive = await api.call('site', 'get', '/fee-plans?state=inactive&pageSize=100');
    expect(inactive.body.items.some((p: { id: string }) => p.id === plan.id)).toBe(true);
  });
});
