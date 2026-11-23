import {
  addDaysIso,
  limaClock,
  maskDocument,
  type RetentionUpcomingDto,
  type RetentionUpcomingStudentDto,
} from '@alq/shared';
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
  studentPayload,
} from './support/people.js';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

/**
 * F24 · `GET /retention/upcoming`: who the B19 job will anonymize, with the day and the
 * guardians that go too. Only rows of this file are backdated and every read is narrowed to
 * this file's site (`x-site-id`): other files share the database.
 */
describe('F24 · students about to be anonymized (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let site: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    site = await fx.site(1);
    const staff = await fx.user('site', 'SITE_ADMIN', { sites: [site] });
    api.sessions.site = await login(app, staff.username);
    api.sessions.sys = await login(app, (await fx.user('sys', 'SYSTEM_ADMIN')).username);
    api.sessions.gen = await login(app, (await fx.user('gen', 'GENERAL_ADMIN')).username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const list = async (who = 'sys', query = '') => {
    const res = await api.call(who, 'get', `/retention/upcoming${query}`, site);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as RetentionUpcomingDto;
  };
  const leave = async (id: string, how: 'withdraw' | 'delete') => {
    const res =
      how === 'withdraw'
        ? await api.call('site', 'patch', `/students/${id}`).send({ status: 'WITHDRAWN' })
        : await api.call('site', 'delete', `/students/${id}`);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  };
  /** Left 2 years + `extra` days ago; announced `noticed` days ago (null = not yet). */
  const backdate = (id: string, extra: number, noticed: number | null) =>
    fx.db.student.update({
      where: { id },
      data: { leftAt: ago(730 + extra), purgeNoticeAt: noticed === null ? null : ago(noticed) },
    });

  it('is for the SYSTEM_ADMIN and the GENERAL_ADMIN only, and validates the page', async () => {
    expect((await api.call('site', 'get', '/retention/upcoming', site)).status).toBe(403);
    expect((await api.call('none', 'get', '/retention/upcoming')).status).toBe(401);
    expect((await list('gen')).items).toEqual([]);
    const bad = await api.call('sys', 'get', '/retention/upcoming?pageSize=500', site);
    expect(bad.status).toBe(400);
  });

  it('lists announced and about-to-be-announced students, in the order of the job', async () => {
    const only = newGuardian(fx.tag, { firstName: 'Unica' });
    const shared = newGuardian(fx.tag, { firstName: 'Compartida' });
    const due = await api.createStudent(
      'site',
      studentPayload(fx.tag, { guardians: [asNew(only), asNew(shared)] }),
    );
    const soon = await api.createStudent('site', studentPayload(fx.tag));
    const recent = await api.createStudent('site', studentPayload(fx.tag));
    // A brother who stays: the shared guardian is kept.
    await api.createStudent(
      'site',
      studentPayload(fx.tag, { guardians: [asExisting(shared.documentNumber)] }),
    );
    await leave(due.id, 'withdraw');
    await leave(soon.id, 'delete');
    await leave(recent.id, 'withdraw');
    await backdate(due.id, 5, 40); // 2 years over, notice 40 days old: due at the next run
    await backdate(soon.id, -10, null); // 2 years in 10 days, not announced yet

    const today = limaClock().date;
    const body = await list();
    expect(body.today).toBe(today);
    expect(body.total).toBe(2);
    expect(body.items.map((i) => i.id)).toEqual([due.id, soon.id]);
    const [first, second] = body.items as [
      RetentionUpcomingStudentDto,
      RetentionUpcomingStudentDto,
    ];

    expect(first).toMatchObject({
      firstName: due.firstName,
      documentMasked: maskDocument(due.documentNumber),
      site: { id: site },
      state: 'WITHDRAWN',
      noticedOn: limaClock(ago(40)).date,
    });
    expect(first.anonymizeOn <= today).toBe(true);
    expect(JSON.stringify(first)).not.toContain(due.documentNumber);
    // The guardian with no other child goes too; the one with a brother who stays is kept.
    const goes = Object.fromEntries(first.guardians.map((g) => [g.firstName, g.goesToo]));
    expect(goes).toEqual({ Unica: true, Compartida: false });

    // Not announced: the next run tells the admin and anonymizes 30 days later.
    expect(second).toMatchObject({ state: 'DELETED', noticedOn: null });
    expect(second.anonymizeOn).toBe(addDaysIso(today, 30));

    // Pages; another site sees nothing of this one.
    const page2 = await list('sys', '?page=2&pageSize=1');
    expect(page2.items.map((i) => i.id)).toEqual([soon.id]);
    const other = await fx.site(2);
    const elsewhere = await api.call('sys', 'get', '/retention/upcoming', other);
    expect((elsewhere.body as RetentionUpcomingDto).total).toBe(0);
  });

  it('a student who comes back leaves the list (the clock starts again)', async () => {
    const st = await api.createStudent('site', studentPayload(fx.tag));
    await leave(st.id, 'withdraw');
    await backdate(st.id, 1, 35);
    expect((await list()).items.map((i) => i.id)).toContain(st.id);
    const back = await api.call('site', 'patch', `/students/${st.id}`).send({ status: 'ACTIVE' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await list()).items.map((i) => i.id)).not.toContain(st.id);
  });
});
