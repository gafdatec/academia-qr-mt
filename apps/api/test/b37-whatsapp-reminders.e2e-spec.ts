import { addDaysIso, DEFAULT_WHATSAPP_TEMPLATE, limaToday } from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown, charge } from './support/b13.js';
import { login } from './support/fixtures.js';
import { asNew, familyLogin, newGuardian, studentPayload } from './support/people.js';

describe('B37 · debt reminders by WhatsApp (wa.me) (e2e)', () => {
  let c: B13Context;
  const today = limaToday();
  const past = addDaysIso(today, -5);
  const older = addDaysIso(today, -40);

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterAll(async () => {
    // B38: one row per academy (the test database has one academy).
    await c.fx.db.whatsappSettings.updateMany({
      data: { template: null, paymentMethods: '', updatedAt: null, updatedById: null },
    });
    await b13Teardown(c);
  });

  async function debtor(phone = '987654321', who = 'site') {
    const s = await c.api.createStudent(
      who,
      studentPayload(c.fx.tag, { guardians: [asNew(newGuardian(c.fx.tag, { phone }))] }),
    );
    const first = await charge(c.api, who, {
      studentId: s.id,
      concept: 'OTHER',
      description: 'Cuota de torneo',
      amount: '80.00',
      dueDate: past,
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await charge(c.api, who, {
      studentId: s.id,
      description: 'Uniforme completo',
      amount: '45.50',
      dueDate: older,
    });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    return { student: s, chargeIds: [first.body.id as string, second.body.id as string] };
  }
  const preview = (who: string, studentId: string, query = '') =>
    c.api.call(who, 'get', `/students/${studentId}/whatsapp-reminder${query}`);
  const record = (who: string, studentId: string, guardianId: string, clientRef = uuidv7()) =>
    c.api
      .call(who, 'post', `/students/${studentId}/whatsapp-reminder`)
      .send({ guardianId, clientRef });

  it('preview: message from the default template, wa.me link, masked phone, oldest first', async () => {
    const { student } = await debtor();
    const res = await preview('site', student.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const guardianId = student.guardians[0]?.guardianId;
    expect(res.body).toMatchObject({
      studentId: student.id,
      overdueAmount: '125.50',
      guardianId,
      guardians: [{ guardianId, isPrimary: true, phoneMasked: '+51 ••• ••• 321' }],
      charges: [
        {
          description: 'Uniforme completo',
          dueDate: older,
          overdueAmount: '45.50',
          reminderCount: 0,
        },
        { description: 'Cuota de torneo', dueDate: past, overdueAmount: '80.00', reminderCount: 0 },
      ],
    });
    expect(res.body.message).toContain('Hola Apoderado');
    expect(res.body.message).toContain('pago pendiente de S/ 125.50');
    expect(res.body.message).not.toContain('Puede pagar por'); // no payment methods saved
    expect(res.body.url).toBe(
      `https://wa.me/51987654321?text=${encodeURIComponent(res.body.message)}`,
    );
    // Reading writes nothing.
    expect(await c.fx.db.chargeReminder.count({ where: { studentId: student.id } })).toBe(0);
  });

  it('record: one row per overdue charge, once per clientRef, audited without phone or text', async () => {
    const { student, chargeIds } = await debtor();
    const guardianId = student.guardians[0]?.guardianId ?? '';
    const ref = uuidv7();
    const first = await record('site', student.id, guardianId, ref);
    expect([first.status, first.body]).toEqual([
      200,
      { studentId: student.id, outcome: 'RECORDED', charges: 2 },
    ]);
    const retry = await record('site', student.id, guardianId, ref);
    expect(retry.body).toMatchObject({ outcome: 'DUPLICATE', charges: 0 });
    expect((await record('general', student.id, guardianId)).body.outcome).toBe('RECORDED');

    const counted = await preview('site', student.id);
    expect(counted.body.charges.map((x: { reminderCount: number }) => x.reminderCount)).toEqual([
      2, 2,
    ]);
    const account = await c.api.call('site', 'get', `/students/${student.id}/billing`);
    const counts = Object.fromEntries(
      account.body.charges.map((x: { id: string; reminderCount: number }) => [
        x.id,
        x.reminderCount,
      ]),
    );
    expect(chargeIds.map((id) => counts[id])).toEqual([2, 2]);
    // Families never see the counter.
    const family = await familyLogin(c.fx, c.app, login, 'guardian', guardianId, `w-${c.fx.tag}`);
    c.api.sessions.family = family.session;
    const own = await c.api.call('family', 'get', `/students/${student.id}/billing`);
    expect(own.status).toBe(200);
    expect(own.body.charges.every((x: { reminderCount: number }) => x.reminderCount === 0)).toBe(
      true,
    );

    const audits = await c.fx.db.auditLog.findMany({
      where: { action: 'WHATSAPP_REMINDER', entity: 'student', entityId: student.id },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]?.after).toMatchObject({
      channel: 'WHATSAPP',
      guardianId,
      charges: 2,
      overdueAmount: '125.50',
    });
    expect(JSON.stringify(audits)).not.toContain('987654321');
    expect(JSON.stringify(audits)).not.toContain('Hola');
  });

  it('who: the three admins in scope; families and other sites never', async () => {
    const { student } = await debtor();
    const guardianId = student.guardians[0]?.guardianId ?? '';
    expect((await preview('system', student.id)).status).toBe(200);
    expect((await preview('general', student.id)).status).toBe(200);
    expect((await preview('other', student.id)).status).toBe(404);
    expect((await record('other', student.id, guardianId)).status).toBe(404);
    const family = await familyLogin(c.fx, c.app, login, 'guardian', guardianId, `w2-${c.fx.tag}`);
    c.api.sessions.family2 = family.session;
    expect((await preview('family2', student.id)).status).toBe(403);
    expect((await record('family2', student.id, guardianId)).status).toBe(403);
    expect((await c.api.call('family2', 'get', '/debtors')).status).toBe(403);
    expect((await c.api.call('family2', 'get', '/whatsapp-reminders/settings')).status).toBe(403);
  });

  it('no WhatsApp number, unknown guardian, nothing overdue → clear errors', async () => {
    const landline = await debtor('014567890');
    const gid = landline.student.guardians[0]?.guardianId ?? '';
    const p = await preview('site', landline.student.id);
    expect([p.status, p.body.url, p.body.guardians[0]?.phoneMasked]).toEqual([200, null, null]);
    const r = await record('site', landline.student.id, gid);
    expect([r.status, r.body.code]).toEqual([409, 'GUARDIAN_WITHOUT_WHATSAPP']);

    const other = await debtor();
    const stranger = other.student.guardians[0]?.guardianId ?? '';
    expect((await preview('site', landline.student.id, `?guardianId=${stranger}`)).status).toBe(
      404,
    );
    expect((await record('site', landline.student.id, stranger)).status).toBe(404);

    const clean = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const none = await preview('site', clean.id);
    expect([none.status, none.body.code]).toEqual([409, 'NO_OVERDUE_DEBT']);
    const bad = await c.api
      .call('site', 'post', `/students/${clean.id}/whatsapp-reminder`)
      .send({ guardianId: gid, clientRef: 'not-a-uuid' });
    expect(bad.status).toBe(400);
  });

  it('template: SYSTEM_ADMIN edits it (validated, audited); the message follows it', async () => {
    const before = await c.api.call('site', 'get', '/whatsapp-reminders/settings');
    expect(before.body).toMatchObject({ template: DEFAULT_WHATSAPP_TEMPLATE, isDefault: true });
    const body = {
      template: 'Hola {apoderado}: {alumno} debe {monto}.\nPague por: {medios_pago}',
      paymentMethods: 'Yape 999 888 777',
    };
    expect(
      (await c.api.call('site', 'put', '/whatsapp-reminders/settings').send(body)).status,
    ).toBe(403);
    const ro = await c.api.call('general', 'put', '/whatsapp-reminders/settings').send(body);
    expect(ro.status).toBe(403);
    const wrong = await c.api
      .call('system', 'put', '/whatsapp-reminders/settings')
      .send({ ...body, template: 'Hola {nombre}, debe {monto} a la academia.' });
    expect([wrong.status, wrong.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const saved = await c.api.call('system', 'put', '/whatsapp-reminders/settings').send(body);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ ...body, isDefault: false });

    const { student } = await debtor();
    const p = await preview('site', student.id);
    expect(p.body.message).toBe(
      `Hola Apoderado: Alumno S ${c.fx.tag} debe S/ 125.50.\nPague por: Yape 999 888 777`,
    );
    const audit = await c.fx.db.auditLog.findFirst({
      where: { action: 'UPDATE', entity: 'whatsapp_settings' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject(body);
  });

  it('debtors: scope, largest debt first, WhatsApp flag and counters; paged', async () => {
    const site3 = await c.fx.site(3);
    const admin = await c.fx.user('wa3', 'SITE_ADMIN', { sites: [site3] });
    c.api.sessions.wa3 = await login(c.app, admin.username);
    const a = await debtor('987654321', 'wa3');
    const b = await debtor('014567890', 'wa3');
    await charge(c.api, 'wa3', { studentId: b.student.id, amount: '10.00', dueDate: past });
    await record('wa3', a.student.id, a.student.guardians[0]?.guardianId ?? '');

    const list = await c.api.call('wa3', 'get', '/debtors?pageSize=10');
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body).toMatchObject({ total: 2, totalOverdue: '261.00', page: 1 });
    expect(list.body.items.map((d: { studentId: string }) => d.studentId)).toEqual([
      b.student.id,
      a.student.id,
    ]);
    expect(list.body.items[0]).toMatchObject({
      overdueAmount: '135.50',
      overdueCharges: 3,
      oldestDueDate: older,
      hasWhatsapp: false,
      reminderCount: 0,
      lastReminderAt: null,
    });
    expect(list.body.items[1]).toMatchObject({ hasWhatsapp: true, reminderCount: 2 });
    expect(list.body.items[1].lastReminderAt).not.toBeNull();
    expect(JSON.stringify(list.body)).not.toContain('987654321');

    const page2 = await c.api.call('wa3', 'get', '/debtors?pageSize=1&page=2');
    expect(page2.body.items.map((d: { studentId: string }) => d.studentId)).toEqual([a.student.id]);
    // The other sites' admin does not see them; the general admin does with the site header.
    const other = await c.api.call('other', 'get', '/debtors?pageSize=100');
    expect(other.body.items.some((d: { studentId: string }) => d.studentId === a.student.id)).toBe(
      false,
    );
    const general = await c.api.call('general', 'get', '/debtors', site3);
    expect(general.body.total).toBe(2);
  });
});
