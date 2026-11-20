import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DebtService } from '../src/modules/attendance/debt.service.js';
import { QrSigner } from '../src/modules/qr/qr-signer.js';
import {
  classDay,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople } from './support/people.js';

describe('Attendance: QR scan (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    s1 = await fx.site(1);
    const s2 = await fx.site(2);
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('on time → RECORDED PRESENT; one outbox email per student and day; repeat → ALREADY_RECORDED', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '16:05');
    const res = await scan(api, 'site', qr);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      result: 'RECORDED',
      student: { id: e.student.id, firstName: 'Alumno', photoUrl: null },
      debt: { hasOverdue: false, overdueCharges: 0, overdueAmount: '0.00' },
      attendance: {
        status: 'PRESENT',
        method: 'QR',
        sessionDate: day.date,
        group: { id: e.group.id },
        schedule: { startTime: '16:00', endTime: '17:30' },
        hadOverdueDebt: false,
      },
    });
    const id = res.body.attendance.id as string;
    const outbox = await fx.db.emailOutbox.findMany({ where: { relatedId: id } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      template: 'ATTENDANCE_CONFIRMATION',
      status: 'PENDING',
      idempotencyKey: `attendance-day:${e.student.id}:${day.date}`,
      payload: { localTime: '16:05', status: 'PRESENT', sessionDate: day.date },
    });

    setLimaTime(app, day.date, '16:30');
    const again = await scan(api, 'site', qr);
    expect([again.status, again.body.result, again.body.attendance.id]).toEqual([
      200,
      'ALREADY_RECORDED',
      id,
    ]);
    expect(await fx.db.emailOutbox.count({ where: { relatedId: id } })).toBe(1);
  });

  it('after start + tolerance → LATE; same clientRef replays, another student → conflict', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    const b = await enrolledStudent(api, fx, 'site', undefined, a.group);
    setLimaTime(app, day.date, '16:16');
    const clientRef = uuidv7();
    const first = await scan(api, 'site', await qrOf(api, 'site', a.student.id), { clientRef });
    expect([first.body.result, first.body.attendance.status]).toEqual(['RECORDED', 'LATE']);
    const replay = await scan(api, 'site', await qrOf(api, 'site', a.student.id), { clientRef });
    expect([replay.body.result, replay.body.attendance.id]).toEqual([
      'ALREADY_RECORDED',
      first.body.attendance.id,
    ]);
    const clash = await scan(api, 'site', await qrOf(api, 'site', b.student.id), { clientRef });
    expect([clash.status, clash.body.code]).toEqual([409, 'CLIENT_REF_CONFLICT']);
  });

  it('outside the window → 409 NO_CLASS_NOW with today’s slots; PAUSED → 409 ENROLLMENT_PAUSED (B13)', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '15:29');
    const early = await scan(api, 'site', qr);
    expect([early.status, early.body.code]).toEqual([409, 'NO_CLASS_NOW']);
    expect(early.body.student).toMatchObject({ id: e.student.id, firstName: 'Alumno' });
    expect(early.body.todaySlots).toEqual([
      { groupId: e.group.id, groupName: e.group.name, startTime: '16:00', endTime: '17:30' },
    ]);
    setLimaTime(app, day.date, '17:31');
    expect((await scan(api, 'site', qr)).body.code).toBe('NO_CLASS_NOW');

    const paused = await api
      .call('site', 'patch', `/enrollments/${e.enrollmentId}`)
      .send({ status: 'PAUSED' });
    expect(paused.status).toBe(200);
    setLimaTime(app, day.date, '16:05');
    const res = await scan(api, 'site', qr);
    expect([res.status, res.body.code, res.body.student.id]).toEqual([
      409,
      'ENROLLMENT_PAUSED',
      e.student.id,
    ]);
  });

  it('forged, malformed or foreign-key QRs → 400 QR_INVALID; rotated → 409 QR_REVOKED', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '16:05');
    const i = qr.length - 40; // inside the signature
    const flip = `${qr.slice(0, i)}${qr[i] === 'A' ? 'B' : 'A'}${qr.slice(i + 1)}`;
    const foreign = new QrSigner({
      QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
    } as never).payload(e.student.id, 1);
    for (const bad of [flip, 'hola', qr.replace('.1.', '.2.'), foreign]) {
      const res = await scan(api, 'site', bad);
      expect([res.status, res.body.code], bad).toEqual([400, 'QR_INVALID']);
    }
    const rotated = await api.call('site', 'post', `/students/${e.student.id}/qr/rotate`).send({});
    expect(rotated.status).toBe(200);
    const old = await scan(api, 'site', qr);
    expect([old.status, old.body.code, old.body.student?.id]).toEqual([
      409,
      'QR_REVOKED',
      e.student.id,
    ]);
    const fresh = await scan(api, 'site', rotated.body.payload);
    expect(fresh.body.result).toBe('RECORDED');
  });

  it('scope: another site → 404; SYSTEM needs x-site-id; read-only and families → 403', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '16:05');
    expect((await scan(api, 'other', qr)).status).toBe(404);
    const noSite = await scan(api, 'system', qr);
    expect([noSite.status, noSite.body.code]).toEqual([400, 'SITE_REQUIRED']);
    const ro = await scan(api, 'general', qr);
    expect([ro.status, ro.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    const sys = await api
      .call('system', 'post', '/attendance/scan', s1)
      .send({ qr, clientRef: uuidv7() });
    expect([sys.status, sys.body.result]).toEqual([200, 'RECORDED']);
    expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(1);
  });

  it('inactive student → 409 STUDENT_NOT_ACTIVE; v4 clientRef or extra fields → 400', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    setLimaTime(app, day.date, '16:05');
    const v4 = await api
      .call('site', 'post', '/attendance/scan')
      .send({ qr, clientRef: '9b2c6f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f' });
    expect(v4.status).toBe(400);
    expect((await scan(api, 'site', qr, { status: 'PRESENT' })).status).toBe(400);
    await fx.db.student.update({ where: { id: e.student.id }, data: { status: 'SUSPENDED' } });
    const res = await scan(api, 'site', qr);
    expect([res.status, res.body.code]).toEqual([409, 'STUDENT_NOT_ACTIVE']);
    expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(0);
  });

  it('B8-01: a rotation or suspension committed during the scan is re-checked under the lock', async () => {
    const debts = app.get(DebtService);
    const original = debts.summary.bind(debts);
    setLimaTime(app, day.date, '16:05');
    for (const change of [{ qrVersion: { increment: 1 } }, { status: 'SUSPENDED' as const }]) {
      const e = await enrolledStudent(api, fx, 'site');
      const qr = await qrOf(api, 'site', e.student.id);
      // Runs after the first (unlocked) read and before the transaction: simulates another
      // phone rotating the QR / staff suspending the student at that exact moment.
      vi.spyOn(debts, 'summary').mockImplementationOnce(async (...args) => {
        await fx.db.student.update({ where: { id: e.student.id }, data: change });
        return original(...args);
      });
      const res = await scan(api, 'site', qr);
      const expected = 'qrVersion' in change ? 'QR_REVOKED' : 'STUDENT_NOT_ACTIVE';
      expect([res.status, res.body.code]).toEqual([409, expected]);
      expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(0);
    }
  });
});
