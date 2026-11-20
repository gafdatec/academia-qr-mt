import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QrSigner } from '../src/modules/qr/qr-signer.js';
import { classDay, enrolledStudent, qrOf, setLimaTime } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { device, lima, scanCmd, sync } from './support/offline.js';
import { Api, cleanupPeople } from './support/people.js';

describe('Offline sync: attendance commands (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  const day = classDay();
  const MIN = 60_000;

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

  it('applies a capture at its real time; resending the batch is a duplicate', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '18:30');
    const batch = [scanCmd(qr, lima(day.date, '16:05'))];
    const res = await sync(api, 'site', dev, lima(day.date, '18:30'), batch);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.summary).toEqual({ applied: 1, duplicate: 0, conflict: 0, rejected: 0 });
    const [r] = res.body.results;
    expect(r).toMatchObject({
      index: 0,
      clientRef: batch[0]?.clientRef,
      type: 'ATTENDANCE_SCAN',
      outcome: 'applied',
      code: null,
      capturedAt: lima(day.date, '16:05'),
      student: { id: e.student.id },
      attendance: {
        status: 'PRESENT',
        method: 'QR',
        sessionDate: day.date,
        checkedInAt: lima(day.date, '16:05'),
        capturedOffline: true,
      },
    });
    const row = await fx.db.attendance.findUniqueOrThrow({ where: { id: r.attendance.id } });
    expect(row).toMatchObject({ deviceId: dev, capturedOffline: true });
    expect(row.syncedAt?.toISOString()).toBe(lima(day.date, '18:30'));
    const email = await fx.db.emailOutbox.findFirstOrThrow({ where: { relatedId: row.id } });
    expect(email.payload).toMatchObject({ localTime: '16:05', sessionDate: day.date });

    const again = await sync(api, 'site', dev, lima(day.date, '18:31'), batch);
    expect(again.body.summary).toEqual({ applied: 0, duplicate: 1, conflict: 0, rejected: 0 });
    expect(again.body.results[0]).toMatchObject({
      outcome: 'duplicate',
      code: 'ALREADY_RECORDED',
      attendance: { id: row.id },
    });
    expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(1);
    const audits = await fx.db.auditLog.findMany({
      where: { action: 'OFFLINE_SYNC', entityId: dev },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map((a) => a.after)).toMatchObject([
      { commands: 1, applied: 1, appliedAttendanceIds: [row.id] },
      { commands: 1, duplicate: 1, appliedAttendanceIds: [] },
    ]);
    const d = await fx.db.device.findUniqueOrThrow({ where: { id: dev } });
    expect(d.lastSyncAt?.toISOString()).toBe(lima(day.date, '18:30'));
  });

  it('corrects the phone clock: 10 min behind → real time, lateness from the real time', async () => {
    const dev = await device(api, 'site');
    const behind = -10 * MIN;
    setLimaTime(app, day.date, '19:00');
    const a = await enrolledStudent(api, fx, 'site');
    const b = await enrolledStudent(api, fx, 'site');
    const res = await sync(api, 'site', dev, lima(day.date, '19:00', behind), [
      scanCmd(await qrOf(api, 'site', a.student.id), lima(day.date, '16:05', behind)),
      scanCmd(await qrOf(api, 'site', b.student.id), lima(day.date, '16:20', behind)),
    ]);
    expect(res.status).toBe(200);
    expect(res.body.clockSkewMs).toBe(10 * MIN);
    expect(
      res.body.results.map((r: { attendance: { status: string; checkedInAt: string } }) => [
        r.attendance.status,
        r.attendance.checkedInAt,
      ]),
    ).toEqual([
      ['PRESENT', lima(day.date, '16:05')],
      ['LATE', lima(day.date, '16:20')],
    ]);
  });

  it('two phones scanned the same student offline: the first capture wins', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const qr = await qrOf(api, 'site', e.student.id);
    const [d1, d2] = [await device(api, 'site'), await device(api, 'site2')];
    setLimaTime(app, day.date, '18:00');
    const first = await sync(api, 'site2', d2, lima(day.date, '18:00'), [
      scanCmd(qr, lima(day.date, '16:10')),
    ]);
    expect(first.body.results[0].outcome).toBe('applied');
    const second = await sync(api, 'site', d1, lima(day.date, '18:00'), [
      scanCmd(qr, lima(day.date, '16:02')),
    ]);
    expect(second.body.results[0]).toMatchObject({
      outcome: 'duplicate',
      code: 'ALREADY_RECORDED',
      attendance: { id: first.body.results[0].attendance.id },
    });
    expect(await fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(1);
  });

  it('one bad command never blocks the queue: rejected / conflict per command, in order', async () => {
    const ok = await enrolledStudent(api, fx, 'site');
    const late = await enrolledStudent(api, fx, 'site');
    const foreign = await enrolledStudent(api, fx, 'other');
    const dev = await device(api, 'site');
    setLimaTime(app, day.date, '18:00');
    const now = lima(day.date, '18:00');
    const forged = new QrSigner({
      QR_SIGNING_PRIVATE_KEY: Buffer.alloc(32, 7).toString('base64url'),
    } as never).payload(ok.student.id, 1);
    const res = await sync(api, 'site', dev, now, [
      scanCmd(await qrOf(api, 'site', ok.student.id), lima(day.date, '16:00')),
      scanCmd(forged, lima(day.date, '16:00')),
      { clientRef: 'not-a-uuid', type: 'ATTENDANCE_SCAN', capturedAt: now, payload: { qr: 'x' } },
      scanCmd(await qrOf(api, 'site', late.student.id), lima(day.date, '10:00')),
      scanCmd(await qrOf(api, 'other', foreign.student.id), lima(day.date, '16:00')),
      scanCmd(await qrOf(api, 'site', late.student.id), lima(day.date, '18:05')),
      scanCmd(
        await qrOf(api, 'site', late.student.id),
        new Date(Date.parse(now) - 73 * 3_600_000).toISOString(),
      ),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(
      res.body.results.map((r: { index: number; outcome: string; code: string }) => [
        r.index,
        r.outcome,
        r.code,
      ]),
    ).toEqual([
      [0, 'applied', null],
      [1, 'rejected', 'QR_INVALID'],
      [2, 'rejected', 'VALIDATION_FAILED'],
      [3, 'conflict', 'NO_CLASS_NOW'],
      [4, 'rejected', 'NOT_FOUND'],
      [5, 'rejected', 'OFFLINE_CAPTURE_IN_FUTURE'],
      [6, 'rejected', 'OFFLINE_CAPTURE_TOO_OLD'],
    ]);
    expect(res.body.results[2]).toMatchObject({ clientRef: 'not-a-uuid', type: 'ATTENDANCE_SCAN' });
    expect(res.body.results[3].student).toMatchObject({ id: late.student.id });
    expect(res.body.summary).toEqual({ applied: 1, duplicate: 0, conflict: 1, rejected: 5 });
    const note = await fx.db.notification.findFirst({
      where: {
        userId: (await fx.db.device.findUniqueOrThrow({ where: { id: dev } })).userId,
        type: 'SYSTEM',
      },
    });
    expect(note).toMatchObject({ title: 'Sincronización con conflictos', data: { conflicts: 1 } });
  });
});
