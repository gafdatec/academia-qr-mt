import { addDaysIso, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toDbDate } from '../src/modules/people/people.mapper.js';
import { enrolledStudent } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { device } from './support/offline.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

interface Roster {
  full: boolean;
  cursor: string;
  site: { id: string };
  students: Array<{ id: string; qrVersion: number; enrollments: unknown[] }>;
  studentIds: string[];
  groups: Array<{ id: string; schedules: unknown[] }>;
  debts: Array<{ studentId: string }>;
  qrKey: { keyId: string };
}

describe('Offline roster (e2e)', () => {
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
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const get = (who: string, query: Record<string, string>, site?: string) =>
    api.call(who, 'get', `/offline/roster?${new URLSearchParams(query)}`, site);

  /** Pretends every row of this file's site was last touched an hour ago. */
  const age = async () => {
    await fx.db.$executeRaw`UPDATE students SET updated_at = now() - interval '1 hour'
      WHERE site_id = ${s1}::uuid`;
    await fx.db.$executeRaw`UPDATE enrollments e SET updated_at = now() - interval '1 hour'
      FROM students s WHERE s.id = e.student_id AND s.site_id = ${s1}::uuid`;
  };

  it('full roster: minimal student data, groups with slots, debts, QR key; no-store', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    const b = await enrolledStudent(api, fx, 'other');
    const today = limaToday();
    await fx.db.charge.createMany({
      data: [
        { dueDate: toDbDate(addDaysIso(today, -10)), amount: '80.00' },
        { dueDate: toDbDate(addDaysIso(today, 5)), amount: '80.00' },
      ].map((c) => ({
        ...c,
        studentId: a.student.id,
        siteId: s1,
        description: 'Mensualidad e2e',
        concept: 'MONTHLY_FEE' as const,
      })),
    });
    const dev = await device(api, 'site');
    const res = await get('site', { deviceId: dev });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Roster;
    expect(body.full).toBe(true);
    expect(body.site.id).toBe(s1);
    expect(body.studentIds).toContain(a.student.id);
    expect(body.studentIds).not.toContain(b.student.id);
    const mine = body.students.find((s) => s.id === a.student.id);
    expect(Object.keys(mine ?? {}).sort()).toEqual(
      [
        'documentNumber',
        'enrollments',
        'firstName',
        'hasPhoto',
        'id',
        'lastName',
        'qrRotatedAt',
        'qrVersion',
        'status',
      ].sort(),
    );
    expect(mine?.enrollments).toEqual([
      { groupId: a.group.id, status: 'ACTIVE', startDate: expect.any(String), leaves: [] },
    ]);
    expect(body.groups.find((g) => g.id === a.group.id)?.schedules).toMatchObject([
      { weekday: 'MONDAY', startTime: '16:00', endTime: '17:30' },
    ]);
    expect(body.debts.find((d) => d.studentId === a.student.id)).toEqual({
      studentId: a.student.id,
      overdueCharges: 1,
      overdueAmount: '80.00',
      nextDueDate: addDaysIso(today, 5),
    });
    const key = await api.call('site', 'get', '/qr/public-key');
    expect(body.qrKey).toEqual(key.body);
    expect(JSON.stringify(body)).not.toMatch(/guardian|email|phone|photoPath/i);
  });

  it('delta: only students changed since the cursor; ids list drives removals', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    const b = await enrolledStudent(api, fx, 'site');
    const c = await enrolledStudent(api, fx, 'site');
    const dev = await device(api, 'site');
    await age();
    const first = (await get('site', { deviceId: dev })).body as Roster;
    const quiet = (await get('site', { deviceId: dev, since: first.cursor })).body as Roster;
    expect(quiet.full).toBe(false);
    expect(quiet.students).toEqual([]);
    expect(quiet.studentIds).toEqual(first.studentIds);
    expect(quiet.groups.length).toBe(first.groups.length);

    await api.call('site', 'post', `/students/${a.student.id}/qr/rotate`).send({}).expect(200);
    await api
      .call('site', 'patch', `/enrollments/${b.enrollmentId}`)
      .send({ status: 'PAUSED' })
      .expect(200);
    // Soft delete (the API refuses it while the enrollment is open: not the point here).
    await fx.db.student.update({ where: { id: c.student.id }, data: { deletedAt: new Date() } });
    const delta = (await get('site', { deviceId: dev, since: quiet.cursor })).body as Roster;
    expect(delta.students.map((s) => s.id).sort()).toEqual([a.student.id, b.student.id].sort());
    expect(delta.students.find((s) => s.id === a.student.id)?.qrVersion).toBe(2);
    expect(delta.students.find((s) => s.id === b.student.id)?.enrollments).toMatchObject([
      { status: 'PAUSED' },
    ]);
    expect(delta.studentIds).not.toContain(c.student.id);

    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(((await get('site', { deviceId: dev, since: future })).body as Roster).full).toBe(true);
  });

  it('device and role rules', async () => {
    const dev = await device(api, 'site');
    const foreign = await device(api, 'other');
    const r1 = await get('site', { deviceId: foreign });
    expect([r1.status, r1.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    await fx.db.device.update({ where: { id: dev }, data: { revokedAt: new Date() } });
    const r2 = await get('site', { deviceId: dev });
    expect([r2.status, r2.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    const live = await device(api, 'site');
    expect((await get('site', { deviceId: live, siteId: s1 })).status).toBe(400);
    expect((await get('site', { deviceId: live }, s2)).body.code).toBe('SITE_FORBIDDEN');
    const general = await get('general', { deviceId: live }, s1);
    expect([general.status, general.body.code]).toEqual([403, 'FORBIDDEN']);
    const sysDev = await device(api, 'system', s1);
    expect((await get('system', { deviceId: sysDev })).body.code).toBe('SITE_REQUIRED');
    expect((await get('system', { deviceId: sysDev }, s1)).status).toBe(200);
    const e = await enrolledStudent(api, fx, 'site');
    const { session } = await familyLogin(fx, app, login, 'guardian', e.guardianId, 'g-roster');
    api.sessions.guardian = session;
    const family = await get('guardian', { deviceId: live });
    expect([family.status, family.body.code]).toEqual([403, 'FORBIDDEN']);
  });
});
