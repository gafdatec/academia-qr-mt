import { addDaysIso, limaToday } from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MailDispatcher } from '../src/infra/mail/mail-dispatcher.service.js';
import { uuidv7 } from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown, charge } from './support/b13.js';
import { createTestApp } from './support/create-test-app.js';
import { login } from './support/fixtures.js';
import { Api, familyLogin, studentPayload } from './support/people.js';

describe('B13 · debt reminders by email, sent by hand (e2e)', () => {
  let c: B13Context;
  const today = limaToday();
  const past = addDaysIso(today, -5);

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterAll(() => b13Teardown(c));

  async function debtor(amount = '80.00') {
    const s = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const res = await charge(c.api, 'site', {
      studentId: s.id,
      concept: 'OTHER',
      description: 'Cuota de torneo',
      amount,
      dueDate: past,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { student: s, chargeId: res.body.id as string };
  }
  const remind = (who: string, studentId: string, site?: string) =>
    c.api.call(who, 'post', `/students/${studentId}/debt-reminder`, site);
  const outbox = (studentId: string) =>
    c.fx.db.emailOutbox.findMany({ where: { relatedEntity: 'student', relatedId: studentId } });

  it('one student: queued to the primary guardian, once a day, rendered and sent', async () => {
    const { student } = await debtor();
    const family = await familyLogin(
      c.fx,
      c.app,
      login,
      'guardian',
      student.guardians[0]?.guardianId ?? '',
      `g-${c.fx.tag}`,
    );
    const res = await remind('site', student.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ studentId: student.id, outcome: 'QUEUED', overdueAmount: '80.00' });
    const rows = await outbox(student.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template: 'PAYMENT_OVERDUE',
      status: 'PENDING',
      idempotencyKey: `debt-reminder:${student.id}:${today}`,
    });
    expect(rows[0]?.payload).toMatchObject({
      totalOverdue: '80.00',
      items: [{ description: 'Cuota de torneo', dueDate: past, amount: '80.00' }],
    });
    const again = await remind('system', student.id);
    expect([again.status, again.body.outcome]).toEqual([200, 'ALREADY_SENT']);
    expect(await outbox(student.id)).toHaveLength(1);

    const sent = await c.app.get(MailDispatcher).dispatch(10, [rows[0]?.id ?? '']);
    expect(sent).toMatchObject({ claimed: 1, sent: 1 });
    const notice = await c.fx.db.notification.findFirst({
      where: { userId: family.userId, type: 'PAYMENT_OVERDUE', title: 'Pago pendiente' },
    });
    expect(notice?.body).toContain('S/ 80.00');
    const audit = await c.fx.db.auditLog.findFirst({
      where: { action: 'DEBT_REMINDER_SENT', entity: 'student', entityId: student.id },
    });
    expect(audit?.after).toMatchObject({ overdueAmount: '80.00', charges: 1 });
    expect(JSON.stringify(audit)).not.toContain('@');
  });

  it('GENERAL_ADMIN may send reminders (its only write); families and other sites may not', async () => {
    const { student } = await debtor('60.00');
    const general = await remind('general', student.id);
    expect([general.status, general.body.outcome]).toEqual([200, 'QUEUED']);
    // Still read-only everywhere else.
    const write = await charge(c.api, 'general', { studentId: student.id });
    expect([write.status, write.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    const pay = await c.api
      .call('general', 'post', '/payments')
      .send({ studentId: student.id, amount: '10.00', method: 'CASH', clientRef: uuidv7() });
    expect(pay.body.code).toBe('READ_ONLY_ROLE');

    const other = await debtor();
    expect((await remind('other', other.student.id)).status).toBe(404);
    const family = await familyLogin(
      c.fx,
      c.app,
      login,
      'guardian',
      other.student.guardians[0]?.guardianId ?? '',
      `g2-${c.fx.tag}`,
    );
    c.api.sessions.guardian = family.session;
    expect((await remind('guardian', other.student.id)).status).toBe(403);
    expect((await c.api.call('guardian', 'get', '/debt-reminders/preview')).status).toBe(403);
    expect(await outbox(other.student.id)).toHaveLength(0);
  });

  it('nothing overdue → 409; with a payment plan only the part already due is claimed', async () => {
    const clean = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const none = await remind('site', clean.id);
    expect([none.status, none.body.code]).toEqual([409, 'NO_OVERDUE_DEBT']);

    const planned = await debtor('100.00');
    const plan = await c.api.call('site', 'put', `/charges/${planned.chargeId}/installments`).send({
      parts: [
        { amount: '40.00', dueDate: past },
        { amount: '60.00', dueDate: addDaysIso(today, 20) },
      ],
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const account = await c.api.call('site', 'get', `/students/${planned.student.id}/billing`);
    // Part 1 overdue; the family's next payment is part 2 of the same charge.
    expect([
      account.body.status,
      account.body.overdueAmount,
      account.body.nextDueDate,
      account.body.nextDueAmount,
    ]).toEqual(['OVERDUE', '40.00', addDaysIso(today, 20), '60.00']);
    const res = await remind('site', planned.student.id);
    expect(res.body).toMatchObject({ outcome: 'QUEUED', overdueAmount: '40.00' });
    expect((await outbox(planned.student.id))[0]?.payload).toMatchObject({
      totalOverdue: '40.00',
      items: [{ amount: '40.00', dueDate: past }],
    });
  });

  it('whole site: preview, one email per debtor, a second run sends nothing; needs a site', async () => {
    const site3 = await c.fx.site(3);
    const admin = await c.fx.user('bulk', 'SITE_ADMIN', { sites: [site3] });
    c.api.sessions.bulk = await login(c.app, admin.username);
    const students = [];
    for (let i = 0; i < 3; i++) {
      const s = await c.api.createStudent('bulk', studentPayload(c.fx.tag));
      await charge(c.api, 'bulk', { studentId: s.id, concept: 'OTHER', dueDate: past });
      students.push(s);
    }
    await c.api.createStudent('bulk', studentPayload(c.fx.tag)); // no debt
    expect((await remind('bulk', students[0]?.id ?? '')).body.outcome).toBe('QUEUED');

    const preview = await c.api.call('bulk', 'get', '/debt-reminders/preview');
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toEqual({
      overdueStudents: 3,
      alreadySentToday: 1,
      withoutRecipient: 0,
      toSend: 2,
      emailEnabled: true,
      provider: 'log',
    });
    const run = await c.api.call('bulk', 'post', '/debt-reminders');
    expect([run.status, run.body]).toEqual([
      200,
      { queued: 2, alreadySent: 1, withoutRecipient: 0 },
    ]);
    const second = await c.api.call('bulk', 'post', '/debt-reminders');
    expect(second.body).toEqual({ queued: 0, alreadySent: 3, withoutRecipient: 0 });
    const audit = await c.fx.db.auditLog.findFirst({
      where: { action: 'DEBT_REMINDER_SENT', entity: 'site', entityId: site3 },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit?.after).toMatchObject({ queued: 2, students: 3 });

    // All-sites roles must choose the site; the general admin can run it for a site.
    expect((await c.api.call('general', 'get', '/debt-reminders/preview')).body.code).toBe(
      'SITE_REQUIRED',
    );
    const general = await c.api.call('general', 'post', '/debt-reminders', site3);
    expect([general.status, general.body.alreadySent]).toEqual([200, 3]);
    expect((await c.api.call('other', 'post', '/debt-reminders', site3)).status).toBe(403);
  });

  it('template switched off (EMAIL_ENABLED_TEMPLATES) → 409 and nothing is queued', async () => {
    const { student } = await debtor();
    const off = await createTestApp({ EMAIL_ENABLED_TEMPLATES: 'ATTENDANCE_CONFIRMATION' });
    try {
      const api = new Api(off);
      api.sessions.site = c.api.sessions.site ?? (await login(off, 'none'));
      const res = await api.call('site', 'post', `/students/${student.id}/debt-reminder`);
      expect([res.status, res.body.code]).toEqual([409, 'EMAIL_TEMPLATE_DISABLED']);
      const preview = await api.call('site', 'get', '/debt-reminders/preview');
      expect(preview.body.emailEnabled).toBe(false);
    } finally {
      await off.close();
    }
    expect(await outbox(student.id)).toHaveLength(0);
  });
});
