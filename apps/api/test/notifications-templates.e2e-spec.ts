import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MailDispatcher } from '../src/infra/mail/mail-dispatcher.service.js';
import { enrolledStudent, uuidv7 } from './support/attendance.js';
import { cleanupCatalog } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople } from './support/people.js';

/** Receipts and cancellations switched on with EMAIL_ENABLED_TEMPLATES. */
describe('Email outbox: optional templates switched on (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;

  beforeAll(async () => {
    app = await createTestApp({
      EMAIL_ENABLED_TEMPLATES: 'ATTENDANCE_CONFIRMATION,PAYMENT_RECEIPT,CLASS_CANCELLED',
    });
    fx = new Fixtures(app);
    api = new Api(app);
    const s1 = await fx.site(1);
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    api.sessions.site = await login(app, site.username);
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('a payment queues ONE receipt to the primary guardian, and it renders', async () => {
    const a = await enrolledStudent(api, fx, 'site');
    const res = await api
      .call('site', 'post', '/payments')
      .send({ studentId: a.student.id, amount: '50', method: 'YAPE', clientRef: uuidv7() });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const rows = await fx.db.emailOutbox.findMany({ where: { relatedId: res.body.payment.id } });
    expect(rows.map((r) => [r.template, r.idempotencyKey])).toEqual([
      ['PAYMENT_RECEIPT', `payment:${res.body.payment.id}`],
    ]);
    const out = await app.get(MailDispatcher).dispatch(10, [rows[0]?.id ?? '']);
    expect(out).toMatchObject({ sent: 1 });
  });

  it('forgot password with PASSWORD_RESET switched off: no email queued', async () => {
    const u = await fx.user('noreset', 'SITE_ADMIN');
    await api.call('none', 'post', '/auth/password/forgot').send({ email: u.email }).expect(202);
    expect(
      await fx.db.emailOutbox.count({ where: { relatedId: u.id, template: 'PASSWORD_RESET' } }),
    ).toBe(0);
  });
});
