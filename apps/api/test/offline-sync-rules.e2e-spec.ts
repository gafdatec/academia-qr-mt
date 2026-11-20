import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ManualAttendanceService } from '../src/modules/attendance/manual-attendance.service.js';
import { classDay, enrolledStudent, qrOf, setLimaTime, uuidv7 } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { device, lima, manualCmd, scanCmd, sync } from './support/offline.js';
import { Api, cleanupPeople } from './support/people.js';

describe('Offline sync: QR rotation, enrollments, manual records, devices (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const users = {
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      site2: await fx.user('site2', 'SITE_ADMIN', { sites: [s1] }),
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

  it('a QR rotated after the capture is accepted; one rotated before it is a conflict', async () => {
    const dev = await device(api, 'site');
    const after = await enrolledStudent(api, fx, 'site');
    const before = await enrolledStudent(api, fx, 'site');
    const oldAfter = await qrOf(api, 'site', after.student.id);
    const oldBefore = await qrOf(api, 'site', before.student.id);
    setLimaTime(app, day.date, '15:00');
    await api.call('site', 'post', `/students/${before.student.id}/qr/rotate`).send({}).expect(200);
    vi.restoreAllMocks();
    setLimaTime(app, day.date, '17:00');
    await api.call('site', 'post', `/students/${after.student.id}/qr/rotate`).send({}).expect(200);
    vi.restoreAllMocks();
    setLimaTime(app, day.date, '18:00');
    const res = await sync(api, 'site', dev, lima(day.date, '18:00'), [
      scanCmd(oldAfter, lima(day.date, '16:05')),
      scanCmd(oldBefore, lima(day.date, '16:05')),
    ]);
    expect(
      res.body.results.map((r: { outcome: string; code: string }) => [r.outcome, r.code]),
    ).toEqual([
      ['applied', null],
      ['conflict', 'QR_REVOKED'],
    ]);
  });

  it('an enrollment ended AFTER the capture instant still counts, ended before = conflict (B13); paused = conflict', async () => {
    const dev = await device(api, 'site');
    const ended = await enrolledStudent(api, fx, 'site');
    const paused = await enrolledStudent(api, fx, 'site');
    const endedBefore = await enrolledStudent(api, fx, 'site');
    // Ended at 17:00 of the class day: the 16:05 capture was taken while still enrolled.
    await fx.db.$executeRaw`UPDATE enrollments SET status = 'ENDED', end_date = ${day.date}::date,
      ended_at = ${lima(day.date, '17:00')}::timestamptz WHERE id = ${ended.enrollmentId}::uuid`;
    // Ended at 15:00 the same day ("Finalizar matrícula" and then the saved QR is shown).
    await fx.db.$executeRaw`UPDATE enrollments SET status = 'ENDED', end_date = ${day.date}::date,
      ended_at = ${lima(day.date, '15:00')}::timestamptz
      WHERE id = ${endedBefore.enrollmentId}::uuid`;
    await fx.db.enrollment.update({
      where: { id: paused.enrollmentId },
      data: { status: 'PAUSED' },
    });
    setLimaTime(app, day.date, '18:00');
    const res = await sync(api, 'site', dev, lima(day.date, '18:00'), [
      scanCmd(await qrOf(api, 'site', ended.student.id), lima(day.date, '16:05')),
      scanCmd(await qrOf(api, 'site', paused.student.id), lima(day.date, '16:05')),
      scanCmd(await qrOf(api, 'site', endedBefore.student.id), lima(day.date, '16:05')),
    ]);
    expect(
      res.body.results.map((r: { outcome: string; code: string }) => [r.outcome, r.code]),
    ).toEqual([
      ['applied', null],
      ['conflict', 'ENROLLMENT_PAUSED'],
      ['conflict', 'STUDENT_NOT_ENROLLED'],
    ]);
  });

  it('manual records offline: date and time of the capture, audited; duplicates detected', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '20:00');
    const cmd = manualCmd(
      { studentId: e.student.id, groupId: e.group.id, notes: 'Olvidó el celular' },
      lima(day.date, '16:12'),
    );
    const res = await sync(api, 'site', dev, lima(day.date, '20:00'), [cmd]);
    expect(res.body.results[0]).toMatchObject({
      type: 'ATTENDANCE_MANUAL',
      outcome: 'applied',
      attendance: {
        method: 'MANUAL',
        sessionDate: day.date,
        checkedInAt: lima(day.date, '16:12'),
        capturedOffline: true,
        notes: 'Olvidó el celular',
      },
    });
    const id = res.body.results[0].attendance.id;
    expect(await fx.db.auditLog.count({ where: { entityId: id, action: 'CREATE' } })).toBe(1);
    expect((await fx.db.attendance.findUniqueOrThrow({ where: { id } })).deviceId).toBe(dev);

    const replay = await sync(api, 'site', dev, lima(day.date, '20:01'), [
      cmd,
      manualCmd({ studentId: e.student.id, groupId: e.group.id }, lima(day.date, '16:30')),
    ]);
    expect(
      replay.body.results.map(
        (r: { outcome: string; code: string; attendance: { id: string } }) => [
          r.outcome,
          r.code,
          r.attendance.id,
        ],
      ),
    ).toEqual([
      ['duplicate', 'ALREADY_RECORDED', id],
      ['duplicate', 'ATTENDANCE_ALREADY_RECORDED', id],
    ]);
  });

  it('device rules: revoked, foreign or unknown → 403; schema and role limits', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const cmd = scanCmd(await qrOf(api, 'site', e.student.id), lima(day.date, '16:05'));
    setLimaTime(app, day.date, '18:00');
    const now = lima(day.date, '18:00');
    const mine = await device(api, 'site');
    const theirs = await device(api, 'site2');
    for (const dev of [theirs, '0190f1d2-8a6b-7c3d-9e4f-0123456789ab']) {
      const res = await sync(api, 'site', dev, now, [cmd]);
      expect([res.status, res.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    }
    await fx.db.device.update({ where: { id: mine }, data: { revokedAt: new Date() } });
    const revoked = await sync(api, 'site', mine, now, [cmd]);
    expect([revoked.status, revoked.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(0);

    const live = await device(api, 'site');
    const tooMany = await sync(
      api,
      'site',
      live,
      now,
      Array.from({ length: 101 }, () => cmd),
    );
    expect([tooMany.status, tooMany.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const extra = await api
      .call('site', 'post', '/offline/sync')
      .send({ deviceId: live, deviceNow: now, commands: [cmd], siteId: s2 });
    expect(extra.status).toBe(400);
    const otherSite = await sync(api, 'site', live, now, [cmd], s2);
    expect([otherSite.status, otherSite.body.code]).toEqual([403, 'SITE_FORBIDDEN']);
  });

  it('B9-02: a device revoked during the batch stops it before the next command (manual too)', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    const b = await enrolledStudent(api, fx, 'site');
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '18:00');
    const manual = app.get(ManualAttendanceService);
    const original = manual.create.bind(manual);
    // Revokes the device right after the first command was applied (another admin, same moment).
    vi.spyOn(manual, 'create').mockImplementationOnce(async (...args) => {
      const out = await original(...args);
      await fx.db.device.update({ where: { id: dev }, data: { revokedAt: new Date() } });
      return out;
    });
    const res = await sync(api, 'site', dev, lima(day.date, '18:00'), [
      manualCmd({ studentId: a.student.id, groupId: a.group.id }, lima(day.date, '16:05')),
      manualCmd({ studentId: b.student.id, groupId: b.group.id }, lima(day.date, '16:06')),
    ]);
    expect([res.status, res.body.code]).toEqual([403, 'DEVICE_REVOKED']);
    expect(await fx.db.attendance.count({ where: { studentId: a.student.id } })).toBe(1);
    expect(await fx.db.attendance.count({ where: { studentId: b.student.id } })).toBe(0);
    const audit = await fx.db.auditLog.findFirstOrThrow({
      where: { action: 'OFFLINE_SYNC', entityId: dev },
    });
    expect(audit.after).toMatchObject({ commands: 1, applied: 1 });
    const d = await fx.db.device.findUniqueOrThrow({ where: { id: dev } });
    expect(d.lastSyncAt).toBeNull();
  });

  it('foreign student or group in a manual command, reused clientRef in a batch → rejected', async () => {
    const mine = await enrolledStudent(api, fx, 'site');
    const mine2 = await enrolledStudent(api, fx, 'site');
    const theirs = await enrolledStudent(api, fx, 'other');
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '18:00');
    const ref = uuidv7();
    const res = await sync(api, 'site', dev, lima(day.date, '18:00'), [
      manualCmd(
        { studentId: theirs.student.id, groupId: theirs.group.id },
        lima(day.date, '16:01'),
      ),
      manualCmd({ studentId: mine.student.id, groupId: theirs.group.id }, lima(day.date, '16:02')),
      scanCmd(await qrOf(api, 'site', mine.student.id), lima(day.date, '16:03'), ref),
      scanCmd(await qrOf(api, 'site', mine2.student.id), lima(day.date, '16:04'), ref),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(
      res.body.results.map((r: { outcome: string; code: string; attendance: unknown }) => [
        r.outcome,
        r.code,
        r.attendance === null,
      ]),
    ).toEqual([
      ['rejected', 'NOT_FOUND', true],
      ['rejected', 'NOT_FOUND', true],
      ['applied', null, false],
      ['rejected', 'CLIENT_REF_CONFLICT', true],
    ]);
    expect(await fx.db.attendance.count({ where: { studentId: theirs.student.id } })).toBe(0);
    expect(await fx.db.attendance.count({ where: { studentId: mine2.student.id } })).toBe(0);
  });
});
