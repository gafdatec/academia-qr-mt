import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { limaClock } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  asExisting,
  asNew,
  cleanupPeople,
  newGuardian,
  studentPayload,
} from './support/people.js';

const SECRET = 'cron-secret-b19-e2e-0123456789abcdefghijkl';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const MARKER = { redacted: 'retention' };

/**
 * B19 · retention: notice 30 days ahead, anonymization 2 years after leaving, guardians follow
 * their last child, payers kept 5 years. Only rows of this file are backdated (the clock is
 * real: other files run in parallel on the same database).
 */
describe('B19 · retention of personal data (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let dir: string;
  let site: string;
  let staffId: string;
  let sysId: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'alq-e2e-b19-'));
    app = await createTestApp({
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: dir,
      CRON_SECRET: SECRET,
    });
    fx = new Fixtures(app);
    api = new Api(app);
    site = await fx.site(1);
    const staff = await fx.user('site', 'SITE_ADMIN', { sites: [site] });
    staffId = staff.id;
    api.sessions.site = await login(app, staff.username);
    const sys = await fx.user('sys', 'SYSTEM_ADMIN');
    sysId = sys.id;
    api.sessions.sys = await login(app, sys.username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  const purge = (query = '') =>
    api.call('none', 'post', `/cron/purge${query}`).set('Authorization', `Bearer ${SECRET}`);
  const student = (id: string) =>
    fx.db.student.findUniqueOrThrow({
      where: { id },
      select: {
        firstName: true,
        lastName: true,
        documentType: true,
        documentNumber: true,
        birthDate: true,
        photoPath: true,
        status: true,
        qrVersion: true,
        leftAt: true,
        purgeNoticeAt: true,
        anonymizedAt: true,
        deletedAt: true,
      },
    });
  const withdraw = async (id: string) => {
    const res = await api.call('site', 'patch', `/students/${id}`).send({ status: 'WITHDRAWN' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  /** Left 2 years + `extra` days ago; announced `noticed` days ago (null = not yet). */
  const backdate = (id: string, extra: number, noticed: number | null) =>
    fx.db.student.update({
      where: { id },
      data: { leftAt: ago(730 + extra), purgeNoticeAt: noticed === null ? null : ago(noticed) },
    });
  const payment = (studentId: string, paidAt: Date, notes: string | null) =>
    fx.db.payment.create({
      data: {
        studentId,
        siteId: site,
        receiptNumber: `B19-${fx.tag}-${Math.floor(Math.random() * 1e9)}`,
        amount: '80.00',
        method: 'CASH',
        paidAt,
        notes,
        registeredById: staffId,
      },
      select: { id: true },
    });

  it('requires the cron secret', async () => {
    const res = await api.call('none', 'post', '/cron/purge');
    expect(res.status).toBe(401);
    expect((await purge('?dryRun=maybe')).status).toBe(400);
  });

  it('leaving sets left_at; notice first, anonymization 30 days later; dry run changes nothing', async () => {
    const g = newGuardian(fx.tag, { imageConsent: true });
    const st = await api.createStudent('site', studentPayload(fx.tag, { guardians: [asNew(g)] }));
    const up = await api
      .call('site', 'put', `/students/${st.id}/photo`)
      .set('Content-Type', 'image/jpeg')
      .send(JPEG);
    expect(up.status).toBe(204);
    const key = String((await student(st.id)).photoPath);
    const file = join(dir, 'student-photos', key);
    expect(existsSync(file)).toBe(true);
    const recent = await payment(st.id, ago(30), 'pagó su tío Pedro');
    const old = await payment(st.id, ago(6 * 366), null);
    expect((await student(st.id)).leftAt).toBeNull();
    await withdraw(st.id);
    expect((await student(st.id)).leftAt).not.toBeNull();
    await backdate(st.id, 10, null);

    const dry = await purge('?dryRun=1');
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ dryRun: true, today: limaClock().date });
    expect(dry.body.noticed).toBeGreaterThanOrEqual(1);
    expect((await student(st.id)).purgeNoticeAt).toBeNull();

    // Run 1: announced, not anonymized (the notice is not 30 days old).
    const first = await purge();
    expect(first.status).toBe(200);
    expect(first.body.noticed).toBeGreaterThanOrEqual(1);
    expect((await student(st.id)).purgeNoticeAt).not.toBeNull();
    expect((await student(st.id)).anonymizedAt).toBeNull();
    const notes = await fx.db.notification.findMany({
      where: { userId: sysId, dedupeKey: { startsWith: 'retention-notice:' } },
      select: { title: true, body: true },
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.title).toBe('Datos por anonimizar');
    expect(notes[0]?.body).not.toContain(g.lastName);
    const mail = await fx.db.emailOutbox.findMany({
      where: { template: 'RETENTION_NOTICE', relatedId: sysId },
      select: { payload: true },
    });
    expect(mail).toHaveLength(1);
    expect(JSON.stringify(mail[0]?.payload)).not.toContain(fx.tag);

    // Run 2, 31 days after the notice: anonymized.
    await backdate(st.id, 10, 31);
    const second = await purge();
    expect(second.body.students).toBeGreaterThanOrEqual(1);
    const row = await student(st.id);
    expect(row).toMatchObject({
      firstName: 'Alumno',
      lastName: 'Anonimizado',
      documentType: 'OTHER',
      photoPath: null,
      status: 'WITHDRAWN',
      qrVersion: 2,
    });
    expect(row.documentNumber).toMatch(/^X[0-9A-F]{19}$/);
    expect(row.birthDate.toISOString().slice(0, 10)).toBe('2015-01-01');
    expect(row.anonymizedAt).not.toBeNull();
    expect(row.deletedAt).not.toBeNull();
    expect(existsSync(file)).toBe(false);

    // Payments: the recent one keeps the payer, without notes; the old one has no payer.
    const pays = await fx.db.payment.findMany({
      where: { id: { in: [recent.id, old.id] } },
      select: { id: true, notes: true, payerSnapshot: true, payerClearedAt: true },
    });
    const r = pays.find((p) => p.id === recent.id);
    expect(r?.notes).toBeNull();
    expect(r?.payerSnapshot).toMatchObject({
      studentFirstName: 'Alumno',
      studentLastName: `S ${fx.tag}`,
      guardianName: `Apoderado ${g.lastName}`,
      guardianDocumentType: 'DNI',
      guardianDocumentNumber: g.documentNumber,
    });
    expect(pays.find((p) => p.id === old.id)).toMatchObject({ payerSnapshot: null });
    expect(pays.find((p) => p.id === old.id)?.payerClearedAt).not.toBeNull();

    // Only child: the guardian is anonymized too.
    const guardianId = st.guardians[0]?.guardianId ?? '';
    const gr = await fx.db.guardian.findUniqueOrThrow({ where: { id: guardianId } });
    expect(gr).toMatchObject({ firstName: 'Apoderado', lastName: 'Anonimizado', address: null });
    expect(gr.email).toBe('anonimizado@anonimizado.invalid');
    expect(gr.anonymizedAt).not.toBeNull();

    // Audit: old snapshots redacted, ANONYMIZE rows (system actor) without personal data.
    const logs = await fx.db.auditLog.findMany({
      where: {
        OR: [
          { entity: 'student', entityId: st.id },
          { entity: 'guardian', entityId: guardianId },
        ],
      },
      select: { action: true, actorId: true, before: true, after: true },
    });
    for (const log of logs.filter((l) => l.action !== 'ANONYMIZE')) {
      if (log.before !== null) expect(log.before).toEqual(MARKER);
      if (log.after !== null) expect(log.after).toEqual(MARKER);
    }
    expect(logs.filter((l) => l.action === 'ANONYMIZE' && l.actorId === null)).toHaveLength(2);
    expect(JSON.stringify(logs)).not.toContain(fx.tag);

    // Never restored, never visible again.
    const restore = await api.call('sys', 'post', `/students/${st.id}/restore`);
    expect([restore.status, restore.body.code]).toEqual([409, 'PERSON_ANONYMIZED']);
    const gRestore = await api.call('sys', 'post', `/guardians/${guardianId}/restore`);
    expect([gRestore.status, gRestore.body.code]).toEqual([409, 'PERSON_ANONYMIZED']);

    // 5 years after the payment, the payer goes too.
    await fx.db.payment.update({ where: { id: recent.id }, data: { paidAt: ago(5 * 366) } });
    const third = await purge();
    expect(third.body.payments).toBeGreaterThanOrEqual(1);
    const cleared = await fx.db.payment.findUniqueOrThrow({ where: { id: recent.id } });
    expect(cleared.payerSnapshot).toBeNull();
    expect(cleared.payerClearedAt).not.toBeNull();
  });

  it('reactivating cancels the count and the notice', async () => {
    const st = await api.createStudent('site', studentPayload(fx.tag));
    await withdraw(st.id);
    await backdate(st.id, 10, 40);
    const res = await api.call('site', 'patch', `/students/${st.id}`).send({ status: 'ACTIVE' });
    expect(res.status).toBe(200);
    expect(await student(st.id)).toMatchObject({ leftAt: null, purgeNoticeAt: null });
    await purge();
    expect((await student(st.id)).anonymizedAt).toBeNull();
  });

  it('a guardian with another child kept by the academy is not anonymized', async () => {
    const g = newGuardian(fx.tag);
    const gone = await api.createStudent('site', studentPayload(fx.tag, { guardians: [asNew(g)] }));
    const stays = await api.createStudent(
      'site',
      studentPayload(fx.tag, { guardians: [asExisting(g.documentNumber)] }),
    );
    await withdraw(gone.id);
    await backdate(gone.id, 5, 31);
    await purge();
    expect((await student(gone.id)).anonymizedAt).not.toBeNull();
    expect((await student(stays.id)).anonymizedAt).toBeNull();
    const guardianId = gone.guardians[0]?.guardianId ?? '';
    const gr = await fx.db.guardian.findUniqueOrThrow({ where: { id: guardianId } });
    expect(gr.anonymizedAt).toBeNull();
    expect(gr.documentNumber).toBe(g.documentNumber);
  });
});
