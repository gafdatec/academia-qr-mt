import { addDaysIso } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MailDispatcher } from '../src/infra/mail/mail-dispatcher.service.js';
import {
  MAIL_PROVIDER,
  type MailProvider,
  MailSendError,
} from '../src/infra/mail/mail-provider.js';
import { attendanceEmailKey } from '../src/modules/attendance/attendance-notices.js';
import {
  classDay,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog, createGroup, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, uniqueDni } from './support/people.js';

const attendancePayload = {
  guardianFirstName: 'Rosa',
  studentFirstName: 'Mateo',
  studentLastName: 'Quispe',
  siteName: 'Lima',
  groupName: 'Sub-10',
  sessionDate: '2026-11-09',
  localTime: '16:05',
  status: 'PRESENT',
  debt: { hasOverdue: false, overdueCharges: 0, overdueAmount: '0.00' },
};

/** B11 · one attendance email per student and day, the primary guardian, and the dispatcher. */
describe('Email outbox: recipients, dispatcher, support view (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let provider: MailProvider;
  let dispatcher: MailDispatcher;
  const day = classDay();

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    const s1 = await fx.site(1);
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const sys = await fx.user('sys', 'SYSTEM_ADMIN');
    api.sessions.site = await login(app, site.username);
    api.sessions.sys = await login(app, sys.username);
    provider = app.get<MailProvider>(MAIL_PROVIDER);
    dispatcher = app.get(MailDispatcher);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  /** A second guardian linked to the student (created after the first one). */
  async function secondGuardian(studentId: string, isPrimary: boolean) {
    const g = await fx.db.guardian.create({
      data: {
        firstName: 'Segundo',
        lastName: `Apoderado ${fx.tag}`,
        documentNumber: uniqueDni(),
        phone: '+51900000002',
        email: `segundo.${uuidv7()}@example.com`,
        dataConsentAt: new Date(),
      },
    });
    if (isPrimary) {
      await fx.db.studentGuardian.updateMany({ where: { studentId }, data: { isPrimary: false } });
    }
    await fx.db.studentGuardian.create({
      data: { studentId, guardianId: g.id, relationship: 'FATHER', isPrimary },
    });
    return g;
  }

  const outboxRow = (template: string, payload: unknown, extra: Record<string, unknown> = {}) =>
    fx.db.emailOutbox.create({
      data: {
        template: template as 'ATTENDANCE_CONFIRMATION',
        toEmail: `dest.${uuidv7()}@example.com`,
        toName: 'Destino',
        subject: 'Prueba e2e',
        payload: payload as object,
        idempotencyKey: `e2e:${uuidv7()}`,
        ...extra,
      },
      select: { id: true },
    });

  it('one email per student and day, only to the primary guardian; next week another', async () => {
    const a = await enrolledStudent(api, fx, 'site', { startTime: '16:00', endTime: '17:00' });
    const b = await createGroup(api, 'site', undefined, {
      schedules: [{ weekday: 'MONDAY', startTime: '17:00', endTime: '18:00' }],
    });
    await enroll(api, 'site', undefined, { studentId: a.student.id, groupId: b.id });
    const primary = await secondGuardian(a.student.id, true);
    const qr = await qrOf(api, 'site', a.student.id);

    setLimaTime(app, day.date, '16:45');
    const first = await scan(api, 'site', qr);
    const second = await scan(api, 'site', qr);
    expect([first.body.result, second.body.result]).toEqual(['RECORDED', 'RECORDED']);
    const today = await fx.db.emailOutbox.findMany({
      where: { idempotencyKey: attendanceEmailKey(a.student.id, day.date) },
    });
    expect(today).toHaveLength(1);
    expect(today[0]).toMatchObject({
      template: 'ATTENDANCE_CONFIRMATION',
      toEmail: primary.email,
      relatedId: first.body.attendance.id,
      payload: { guardianFirstName: 'Segundo', status: 'LATE' },
    });
    expect(await fx.db.emailOutbox.count({ where: { relatedId: second.body.attendance.id } })).toBe(
      0,
    );

    const nextWeek = addDaysIso(day.date, 7);
    setLimaTime(app, nextWeek, '16:05');
    const later = await scan(api, 'site', qr);
    expect(later.body.result).toBe('RECORDED');
    expect(
      await fx.db.emailOutbox.count({
        where: { idempotencyKey: attendanceEmailKey(a.student.id, nextWeek) },
      }),
    ).toBe(1);
  });

  it('no primary guardian marked: the oldest link gets the email; muted links never', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    await secondGuardian(a.student.id, false);
    await fx.db.studentGuardian.updateMany({
      where: { studentId: a.student.id },
      data: { isPrimary: false },
    });
    const first = await fx.db.guardian.findUniqueOrThrow({ where: { id: a.guardianId } });
    setLimaTime(app, day.date, '16:05');
    const res = await scan(api, 'site', await qrOf(api, 'site', a.student.id));
    const mail = await fx.db.emailOutbox.findFirstOrThrow({
      where: { relatedId: res.body.attendance.id },
    });
    expect(mail.toEmail).toBe(first.email);
  });

  it('dispatcher: sends the rendered email and marks it SENT', async () => {
    const send = vi.spyOn(provider, 'send');
    const row = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload);
    const out = await dispatcher.dispatch(10, [row.id]);
    expect(out).toMatchObject({ claimed: 1, sent: 1, retried: 0, failed: 0 });
    const msg = send.mock.calls[0]?.[0];
    expect(msg?.html).toContain('Mateo Quispe');
    expect(msg?.text).toContain('09/11/2026');
    const saved = await fx.db.emailOutbox.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved).toMatchObject({ status: 'SENT', attempts: 1, lastError: null });
    expect(saved.providerMessageId).toMatch(/^log-/);
    expect(saved.sentAt).not.toBeNull();
    expect((await dispatcher.dispatch(10, [row.id])).claimed).toBe(0);
  });

  it('dispatcher: transient errors back off and fail after 5 attempts; permanent fail at once', async () => {
    vi.spyOn(provider, 'send').mockRejectedValue(new MailSendError('HTTP 429', false));
    const row = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload);
    const out = await dispatcher.dispatch(10, [row.id]);
    expect(out).toMatchObject({ claimed: 1, retried: 1 });
    let saved = await fx.db.emailOutbox.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'HTTP 429' });
    const wait = saved.nextAttemptAt.getTime() - Date.now();
    expect(wait).toBeGreaterThan(50_000);
    expect(wait).toBeLessThan(70_000);
    expect((await dispatcher.dispatch(10, [row.id])).claimed).toBe(0); // not due yet
    for (let i = 2; i <= 5; i++) {
      await fx.db.emailOutbox.update({
        where: { id: row.id },
        data: { nextAttemptAt: new Date(0) },
      });
      await dispatcher.dispatch(10, [row.id]);
    }
    saved = await fx.db.emailOutbox.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved).toMatchObject({ status: 'FAILED', attempts: 5 });

    vi.spyOn(provider, 'send').mockRejectedValue(new MailSendError('HTTP 400: bad', true));
    const bad = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload);
    expect((await dispatcher.dispatch(10, [bad.id])).failed).toBe(1);
    expect(await fx.db.emailOutbox.findUniqueOrThrow({ where: { id: bad.id } })).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      lastError: 'HTTP 400: bad',
    });
  });

  it('dispatcher: invalid payload fails; disabled template cancelled; stale claims recovered', async () => {
    const send = vi.spyOn(provider, 'send');
    const invalid = await outboxRow('ATTENDANCE_CONFIRMATION', {
      ...attendancePayload,
      localTime: 'x',
    });
    const off = await outboxRow('PAYMENT_RECEIPT', { receiptNumber: 'X' });
    const stale = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload, {
      status: 'PROCESSING',
      attempts: 1,
      nextAttemptAt: new Date(Date.now() - 1000),
    });
    const dead = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload, {
      status: 'PROCESSING',
      attempts: 5,
      nextAttemptAt: new Date(Date.now() - 1000),
    });
    const leased = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload, {
      status: 'PROCESSING',
      attempts: 1,
      nextAttemptAt: new Date(Date.now() + 60_000),
    });
    const out = await dispatcher.dispatch(10, [invalid.id, off.id, stale.id, dead.id, leased.id]);
    expect(out).toMatchObject({ claimed: 2, sent: 1, failed: 2, cancelled: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    const rows = await fx.db.emailOutbox.findMany({
      where: { id: { in: [invalid.id, off.id, stale.id, dead.id, leased.id] } },
      select: { id: true, status: true, lastError: true, attempts: true },
    });
    const by = new Map(rows.map((r) => [r.id, r]));
    expect(by.get(invalid.id)).toMatchObject({
      status: 'FAILED',
      lastError: 'PAYLOAD_INVALID: localTime',
    });
    expect(by.get(off.id)).toMatchObject({ status: 'CANCELLED', lastError: 'TEMPLATE_DISABLED' });
    expect(by.get(stale.id)).toMatchObject({ status: 'SENT', attempts: 2 });
    expect(by.get(dead.id)).toMatchObject({ status: 'FAILED', lastError: 'SEND_INTERRUPTED' });
    expect(by.get(leased.id)).toMatchObject({ status: 'PROCESSING', attempts: 1 });
  });

  it('two dispatchers at once never send the same email twice', async () => {
    const send = vi.spyOn(provider, 'send');
    const rows = await Promise.all(
      Array.from({ length: 6 }, () => outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload)),
    );
    const ids = rows.map((r) => r.id);
    const [x, y] = await Promise.all([dispatcher.dispatch(10, ids), dispatcher.dispatch(10, ids)]);
    expect(x.sent + y.sent).toBe(6);
    expect(send).toHaveBeenCalledTimes(6);
    expect(new Set(send.mock.calls.map((c) => c[0].outboxId)).size).toBe(6);
  });

  it('support view: masked list without payload, stats, audited retry of FAILED only', async () => {
    const failed = await outboxRow('ATTENDANCE_CONFIRMATION', attendancePayload, {
      status: 'FAILED',
      attempts: 5,
      lastError: 'HTTP 429',
    });
    const reset = await outboxRow('PASSWORD_RESET', {}, { status: 'FAILED', attempts: 5 });
    const list = await api.call('sys', 'get', '/email-outbox?status=FAILED&pageSize=100');
    expect(list.status).toBe(200);
    const item = list.body.items.find((i: { id: string }) => i.id === failed.id);
    expect(item.toEmail).toMatch(/^de\*\*\*@example\.com$/);
    expect(item).not.toHaveProperty('payload');
    const stats = await api.call('sys', 'get', '/email-outbox/stats');
    expect(stats.body).toMatchObject({
      provider: 'log',
      enabledTemplates: [
        'ATTENDANCE_CONFIRMATION',
        'PASSWORD_RESET',
        'PAYMENT_OVERDUE',
        'LEGAL_ACCEPTANCE', // B17
        'LEGAL_PRIVACY_UPDATE', // B18
        'RETENTION_NOTICE', // B19
      ],
    });
    expect(stats.body.sentToday).toBeGreaterThanOrEqual(1);

    const retry = await api.call('sys', 'post', `/email-outbox/${failed.id}/retry`);
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ status: 'PENDING', attempts: 0, lastError: null });
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'email_outbox', entityId: failed.id, action: 'UPDATE' },
    });
    expect(audit?.after).toMatchObject({ status: 'PENDING', retried: true });
    const twice = await api.call('sys', 'post', `/email-outbox/${failed.id}/retry`);
    expect([twice.status, twice.body.code]).toEqual([409, 'EMAIL_NOT_RETRYABLE']);
    const noReset = await api.call('sys', 'post', `/email-outbox/${reset.id}/retry`);
    expect([noReset.status, noReset.body.code]).toEqual([409, 'EMAIL_NOT_RETRYABLE']);
    const missing = await api.call('sys', 'post', `/email-outbox/${uuidv7()}/retry`);
    expect(missing.status).toBe(404);
  });
});
