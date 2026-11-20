import { addDaysIso, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toDbDate } from '../src/modules/people/people.mapper.js';
import { enrolledStudent, setLimaTime, uuidv7 } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin } from './support/people.js';

const SECRET = 'cron-secret-b11-e2e-0123456789abcdefghijkl';

/** B11 · scheduled jobs: cron auth, in-app fee reminders, maintenance. */
describe('Notifications: scheduled jobs (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let siteAdminId: string;
  const today = limaToday();

  beforeAll(async () => {
    app = await createTestApp({ CRON_SECRET: SECRET });
    fx = new Fixtures(app);
    api = new Api(app);
    s1 = await fx.site(1);
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    siteAdminId = site.id;
    api.sessions.site = await login(app, site.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const cron = (path: string, secret = SECRET) =>
    api.call('none', 'post', `/cron/${path}`).set('Authorization', `Bearer ${secret}`);

  it('every job: 401 with a wrong secret, 503 when no secret is configured', async () => {
    for (const job of ['email', 'reminders', 'maintenance']) {
      const wrong = await cron(job, 'wrong-secret-0123456789abcdefghijklmnop');
      expect([job, wrong.status, wrong.body.code]).toEqual([job, 401, 'UNAUTHORIZED']);
    }
    const plain = await createTestApp();
    try {
      const res = await new Api(plain).call('none', 'post', '/cron/reminders');
      expect([res.status, res.body.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    } finally {
      await plain.close();
    }
  });

  it('reminders: due soon once, overdue the first day and weekly, one site summary a day', async () => {
    const e = await enrolledStudent(api, fx, 'site');
    const { userId } = await familyLogin(fx, app, login, 'guardian', e.guardianId, `gr-${fx.tag}`);
    const charge = (dueDate: string, description: string) =>
      fx.db.charge.create({
        data: {
          studentId: e.student.id,
          siteId: s1,
          description,
          amount: '170.00',
          dueDate: toDbDate(dueDate),
          concept: 'MONTHLY_FEE',
        },
        select: { id: true },
      });
    const soon = await charge(addDaysIso(today, 2), `Por vencer ${fx.tag}`);
    const late = await charge(addDaysIso(today, -3), `Vencida ${fx.tag}`);
    await charge(addDaysIso(today, 10), `Lejana ${fx.tag}`); // outside the 3-day window

    setLimaTime(app, today, '08:00');
    const run = await cron('reminders');
    expect(run.status).toBe(200);
    expect(run.body.today).toBe(today);
    const mine = () =>
      fx.db.notification.findMany({
        where: { userId },
        select: { type: true, body: true, data: true, dedupeKey: true },
        orderBy: { createdAt: 'asc' },
      });
    let notes = await mine();
    expect(notes.map((n) => n.type).sort()).toEqual(['PAYMENT_DUE_SOON', 'PAYMENT_OVERDUE']);
    expect(notes.find((n) => n.type === 'PAYMENT_DUE_SOON')?.data).toMatchObject({
      chargeId: soon.id,
      studentId: e.student.id,
    });
    expect(notes.find((n) => n.type === 'PAYMENT_OVERDUE')?.body).toContain('S/ 170.00');
    const summary = () =>
      fx.db.notification.count({ where: { userId: siteAdminId, title: 'Resumen de cuotas' } });
    expect(await summary()).toBe(1);

    // Same day again: nothing new (idempotent).
    await cron('reminders');
    expect(await mine()).toHaveLength(2);
    expect(await summary()).toBe(1);

    // 7 days later: the weekly overdue reminder for the late charge, a new daily summary.
    setLimaTime(app, addDaysIso(today, 7), '08:00');
    await cron('reminders');
    notes = await mine();
    const overdue = notes.filter((n) => n.type === 'PAYMENT_OVERDUE').map((n) => n.dedupeKey);
    // late: first overdue week + the weekly reminder; soon: now overdue too (its first week).
    expect(overdue.sort()).toEqual(
      [
        `overdue:${late.id}:w0:${userId}`,
        `overdue:${late.id}:w1:${userId}`,
        `overdue:${soon.id}:w0:${userId}`,
      ].sort(),
    );
    expect(await summary()).toBe(2);

    // Paid charges stop reminding.
    await fx.db.charge.updateMany({
      where: { studentId: e.student.id },
      data: { status: 'PAID', amountPaid: '170.00' },
    });
    const before = (await mine()).length;
    setLimaTime(app, addDaysIso(today, 14), '08:00');
    await cron('reminders');
    expect(await mine()).toHaveLength(before);
  });

  it('maintenance: reset links cleared, expired sessions and tokens purged, old rows deleted', async () => {
    const u = await fx.user('maint', 'SITE_ADMIN');
    const old = new Date(Date.now() - 100 * 86_400_000);
    const older = new Date(Date.now() - 200 * 86_400_000);
    const expired = await fx.db.session.create({
      data: {
        userId: u.id,
        refreshTokenHash: `e2e-${uuidv7()}`,
        familyId: uuidv7(),
        expiresAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });
    const live = await fx.db.session.create({
      data: {
        userId: u.id,
        refreshTokenHash: `e2e-${uuidv7()}`,
        familyId: uuidv7(),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const token = await fx.db.passwordResetToken.create({
      data: {
        userId: u.id,
        tokenHash: `e2e-${uuidv7()}`,
        expiresAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });
    const reset = (status: 'SENT' | 'PENDING', createdAt = new Date()) =>
      fx.db.emailOutbox.create({
        data: {
          template: 'PASSWORD_RESET',
          toEmail: u.email ?? '',
          subject: 'Restablece tu contraseña',
          payload: {
            firstName: 'E2E',
            resetUrl: 'http://localhost:3000/x?token=t',
            expiresInMinutes: 30,
          },
          idempotencyKey: `e2e-reset:${uuidv7()}`,
          status,
          sentAt: status === 'SENT' ? new Date() : null,
          createdAt,
          relatedId: u.id,
        },
        select: { id: true },
      });
    const sent = await reset('SENT');
    const stale = await reset('PENDING', new Date(Date.now() - 3_600_000));
    const fresh = await reset('PENDING');
    const ancient = await fx.db.emailOutbox.create({
      data: {
        template: 'ATTENDANCE_CONFIRMATION',
        toEmail: 'old@example.com',
        subject: 'Viejo',
        payload: {},
        idempotencyKey: `e2e-old:${uuidv7()}`,
        status: 'SENT',
        sentAt: old,
        createdAt: old,
      },
      select: { id: true },
    });
    const readOld = await fx.db.notification.create({
      data: {
        userId: u.id,
        type: 'SYSTEM',
        title: 'Vieja',
        body: 'x',
        readAt: older,
        createdAt: older,
      },
    });
    const unreadNew = await fx.db.notification.create({
      data: { userId: u.id, type: 'SYSTEM', title: 'Nueva', body: 'x' },
    });

    const res = await cron('maintenance');
    expect(res.status).toBe(200);
    for (const key of [
      'resetLinksCleared',
      'sessionsDeleted',
      'resetTokensDeleted',
      'emailsDeleted',
      'notificationsDeleted',
    ]) {
      expect([key, res.body[key] >= 1]).toEqual([key, true]);
    }
    expect(await fx.db.session.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(await fx.db.session.findUnique({ where: { id: live.id } })).not.toBeNull();
    expect(await fx.db.passwordResetToken.findUnique({ where: { id: token.id } })).toBeNull();
    const rows = await fx.db.emailOutbox.findMany({
      where: { id: { in: [sent.id, stale.id, fresh.id, ancient.id] } },
      select: { id: true, status: true, payload: true },
    });
    const by = new Map(rows.map((r) => [r.id, r]));
    expect(by.get(sent.id)?.payload).not.toHaveProperty('resetUrl');
    expect(by.get(stale.id)).toMatchObject({ status: 'CANCELLED' });
    expect(by.get(stale.id)?.payload).not.toHaveProperty('resetUrl');
    expect(by.get(fresh.id)).toMatchObject({ status: 'PENDING' });
    expect(by.get(fresh.id)?.payload).toHaveProperty('resetUrl');
    expect(by.has(ancient.id)).toBe(false);
    expect(await fx.db.notification.findUnique({ where: { id: readOld.id } })).toBeNull();
    expect(await fx.db.notification.findUnique({ where: { id: unreadNew.id } })).not.toBeNull();
  });
});
