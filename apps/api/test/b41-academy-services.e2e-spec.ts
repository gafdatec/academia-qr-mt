// B41 (ADR-0001 §6) · services per academy in a pool: scheduled jobs, emails, Redis keys, photos
// and QR codes. Two throwaway academies (B and C) of this file. The e2e files share the database
// and run in parallel: the lists of the scheduler are cut to these two, so no job or email of
// another file is touched.
import { randomBytes } from 'node:crypto';
import { ACADEMY_HEADER, academyOrigin, parseQrPayload } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../src/infra/config/config.module.js';
import type { AppConfig } from '../src/infra/config/env.schema.js';
import { MailDispatcher } from '../src/infra/mail/mail-dispatcher.service.js';
import type { MailProvider, OutgoingEmail } from '../src/infra/mail/mail-provider.js';
import { AcademyDirectory } from '../src/infra/prisma/academy-directory.service.js';
import { AcademyJobs } from '../src/infra/prisma/academy-jobs.service.js';
import { DeploymentAcademy } from '../src/infra/prisma/deployment-academy.service.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { PasswordHasher } from '../src/modules/auth/password-hasher.js';
import { BillingCronService } from '../src/modules/billing/billing-cron.service.js';
import { QrSigner } from '../src/modules/qr/qr-signer.js';
import { createAcademy, dropAcademy } from './support/academies.js';
import { ownerDatabaseUrl } from './support/app-role.js';
import { classDay, enrolledStudent, qrOf, scan, setLimaTime } from './support/attendance.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN, PASSWORD, uniqueSiteCode } from './support/fixtures.js';
import { device } from './support/offline.js';
import { Api } from './support/people.js';

const CRON = 'b41-cron-secret-0123456789abcdefghijklmnop';
const tag = randomBytes(3).toString('hex');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

interface Pool {
  slug: string;
  id: string;
  siteId: string;
  email: string;
}

/** Keeps what would be sent; fails for the addresses of `broken`. */
class Outbox implements MailProvider {
  readonly name = 'test';
  readonly sent: OutgoingEmail[] = [];
  async send(message: OutgoingEmail) {
    this.sent.push(message);
    return { messageId: `t-${message.outboxId}` };
  }
}

