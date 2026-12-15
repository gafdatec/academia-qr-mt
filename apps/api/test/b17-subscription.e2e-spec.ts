import { addDaysIso, limaToday } from '@alq/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SubscriptionService } from '../src/modules/subscription/subscription.service.js';
import { setLimaTime } from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { login } from './support/fixtures.js';
import { alumno, apoderado, grupo, plan, workbook } from './support/import-fixtures.js';
import { excelDate, XLSX_TYPE } from './support/import-xlsx.js';
import { asNew, newGuardian, studentPayload, uniqueDni } from './support/people.js';

/**
 * B17 · enforcement: suspended staff get 402 except "Mi plan" (families never), and the student
 * limit of the plan (create, restore, reactivation, bulk load; parallel creates). The license
 * rows are shared with other files, so the limit is set by spying this app's service and the
 * suspension by moving this app's clock past any license.
 */
describe('B17 · subscription state and student limit (e2e)', () => {
  let c: B13Context;
  beforeAll(async () => {
    c = await b13Setup({ realSubscription: true });
  });
  afterAll(() => b13Teardown(c));
  afterEach(async () => {
    vi.restoreAllMocks();
    await c.app.get(SubscriptionService).invalidate();
  });

  const suspend = () => setLimaTime(c.app, '2100-03-01', '10:00');
  const withLimit = (fn: (used: number) => number) =>
    vi.spyOn(c.app.get(SubscriptionService), 'currentLimit').mockImplementation(async (db) =>
      fn(
        await db.student.count({
          where: { deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        }),
      ),
    );

  it('status: every staff role reads it; families cannot; numbers are consistent', async () => {
    for (const who of ['system', 'general', 'site']) {
      const res = await c.api.call(who, 'get', '/subscription/status');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(['TRIAL', 'ACTIVE', 'GRACE']).toContain(res.body.state);
      expect(res.body.studentsUsed).toBeGreaterThanOrEqual(0);
      expect(res.body).toHaveProperty('legalPending');
    }
    expect((await c.api.call('site', 'get', '/subscription')).status).toBe(403);
    const det = await c.api.call('general', 'get', '/subscription');
    expect(det.status).toBe(200);
    expect(det.body.instanceId).toBe('e2e-instance');
    expect(det.body.catalog).toHaveLength(3);
    expect(det.body.pricesIncludeIgv).toBe(true);
    expect(det.body.provider).toEqual({ legalName: 'Gafda E.I.R.L.', ruc: '20612538086' });
    expect(det.body.salesContact.whatsappUrl).toMatch(/^https:\/\/wa\.me\/51916501927\?text=/);
    expect(JSON.stringify(det.body)).not.toContain('ALQL1.');
  });

  it('suspended: staff 402 SUBSCRIPTION_SUSPENDED except "Mi plan", own profile and public routes', async () => {
    suspend();
    for (const who of ['system', 'general', 'site']) {
      const res = await c.api.call(who, 'get', '/students');
      expect([res.status, res.body.code], who).toEqual([402, 'SUBSCRIPTION_SUSPENDED']);
      expect(res.body.reason).toMatch(/^(PAYMENT|TRIAL_ENDED|LEGAL_ACCEPTANCE)$/);
    }
    expect((await c.api.call('site', 'post', '/offline/sync').send({})).status).toBe(402);
    expect((await c.api.call('site', 'get', '/dashboard')).status).toBe(402);
    const status = await c.api.call('site', 'get', '/subscription/status');
    expect([status.status, status.body.state]).toEqual([200, 'SUSPENDED']);
    for (const path of [
      '/subscription',
      '/academy-profile',
      '/me',
      '/notifications/unread-count',
    ]) {
      expect((await c.api.call('system', 'get', path)).status, path).toBe(200);
    }
    expect((await c.api.call('none', 'get', '/health')).status).toBe(200);
    expect((await c.api.call('none', 'get', '/legal/terms')).status).not.toBe(402);
  });

  it('suspended: the family portal keeps working (QR, schedule, own data)', async () => {
    const st = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const guardianId = st.guardians[0]?.guardianId ?? '';
    const acc = await c.api.call('site', 'post', `/guardians/${guardianId}/account`);
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    await c.fx.db.user.update({
      where: { id: acc.body.account.userId },
      data: { mustChangePassword: false },
    });
    c.api.sessions.family = await login(
      c.app,
      acc.body.account.username,
      acc.body.temporaryPassword,
    );
    suspend();
    expect((await c.api.call('site', 'get', `/students/${st.id}`)).status).toBe(402);
    for (const path of ['/guardians/me', `/students/${st.id}`, `/students/${st.id}/qr`]) {
      const res = await c.api.call('family', 'get', path);
      expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(200);
    }
  });

  it('limit: create → 409 PLAN_STUDENT_LIMIT with limit and used; nothing written', async () => {
    withLimit((used) => used);
    const payload = studentPayload(c.fx.tag);
    const res = await c.api.call('site', 'post', '/students').send(payload);
    expect([res.status, res.body.code]).toEqual([409, 'PLAN_STUDENT_LIMIT']);
    expect(res.body.limit).toBe(res.body.used);
    const found = await c.fx.db.student.count({
      where: { documentNumber: payload.documentNumber },
    });
    expect(found).toBe(0);
  });

  it('limit: restore and WITHDRAWN → ACTIVE need room; WITHDRAWN students do not count', async () => {
    const a = await c.api.createStudent('site', studentPayload(c.fx.tag));
    expect((await c.api.call('site', 'delete', `/students/${a.id}`)).status).toBe(204);
    const b = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const w = await c.api.call('site', 'patch', `/students/${b.id}`).send({ status: 'WITHDRAWN' });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    withLimit((used) => used);
    const restore = await c.api.call('system', 'post', `/students/${a.id}/restore`);
    expect([restore.status, restore.body.code]).toEqual([409, 'PLAN_STUDENT_LIMIT']);
    const back = await c.api.call('site', 'patch', `/students/${b.id}`).send({ status: 'ACTIVE' });
    expect([back.status, back.body.code]).toEqual([409, 'PLAN_STUDENT_LIMIT']);
    // other edits of a withdrawn student are not blocked
    const note = await c.api.call('site', 'patch', `/students/${b.id}`).send({ notes: 'B17' });
    expect(note.status).toBe(200);
    vi.restoreAllMocks();
    withLimit((used) => used + 1);
    expect((await c.api.call('system', 'post', `/students/${a.id}/restore`)).status).toBe(200);
  });

  it('limit: two parallel creates for the last free slot → one 201, one 409', async () => {
    // Exactly one free slot for the students of THIS test, whatever the other e2e files (they run
    // in parallel on the same academy) create or remove meanwhile: limit = every other counted
    // student + 1, read inside the lock. Without the advisory lock both creates would see 0 of
    // their own and both pass.
    const marker = `L${Math.random().toString(36).slice(2, 8)}`;
    vi.spyOn(c.app.get(SubscriptionService), 'currentLimit').mockImplementation(
      async (db) =>
        (await db.student.count({
          where: {
            deletedAt: null,
            status: { in: ['ACTIVE', 'SUSPENDED'] },
            NOT: { lastName: { contains: marker } },
          },
        })) + 1,
    );
    const payload = () => studentPayload(c.fx.tag, { lastName: `S ${c.fx.tag} ${marker}` });
    const [r1, r2] = await Promise.all([
      c.api.call('site', 'post', '/students').send(payload()),
      c.api.call('site', 'post', '/students').send(payload()),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
  });

  it('limit: the bulk load is rejected whole when it does not fit; the preview shows free slots', async () => {
    const site = `E2E ${c.fx.tag} 1`;
    const [g, s1, s2] = [uniqueDni(), uniqueDni(), uniqueDni()];
    const group = `Sub-10 B17 ${c.fx.tag}`;
    const file = workbook({
      grupos: [grupo({ site, name: group, capacity: 10 })],
      planes: [plan({ site, name: `Plan B17 ${c.fx.tag}` })],
      apoderados: [apoderado(g)],
      alumnos: [s1, s2].map((doc, i) =>
        alumno(doc, {
          n: i + 1,
          site,
          group,
          plan: `Plan B17 ${c.fx.tag}`,
          g1: g,
          next: excelDate(addDaysIso(limaToday(), 10)),
        }),
      ),
    });
    withLimit((used) => used + 1);
    const send = (path: string) =>
      c.api.call('system', 'post', path).set('Content-Type', XLSX_TYPE).send(file);
    const pre = await send('/imports/preview?fileName=b17.xlsx');
    expect(pre.status, JSON.stringify(pre.body)).toBe(200);
    expect(pre.body.planSlots).toMatchObject({ free: 1 });
    expect(pre.body.summary.students.created).toBe(2);
    const load = await send(`/imports?fileName=b17.xlsx&sha256=${pre.body.sha256}`);
    expect([load.status, load.body.code, load.body.adding]).toEqual([409, 'PLAN_STUDENT_LIMIT', 2]);
    expect(await c.fx.db.student.count({ where: { documentNumber: { in: [s1, s2] } } })).toBe(0);
  });

  it('without a limit (Ilimitado) creation is never limited', async () => {
    vi.spyOn(c.app.get(SubscriptionService), 'currentLimit').mockResolvedValue(null);
    await c.api.createStudent(
      'site',
      studentPayload(c.fx.tag, { guardians: [asNew(newGuardian(c.fx.tag))] }),
    );
  });
});
