import { addDaysIso, limaToday, weekdayOf } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Enrolled, enrolledStudent } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

interface Entry {
  groupId: string;
  groupName: string;
  startTime: string | null;
  kind: string;
  reason?: string;
}
interface Cal {
  today: string;
  month: string;
  days: { date: string; entries: Entry[] }[];
  summary: Record<string, number | null>;
  makeups: { id: string; reason: string; status: string; cancelledOn: string }[];
}

describe('B35: student monthly calendar (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let a: Enrolled;
  let outsider: Enrolled;
  let mondays: string[]; // last four Mondays before today, newest first
  const today = limaToday();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    const [s1, s2] = [await fx.site(41), await fx.site(42)];
    const users = {
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
    a = await enrolledStudent(api, fx, 'site');
    outsider = await enrolledStudent(api, fx, 'site');
    api.sessions.guardian = (
      await familyLogin(fx, app, login, 'guardian', a.guardianId, 'guardian')
    ).session;
    api.sessions.stranger = (
      await familyLogin(fx, app, login, 'guardian', outsider.guardianId, 'stranger')
    ).session;

    let d = addDaysIso(today, -1);
    mondays = [];
    while (mondays.length < 4) {
      if (weekdayOf(d) === 'MONDAY') mondays.push(d);
      d = addDaysIso(d, -1);
    }
    const [present, absent, cancelled, leave] = mondays as [string, string, string, string];
    void absent;
    const db = fx.db;
    await db.attendance.create({
      data: {
        studentId: a.student.id,
        siteId: a.student.site.id,
        groupId: a.group.id,
        sessionDate: new Date(`${present}T00:00:00Z`),
        checkedInAt: new Date(`${present}T21:05:00Z`),
        status: 'PRESENT',
        method: 'MANUAL',
        notes: 'internal note',
      },
    });
    const cancellation = await db.classCancellation.create({
      data: {
        siteId: a.student.site.id,
        groupId: a.group.id,
        sessionDate: new Date(`${cancelled}T00:00:00Z`),
        reason: 'Lluvia intensa',
      },
    });
    await db.makeupCredit.create({
      data: {
        studentId: a.student.id,
        siteId: a.student.site.id,
        cancellationId: cancellation.id,
        expiresOn: new Date(`${addDaysIso(cancelled, 30)}T00:00:00Z`),
      },
    });
    await db.enrollmentLeave.create({
      data: {
        enrollmentId: a.enrollmentId,
        studentId: a.student.id,
        siteId: a.student.site.id,
        startDate: new Date(`${addDaysIso(leave, -1)}T00:00:00Z`),
        endDate: new Date(`${addDaysIso(leave, 1)}T00:00:00Z`),
        reason: 'Viaje',
      },
    });
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const get = (who: string, id: string, month: string) =>
    api.call(who, 'get', `/students/${id}/calendar?month=${month}`);
  const entryOn = async (who: string, date: string) => {
    const res = await get(who, a.student.id, date.slice(0, 7));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const cal = res.body as Cal;
    return { cal, entries: cal.days.find((d) => d.date === date)?.entries ?? [] };
  };

  it('staff in scope: present, absent, cancelled and leave days', async () => {
    const [present, absent, cancelled, leave] = mondays as [string, string, string, string];
    expect((await entryOn('site', present)).entries).toEqual([
      expect.objectContaining({ groupId: a.group.id, kind: 'PRESENT', startTime: '16:00' }),
    ]);
    expect((await entryOn('site', absent)).entries[0]?.kind).toBe('ABSENT');
    const c = await entryOn('site', cancelled);
    expect(c.entries[0]).toMatchObject({ kind: 'CANCELLED', reason: 'Lluvia intensa' });
    expect((await entryOn('site', leave)).entries[0]?.kind).toBe('LEAVE');
    expect(c.cal.makeups.find((m) => m.reason === 'Lluvia intensa')).toMatchObject({
      status: 'AVAILABLE',
      cancelledOn: cancelled,
    });
  });

  it('returns every day of the month and a consistent summary', async () => {
    const month = mondays[0]?.slice(0, 7) ?? '';
    const res = await get('site', a.student.id, month);
    const cal = res.body as Cal;
    const kinds = cal.days.flatMap((d) => d.entries.map((e) => e.kind));
    const count = (k: string) => kinds.filter((x) => x === k).length;
    expect(cal.month).toBe(month);
    expect(cal.today).toBe(today);
    expect(cal.days.length).toBeGreaterThanOrEqual(28);
    expect(cal.summary).toMatchObject({
      present: count('PRESENT'),
      absent: count('ABSENT'),
      cancelled: count('CANCELLED'),
      leave: count('LEAVE'),
    });
    expect(cal.summary.expected).toBe(count('PRESENT') + count('ABSENT'));
  });

  it('families see it without notes or recorder data; the default month is the current one', async () => {
    const res = await api.call('guardian', 'get', `/students/${a.student.id}/calendar`);
    expect(res.status).toBe(200);
    expect(res.body.month).toBe(today.slice(0, 7));
    const month = mondays[0]?.slice(0, 7) ?? '';
    const own = await get('guardian', a.student.id, month);
    expect(own.status).toBe(200);
    expect(JSON.stringify(own.body)).not.toMatch(/internal note|recordedBy|notes|deviceId/);
  });

  it('hides the student from other sites and unrelated guardians', async () => {
    const month = today.slice(0, 7);
    expect((await get('other', a.student.id, month)).status).toBe(404);
    expect((await get('stranger', a.student.id, month)).status).toBe(404);
    expect((await get('stranger', outsider.student.id, month)).status).toBe(200);
  });

  it('rejects malformed or out-of-range months', async () => {
    for (const bad of ['2026-13', '2026-1', 'abc', '1999-01', '2999-01']) {
      const res = await get('site', a.student.id, bad);
      expect([res.status, res.body.code, res.body.errors?.[0]?.path], bad).toEqual([
        400,
        'VALIDATION_FAILED',
        'month',
      ]);
    }
  });
});