describe('B41 · services per academy (pool mode, e2e)', () => {
  let app: NestExpressApplication;
  let api: Api;
  let fx: Fixtures;
  let owner: pg.Client;
  let B: Pool;
  let C: Pool;
  const day = classDay();

  async function pool(letter: string): Promise<Pool> {
    const slug = `e2e-b41-${letter}-${tag}`;
    const id = await createAcademy(owner, slug);
    const one = async (sql: string, params: unknown[]) =>
      (await owner.query<{ id: string }>(sql, params)).rows[0]?.id as string;
    const siteId = await one(
      `INSERT INTO sites (id, academy_id, code, name, address, district, updated_at)
       VALUES (gen_random_uuid(), $1, $2, 'Local', 'Av. 1', 'Lima', now()) RETURNING id`,
      [id, uniqueSiteCode()],
    );
    const email = `b41-site-${tag}@test.local`; // the same person in both academies
    const userId = await one(
      `INSERT INTO users (id, academy_id, username, email, role, password_hash, first_name, last_name, must_change_password, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $2, 'SITE_ADMIN', $3, 'E2E', 'B41', false, now()) RETURNING id`,
      [id, email, await new PasswordHasher().hash(PASSWORD)],
    );
    await owner.query(`INSERT INTO user_sites (academy_id, user_id, site_id) VALUES ($1, $2, $3)`, [
      id,
      userId,
      siteId,
    ]);
    api.academies[letter] = slug;
    api.sessions[letter] = await login(app, email, PASSWORD, slug);
    return { slug, id, siteId, email };
  }

  beforeAll(async () => {
    app = await createTestApp({
      TENANCY_MODE: 'pool',
      CRON_SECRET: CRON,
      MAIL_FROM: 'no-responder@notificaciones.test.local',
    });
    api = new Api(app);
    fx = new Fixtures(app);
    owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
    await owner.connect();
    const left = await owner.query<{ id: string }>(
      `SELECT id FROM academies WHERE slug LIKE 'e2e-b41-%'`,
    );
    for (const row of left.rows) await dropAcademy(owner, row.id);
    B = await pool('b');
    C = await pool('c');
  }, 60_000);

  beforeEach(() => {
    const directory = app.get(AcademyDirectory);
    const mine = (list: { id: string }[]) => list.filter((a) => [B.id, C.id].includes(a.id));
    const forJob = directory.forJob.bind(directory);
    const withDueEmail = directory.withDueEmail.bind(directory);
    vi.spyOn(directory, 'forJob').mockImplementation(
      async (...args) => mine(await forJob(...args)) as never,
    );
    vi.spyOn(directory, 'withDueEmail').mockImplementation(
      async () => mine(await withDueEmail(100_000)) as never,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    for (const p of [B, C]) if (p) await dropAcademy(owner, p.id);
    await owner?.end();
    await app?.close();
  });

  const cron = (job: string, slug?: string, secret = CRON) => {
    const req = request(app.getHttpServer())
      .post(`/api/v1/cron/${job}`)
      .set('Authorization', `Bearer ${secret}`);
    return slug === undefined ? req : req.set(ACADEMY_HEADER, slug);
  };

  describe('scheduled jobs', () => {
    const jobs = async (job: string) =>
      (
        await owner.query(
          `SELECT academy_id, completed_on IS NOT NULL AS done, failures, last_error, lease_until
           FROM academy_jobs WHERE job = $1 AND academy_id = ANY ($2::uuid[])`,
          [job, [B.id, C.id]],
        )
      ).rows;

    it('needs the secret, and a subdomain that exists when it names one', async () => {
      expect((await cron('billing', undefined, 'x'.repeat(40))).status).toBe(401);
      for (const slug of ['', 'no-existe-b41']) {
        const res = await cron('billing', slug);
        expect([res.status, res.body.code]).toEqual([404, 'ACADEMY_NOT_FOUND']);
      }
      expect(await jobs('billing')).toEqual([]);
    });

    it('runs once per academy and day; a call that names the academy always runs', async () => {
      const first = await cron('billing');
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body).toMatchObject({
        scope: 'pool',
        job: 'billing',
        academiesDone: 2,
        academiesFailed: 0,
        academiesPending: 0,
        totals: { enrollments: 0, chargesIssued: 0, failures: 0 },
      });
      expect((await cron('billing')).body).toMatchObject({ academiesDone: 0, totals: {} });
      const named = await cron('billing', B.slug);
      expect(named.body).toMatchObject({ enrollments: 0, chargesIssued: 0 });
      expect(named.body).not.toHaveProperty('scope');
    });

    it('one failing academy does not stop the rest and only it is tried again', async () => {
      await owner.query(`DELETE FROM academy_jobs WHERE academy_id = ANY ($1::uuid[])`, [
        [B.id, C.id],
      ]);
      const billing = app.get(BillingCronService);
      const run = billing.run.bind(billing);
      const seen: number[] = [];
      vi.spyOn(billing, 'run').mockImplementation(async () => {
        seen.push(1);
        if (seen.length === 1) throw new TypeError('dato personal');
        return run();
      });
      expect((await cron('billing')).body).toMatchObject({ academiesDone: 1, academiesFailed: 1 });
      const failed = (await jobs('billing')).find((j) => !j.done);
      expect(failed).toMatchObject({ failures: 1, last_error: 'TypeError', lease_until: null });
      expect((await cron('billing')).body).toMatchObject({ academiesDone: 1, academiesFailed: 0 });
      expect(seen).toHaveLength(3);
      expect((await jobs('billing')).every((j) => j.done && j.failures === 0)).toBe(true);
    });

    it('two schedulers at once never run the same academy twice; the time budget leaves the rest', async () => {
      await owner.query(`DELETE FROM academy_jobs WHERE academy_id = ANY ($1::uuid[])`, [
        [B.id, C.id],
      ]);
      const runner = app.get(AcademyJobs);
      const none = await runner.runPool('reminders', async () => ({ n: 1 }), 0);
      expect(none).toMatchObject({ academiesDone: 0, academiesPending: 2 });
      let runs = 0;
      const slow = async () => {
        runs += 1;
        await new Promise((r) => setTimeout(r, 50));
        return { n: 1 };
      };
      const out = await Promise.all([1, 2, 3].map(() => runner.runPool('reminders', slow)));
      expect(runs).toBe(2);
      expect(out.reduce((sum, o) => sum + o.academiesDone, 0)).toBe(2);
    });

    it('reminders, maintenance and purge run for the pool', async () => {
      await owner.query(`DELETE FROM academy_jobs WHERE academy_id = ANY ($1::uuid[])`, [
        [B.id, C.id],
      ]);
      for (const job of ['reminders', 'maintenance', 'purge']) {
        const res = await cron(job);
        expect([job, res.status, res.body.academiesDone, res.body.academiesFailed]).toEqual([
          job,
          200,
          2,
          0,
        ]);
      }
      expect((await cron('purge?dryRun=1')).body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('emails', () => {
    let provider: Outbox;
    let dispatcher: MailDispatcher;
    beforeEach(async () => {
      await owner.query(`DELETE FROM email_outbox WHERE academy_id = ANY ($1::uuid[])`, [
        [B.id, C.id],
      ]);
      provider = new Outbox();
      dispatcher = new MailDispatcher(
        app.get(PrismaService),
        provider,
        { ...app.get<AppConfig>(APP_CONFIG), MAIL_AUTO_DISPATCH: true },
        app.get(DeploymentAcademy),
        app.get(AcademyDirectory),
      );
    });

    const queue = (p: Pool, key: string) =>
      owner.query(
        `INSERT INTO email_outbox (id, academy_id, template, to_email, subject, payload, idempotency_key, updated_at)
         VALUES (gen_random_uuid(), $1, 'PASSWORD_RESET', $2, 'Asunto', $3, $4, now())`,
        [
          p.id,
          `${key}@test.local`,
          {
            firstName: 'Ana',
            resetUrl: `${academyOrigin(ORIGIN, p.slug)}/restablecer-contrasena?token=x`,
            expiresInMinutes: 30,
          },
          key,
        ],
      );
    const statuses = async (p: Pool) =>
      (
        await owner.query<{ status: string }>(
          `SELECT status FROM email_outbox WHERE academy_id = $1 ORDER BY idempotency_key`,
          [p.id],
        )
      ).rows.map((r) => r.status);

    it('each academy signs its emails: sender, Reply-To, name and footer', async () => {
      await owner.query(`UPDATE academies SET reply_to = 'hola@b.test.local' WHERE id = $1`, [
        B.id,
      ]);
      await queue(B, 'b1');
      await queue(C, 'c1');
      expect(await dispatcher.sweep()).toMatchObject({ claimed: 2, sent: 2 });
      const of = (to: string) => provider.sent.find((m) => m.to.email === `${to}@test.local`);
      expect(of('b1')?.sender).toEqual({
        from: { email: `${B.slug}@notificaciones.test.local`, name: `Academia ${B.slug}` },
        replyTo: 'hola@b.test.local',
      });
      expect(of('b1')?.text).toContain(`correo automático de Academia ${B.slug}. Si tienes`);
      expect(of('c1')?.sender).toEqual({
        from: { email: `${C.slug}@notificaciones.test.local`, name: `Academia ${C.slug}` },
      });
      expect(of('c1')?.text).toContain(`correo automático de Academia ${C.slug}. Por favor`);
      expect(of('c1')?.html).not.toContain(B.slug);
    });

    it('switched off for one academy: its emails are cancelled, the others leave', async () => {
      await owner.query(`UPDATE academies SET emails_enabled = false WHERE id = $1`, [B.id]);
      await queue(B, 'b1');
      await queue(C, 'c1');
      expect(await dispatcher.sweep()).toMatchObject({ sent: 1, cancelled: 1 });
      expect(provider.sent.map((m) => m.to.email)).toEqual(['c1@test.local']);
      expect(await statuses(B)).toEqual(['CANCELLED']);
      await owner.query(`UPDATE academies SET emails_enabled = true WHERE id = $1`, [B.id]);
    });

    it('a busy academy does not make the others wait; a failing one does not stop them', async () => {
      for (let i = 0; i < 60; i++) await queue(B, `b${i}`);
      await queue(C, 'c1');
      await dispatcher.sweep();
      expect(provider.sent).toHaveLength(61);
      // one batch (50) per academy and round: C is served before the second batch of B
      expect(provider.sent.findIndex((m) => m.to.email === 'c1@test.local')).toBeLessThan(51);
      const directory = app.get(AcademyDirectory);
      const run = directory.run.bind(directory);
      vi.spyOn(directory, 'run').mockImplementation((academy, fn) => {
        if (academy.id === B.id) throw new Error('boom');
        return run(academy, fn);
      });
      await queue(B, 'bz');
      await queue(C, 'cz');
      expect(await dispatcher.sweep()).toMatchObject({ sent: 1 });
    });

    it('kick() sends what the request queued, for its academy only', async () => {
      await queue(B, 'b1');
      await queue(C, 'c1');
      const academy = await app.get(AcademyDirectory).resolve(B.slug);
      if (!academy) throw new Error('no academy');
      app.get(AcademyDirectory).run(academy, () => dispatcher.kick());
      await dispatcher.onModuleDestroy();
      await vi.waitFor(async () => expect(await statuses(B)).toEqual(['SENT']));
      expect(await statuses(C)).toEqual(['PENDING']);
    });

    it('POST /cron/email without a subdomain serves every academy with due emails', async () => {
      await queue(B, 'b1');
      await queue(C, 'c1');
      expect((await cron('email')).body).toMatchObject({ claimed: 2, sent: 2 });
      expect((await cron('email', B.slug)).body).toMatchObject({ claimed: 0 });
    });

    describe('B42 · emails of the plan per month', () => {
      const sent = (p: Pool, count: number, at = 'now()') =>
        owner.query(
          `INSERT INTO email_outbox (id, academy_id, template, status, to_email, subject, payload, idempotency_key, sent_at, updated_at)
           SELECT gen_random_uuid(), $1, 'ATTENDANCE_CONFIRMATION', 'SENT', 'x@test.local', 'Asunto', '{}', 'q' || gen_random_uuid(), ${at}, now()
             FROM generate_series(1, $2::int)`,
          [p.id, count],
        );
      const notice = (p: Pool, key: string) =>
        owner.query(
          `INSERT INTO email_outbox (id, academy_id, template, to_email, subject, payload, idempotency_key, updated_at)
           VALUES (gen_random_uuid(), $1, 'ATTENDANCE_CONFIRMATION', $2, 'Asunto', '{}', $2, now())`,
          [p.id, `${key}@test.local`],
        );
      const errors = async (p: Pool) =>
        (
          await owner.query(
            `SELECT last_error FROM email_outbox WHERE academy_id = $1 AND template = 'ATTENDANCE_CONFIRMATION' AND status <> 'SENT'`,
            [p.id],
          )
        ).rows.map((r) => String(r.last_error).split(':')[0]);

      it('used up: family notices stop, access emails leave, the others are not affected', async () => {
        await sent(B, 1_000);
        await notice(B, 'b1');
        await queue(B, 'b2');
        await notice(C, 'c1');
        await dispatcher.sweep();
        expect(provider.sent.map((m) => m.to.email)).toEqual(['b2@test.local']);
        expect(await errors(B)).toEqual(['QUOTA_EXCEEDED']);
        // C was tried (the test payload is empty on purpose): its own count is zero.
        expect(await errors(C)).toEqual(['PAYLOAD_INVALID']);
      });

      it('last month does not count, and a paid plan has more', async () => {
        await sent(B, 1_000, "now() - interval '40 days'");
        await notice(B, 'b1');
        await dispatcher.sweep();
        expect(await errors(B)).toEqual(['PAYLOAD_INVALID']);
        await owner.query(
          `DELETE FROM email_outbox WHERE academy_id = $1 AND template = 'ATTENDANCE_CONFIRMATION' AND status <> 'SENT'`,
          [B.id],
        );
        await sent(B, 1_000);
        await owner.query(
          `UPDATE academies SET status = 'ACTIVE', plan = 'BASIC', paid_until = now() + interval '20 days' WHERE id = $1`,
          [B.id],
        );
        try {
          await notice(B, 'b2');
          await dispatcher.sweep();
          expect(await errors(B)).toEqual(['PAYLOAD_INVALID']);
        } finally {
          await owner.query(
            `UPDATE academies SET status = 'TRIAL', plan = NULL, paid_until = NULL WHERE id = $1`,
            [B.id],
          );
        }
      });

      it('the administrators are told once at 80 % and once at 100 %', async () => {
        await owner.query(
          `INSERT INTO users (id, academy_id, username, role, password_hash, first_name, last_name, updated_at)
           VALUES (gen_random_uuid(), $1, 'b42-admin', 'SYSTEM_ADMIN', 'x', 'E2E', 'B42', now())`,
          [B.id],
        );
        const titles = async () =>
          (
            await owner.query(
              `SELECT title FROM notifications WHERE academy_id = $1 AND dedupe_key LIKE 'email-quota-%' ORDER BY created_at`,
              [B.id],
            )
          ).rows.map((r) => r.title);
        await sent(B, 799);
        await cron('reminders', B.slug).expect(200);
        expect(await titles()).toEqual([]);
        await sent(B, 1);
        await cron('reminders', B.slug).expect(200);
        await cron('reminders', B.slug).expect(200);
        expect(await titles()).toEqual(['Usaste el 80 % de los correos del mes']);
        await sent(B, 200);
        await cron('reminders', B.slug).expect(200);
        expect(await titles()).toEqual([
          'Usaste el 80 % de los correos del mes',
          'Se agotaron los correos del mes',
        ]);
      });
    });
  });

  it('the limit of reset emails for an address is counted in each academy', async () => {
    const forgot = (who: string) =>
      api.call(who, 'post', '/auth/password/forgot').send({ email: B.email });
    const count = async (p: Pool) =>
      Number(
        (
          await owner.query(
            `SELECT count(*) AS n FROM password_reset_tokens WHERE academy_id = $1`,
            [p.id],
          )
        ).rows[0].n,
      );
    for (let i = 0; i < 5; i++) expect((await forgot('b')).status).toBe(202);
    expect((await forgot('b')).status).toBe(429);
    expect(await count(B)).toBe(3);
    expect((await forgot('c')).status).toBe(202);
    expect(await count(C)).toBe(1);
  });

  describe('QR codes and photos', () => {
    let inB: Awaited<ReturnType<typeof enrolledStudent>>;
    beforeAll(async () => {
      inB = await enrolledStudent(api, fx, 'b');
    });

    it('a code names its academy and only works there', async () => {
      const code = await qrOf(api, 'b', inB.student.id);
      expect(parseQrPayload(code)).toMatchObject({
        academyId: B.id,
        studentId: inB.student.id,
        qrVersion: 1,
      });
      setLimaTime(app, day.date, '16:00');
      const other = await scan(api, 'c', code);
      expect([other.status, other.body.code]).toEqual([400, 'QR_INVALID']);
      const own = await scan(api, 'b', code);
      expect([own.status, own.body.result], JSON.stringify(own.body)).toEqual([200, 'RECORDED']);
    });

    it('ALQR1 codes of a dedicated installation work after its key is imported', async () => {
      const old = new QrSigner({
        QR_SIGNING_PRIVATE_KEY: Buffer.alloc(32, 9).toString('base64url'),
      } as AppConfig);
      const code = old.payload(inB.student.id, 1);
      setLimaTime(app, day.date, '16:05');
      expect((await scan(api, 'b', code)).body.code).toBe('QR_INVALID');
      expect((await api.call('b', 'get', '/qr/public-key')).body).not.toHaveProperty(
        'legacyPublicKey',
      );
      await owner.query(`UPDATE academies SET qr_legacy_public_key = $2 WHERE id = $1`, [
        B.id,
        old.publicKeyInfo.publicKey,
      ]);
      expect((await scan(api, 'b', code)).body.result).toBe('ALREADY_RECORDED');
      vi.restoreAllMocks();
      const keys = (await api.call('b', 'get', '/qr/public-key')).body;
      expect(keys).toMatchObject({
        academyId: B.id,
        legacyPublicKey: old.publicKeyInfo.publicKey,
      });
      const deviceId = await device(api, 'b');
      const roster = await api.call('b', 'get', `/offline/roster?deviceId=${deviceId}`);
      expect(roster.body.qrKey).toEqual(keys);
      const keyOfC = (await api.call('c', 'get', '/qr/public-key')).body;
      expect(keyOfC.academyId).toBe(C.id);
      expect(keyOfC.publicKey).not.toBe(keys.publicKey);
      // rotating still revokes the old code
      await api.call('b', 'post', `/students/${inB.student.id}/qr/rotate`).send({}).expect(200);
      setLimaTime(app, day.date, '16:10');
      expect((await scan(api, 'b', code)).body.code).toBe('QR_REVOKED');
    });

    it('photos live under the academy and their link only opens on its subdomain', async () => {
      await owner.query(`UPDATE guardians SET image_consent_at = now() WHERE id = $1`, [
        inB.guardianId,
      ]);
      const put = await api
        .call('b', 'put', `/students/${inB.student.id}/photo`)
        .set('Content-Type', 'image/png')
        .send(PNG);
      expect(put.status, JSON.stringify(put.body)).toBe(204);
      const { rows } = await owner.query(`SELECT photo_path FROM students WHERE id = $1`, [
        inB.student.id,
      ]);
      expect(rows[0].photo_path).toMatch(
        new RegExp(`^academies/${B.id}/students/${inB.student.id}/[0-9a-f-]{36}\\.png$`),
      );
      const { url } = (await api.call('b', 'get', `/students/${inB.student.id}/photo-url`)).body;
      expect(new URL(url).origin).toBe(academyOrigin(ORIGIN, B.slug));
      const open = (slug: string) =>
        request(app.getHttpServer()).get(new URL(url).pathname).set(ACADEMY_HEADER, slug);
      expect((await open(B.slug)).status).toBe(200);
      expect((await open(C.slug)).status).toBe(404);
      await api.call('b', 'delete', `/students/${inB.student.id}/photo`).expect(204);
    });
  });

  it('every Redis key belongs to an academy (except subdomains and the scheduler limit)', async () => {
    const redis = app.get(RedisService).client;
    const prefix = app.get<AppConfig>(APP_CONFIG).REDIS_KEY_PREFIX;
    const keys = (await redis.keys(`${prefix}*`)).map((k) => k.slice(prefix.length));
    expect(keys.some((k) => k.startsWith(`a:${B.id}:rl:`))).toBe(true);
    expect(keys.some((k) => k.startsWith(`a:${B.id}:debt:`))).toBe(true);
    const shared = keys.filter((k) => !/^a:[0-9a-f-]{36}:/.test(k));
    expect(shared.filter((k) => !/^(academy:slug:|rl:cron)/.test(k))).toEqual([]);
  });
});
