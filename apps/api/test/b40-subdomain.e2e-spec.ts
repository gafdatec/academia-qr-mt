// B40 (ADR-0001 §4) · pool mode: the subdomain (X-Academy) says the academy of each request.
// Two throwaway academies (B and C) of this file only, next to the installation's `academia`.
import { randomBytes } from 'node:crypto';
import { runInAcademy } from '@alq/database';
import { ACADEMY_HEADER, academyOrigin, addDaysIso, limaToday, TRIAL_DAYS } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AcademyDirectory } from '../src/infra/prisma/academy-directory.service.js';
import { PasswordHasher } from '../src/modules/auth/password-hasher.js';
import { SubscriptionService } from '../src/modules/subscription/subscription.service.js';
import { createAcademy, dropAcademy } from './support/academies.js';
import { ownerDatabaseUrl } from './support/app-role.js';
import { createTestApp } from './support/create-test-app.js';
import { login, ORIGIN, PASSWORD } from './support/fixtures.js';
import { Api } from './support/people.js';

const CRON = 'b40-cron-secret-0123456789abcdefghijklmnop';
const tag = randomBytes(3).toString('hex');
const SAME = `b40-same-${tag}@test.local`;
const today = limaToday();

interface Pool {
  slug: string;
  id: string;
  password: string;
  adminId: string;
}

describe('B40 · academy by subdomain (pool mode, e2e)', () => {
  let app: NestExpressApplication;
  let api: Api;
  let owner: pg.Client;
  let B: Pool;
  let C: Pool;

  async function user(id: string, role: 'SYSTEM_ADMIN' | 'GUARDIAN', name: string, pw: string) {
    const passwordHash = await new PasswordHasher().hash(pw);
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO users (id, academy_id, username, email, role, password_hash, first_name, last_name, must_change_password, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $2, $3::"UserRole", $4, 'E2E', 'B40', false, now()) RETURNING id`,
      [id, name, role, passwordHash],
    );
    return rows[0]?.id as string;
  }

  async function pool(letter: string, password: string): Promise<Pool> {
    const slug = `e2e-b40-${letter}-${tag}`;
    const id = await createAcademy(owner, slug);
    const adminId = await user(id, 'SYSTEM_ADMIN', SAME, password);
    await user(id, 'GUARDIAN', `b40-family-${tag}@test.local`, password);
    return { slug, id, password, adminId };
  }

  /** What the Panel will do (PB14): write the row, then the caches expire (here: at once). */
  async function provision(p: Pool, set: string, values: unknown[] = []) {
    await owner.query(`UPDATE academies SET ${set} WHERE id = $1`, [p.id, ...values]);
    await runInAcademy(p.id, () => app.get(SubscriptionService).invalidate());
  }

  const as = async (who: string, p: Pool, username = SAME) => {
    api.academies[who] = p.slug;
    api.sessions[who] = await login(app, username, p.password, p.slug);
  };

  beforeAll(async () => {
    app = await createTestApp({ TENANCY_MODE: 'pool', CRON_SECRET: CRON }, [], {
      realSubscription: true,
    });
    api = new Api(app);
    owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
    await owner.connect();
    const left = await owner.query<{ id: string }>(
      `SELECT id FROM academies WHERE slug LIKE 'e2e-b40-%'`,
    );
    for (const row of left.rows) await dropAcademy(owner, row.id);
    B = await pool('b', PASSWORD);
    C = await pool('c', `${PASSWORD}-C`);
    await as('b', B);
    await as('c', C);
  }, 60_000);

  afterAll(async () => {
    for (const p of [B, C]) if (p) await dropAcademy(owner, p.id);
    await owner?.end();
    await app?.close();
  });

  const get = (path: string, slug?: string) => {
    const req = request(app.getHttpServer()).get(`/api/v1${path}`);
    return slug === undefined ? req : req.set(ACADEMY_HEADER, slug);
  };

  it('missing, invalid, unknown and deleted subdomains answer the same 404; health needs none', async () => {
    const gone = await createAcademy(owner, `e2e-b40-x-${tag}`, { status: 'DELETING' });
    try {
      for (const slug of [
        undefined,
        '',
        'NOPE',
        'a, b',
        'www',
        'no-existe-b40',
        `e2e-b40-x-${tag}`,
      ]) {
        const res = await get('/me', slug);
        expect([slug, res.status, res.body.code]).toEqual([slug, 404, 'ACADEMY_NOT_FOUND']);
      }
    } finally {
      await dropAcademy(owner, gone);
    }
    expect((await get('/me', B.slug)).status).toBe(401);
    expect((await get('/health')).status).toBe(200);
    expect((await get('/health/ready', 'no-existe-b40')).status).toBe(200);
  });

  it('login enters the academy of the subdomain (same username in both)', async () => {
    expect((await api.call('b', 'get', '/me')).body.id).toBe(B.adminId);
    expect((await api.call('c', 'get', '/me')).body.id).toBe(C.adminId);
    api.academies.x = B.slug;
    const wrong = await api
      .call('x', 'post', '/auth/login')
      .send({ username: SAME, password: C.password });
    expect([wrong.status, wrong.body.code]).toEqual([401, 'INVALID_CREDENTIALS']);
  });

  it('access, refresh and logout of B do nothing on the subdomain of C', async () => {
    api.sessions.crossed = await login(app, SAME, B.password, B.slug);
    api.academies.crossed = C.slug;
    const me = await api.call('crossed', 'get', '/me');
    expect([me.status, me.body.code]).toEqual([401, 'UNAUTHORIZED']);
    const refresh = await api.call('crossed', 'post', '/auth/refresh');
    expect([refresh.status, refresh.body.code]).toEqual([401, 'SESSION_INVALID']);
    expect((await api.call('crossed', 'post', '/auth/logout')).status).toBe(204);
    // the session of B was neither rotated nor revoked
    api.academies.crossed = B.slug;
    expect((await api.call('crossed', 'get', '/me')).status).toBe(200);
    expect((await api.call('crossed', 'post', '/auth/refresh')).status).toBe(204);
  });

  it('CSRF: only the origin of the same academy may write', async () => {
    const post = (origin: string) =>
      request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set(ACADEMY_HEADER, B.slug)
        .set('Origin', origin);
    for (const origin of [academyOrigin(ORIGIN, C.slug), ORIGIN, 'https://evil.example']) {
      const res = await post(origin);
      expect([origin, res.status, res.body.code]).toEqual([origin, 403, 'ORIGIN_MISMATCH']);
    }
    expect((await post(academyOrigin(ORIGIN, B.slug))).status).toBe(204);
  });

  it('password reset: the link opens the academy and its token works only there', async () => {
    expect(
      (await api.call('b', 'post', '/auth/password/forgot').send({ email: SAME })).status,
    ).toBe(202);
    const { rows } = await owner.query<{ academy_id: string; url: string }>(
      `SELECT academy_id, payload->>'resetUrl' AS url FROM email_outbox
       WHERE to_email = $1 AND template = 'PASSWORD_RESET'`,
      [SAME],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.academy_id).toBe(B.id);
    const url = new URL(rows[0]?.url as string);
    expect(url.origin).toBe(academyOrigin(ORIGIN, B.slug));
    const token = url.searchParams.get('token');
    const res = await api
      .call('c', 'post', '/auth/password/reset')
      .send({ token, newPassword: 'Otra-Clave-2026!' });
    expect([res.status, res.body.code]).toEqual([400, 'INVALID_RESET_TOKEN']);
  });

  it('parallel requests of two academies always answer with their own user', async () => {
    const who = Array.from({ length: 60 }, (_, i) => (i % 2 ? 'b' : 'c'));
    const res = await Promise.all(who.map((w) => api.call(w, 'get', '/me')));
    expect(res.map((r) => [r.status, r.body.id])).toEqual(
      who.map((w) => [200, w === 'b' ? B.adminId : C.adminId]),
    );
  });

  describe('plan and suspension live in `academies`', () => {
    const state = async (who = 'b') => {
      const res = await api.call(who, 'get', '/subscription/status');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body;
    };

    it('trial: ends on trial_ends_at; an ACTIVE row without plan or date is still a trial', async () => {
      expect(await state()).toMatchObject({
        state: 'TRIAL',
        plan: null,
        accessUntil: addDaysIso(today, TRIAL_DAYS),
      });
      await provision(B, `trial_ends_at = $2`, [`${addDaysIso(today, 2)}T17:00:00Z`]);
      expect(await state()).toMatchObject({ state: 'TRIAL', accessUntil: addDaysIso(today, 2) });
      await provision(B, `status = 'ACTIVE', plan = 'STANDARD', trial_ends_at = $2`, [
        `${addDaysIso(today, -1)}T17:00:00Z`,
      ]);
      expect(await state()).toMatchObject({ state: 'SUSPENDED', reason: 'TRIAL_ENDED' });
      expect((await api.call('b', 'get', '/sites')).status).toBe(402);
    });

    it('paid plan: limit of the plan or of the academy, grace, then suspended for payment', async () => {
      const paid = `status = 'ACTIVE', plan = 'STANDARD', trial_ends_at = now(), paid_until = $2`;
      await provision(B, paid, [addDaysIso(today, 20)]);
      expect(await state()).toMatchObject({ state: 'ACTIVE', plan: 'STANDARD', studentLimit: 250 });
      await provision(B, `student_limit = 300`);
      expect((await state()).studentLimit).toBe(300);
      await provision(B, `plan = 'MULTISITE', student_limit = NULL`);
      expect((await state()).studentLimit).toBeNull();
      await provision(B, `paid_until = $2`, [addDaysIso(today, -7)]);
      expect(await state()).toMatchObject({ state: 'GRACE', accessUntil: today });
      await provision(B, `paid_until = $2`, [addDaysIso(today, -8)]);
      expect(await state()).toMatchObject({ state: 'SUSPENDED', reason: 'PAYMENT' });
      await provision(B, `paid_until = $2`, [addDaysIso(today, 20)]);
    });

    it('SUSPENDED by the Panel: staff only reach "Mi plan", families and other academies go on', async () => {
      await as('family', B, `b40-family-${tag}@test.local`);
      expect((await api.call('b', 'get', '/sites')).status).toBe(200);
      await provision(B, `status = 'SUSPENDED', suspended_at = now()`);
      const blocked = await api.call('b', 'get', '/sites');
      expect([blocked.status, blocked.body.code, blocked.body.reason]).toEqual([
        402,
        'SUBSCRIPTION_SUSPENDED',
        'PAYMENT',
      ]);
      expect(await state()).toMatchObject({
        state: 'SUSPENDED',
        accessUntil: addDaysIso(today, -1),
      });
      expect((await api.call('b', 'get', '/subscription')).body.instanceId).toBe(B.slug);
      expect((await api.call('family', 'get', '/notifications')).status).toBe(200);
      // the state is cached per academy
      expect((await api.call('c', 'get', '/sites')).status).toBe(200);
      expect((await state('c')).state).toBe('TRIAL');
      await provision(B, `status = 'ACTIVE', suspended_at = NULL`);
      expect((await api.call('b', 'get', '/sites')).status).toBe(200);
    });

    it('ALQL1 licenses are not accepted in a pool', async () => {
      const res = await api
        .call('b', 'post', '/subscription/license')
        .send({ token: 'ALQL1.abc.def', acceptances: [] });
      expect([res.status, res.body.code]).toEqual([503, 'LICENSE_NOT_CONFIGURED']);
    });
  });

  it('the dashboard cache of one academy is never served to another', async () => {
    await owner.query(
      `INSERT INTO sites (id, academy_id, code, name, address, district, updated_at)
       VALUES (gen_random_uuid(), $1, 'ZBFO-01', 'L', 'Av. 1', 'Lima', now())`,
      [B.id],
    );
    await owner.query(
      `INSERT INTO students (id, academy_id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
       SELECT gen_random_uuid(), $1, s.id, 'E2E', 'B40', '71119990', '2015-01-01', '2026-01-05', now()
       FROM sites s WHERE s.academy_id = $1`,
      [B.id],
    );
    expect((await api.call('b', 'get', '/dashboard')).body.activeStudents).toBe(1);
    expect((await api.call('c', 'get', '/dashboard')).body.activeStudents).toBe(0);
  });

  it('cron jobs run for the academy they name', async () => {
    const cron = () =>
      request(app.getHttpServer())
        .post('/api/v1/cron/purge?dryRun=1')
        .set('Authorization', `Bearer ${CRON}`);
    // B41: without a subdomain the job is for the whole pool (a dry run names its academy)
    expect((await cron()).status).toBe(400);
    expect((await cron().set(ACADEMY_HEADER, 'no-existe-b40')).body.code).toBe('ACADEMY_NOT_FOUND');
    expect((await cron().set(ACADEMY_HEADER, B.slug)).status).toBe(200);
  });

  it('subdomains are cached: the second request does not ask Postgres', async () => {
    const directory = app.get(AcademyDirectory);
    const lookup = vi.spyOn(directory as unknown as { lookup: () => unknown }, 'lookup');
    expect(await directory.resolve(B.slug)).toEqual({
      id: B.id,
      slug: B.slug,
      name: `Academia ${B.slug}`,
    });
    expect(await directory.resolve('no-existe-b40')).toBeNull();
    const calls = lookup.mock.calls.length;
    await directory.resolve(B.slug);
    await directory.resolve('no-existe-b40');
    expect(lookup.mock.calls.length).toBe(calls);
    lookup.mockRestore();
  });

  it('Redis down: resolves from Postgres. Database down: 503, never 404', async () => {
    const noRedis = await createTestApp({
      TENANCY_MODE: 'pool',
      REDIS_URL: 'redis://127.0.0.1:1',
    });
    try {
      const res = await request(noRedis.getHttpServer())
        .get('/api/v1/me')
        .set('Cookie', api.sessions.c?.cookie ?? '')
        .set(ACADEMY_HEADER, C.slug);
      expect([res.status, res.body.id]).toEqual([200, C.adminId]);
    } finally {
      await noRedis.close();
    }
    const noDb = await createTestApp({
      TENANCY_MODE: 'pool',
      DATABASE_URL: 'postgresql://nobody:nopass@127.0.0.1:1/none',
    });
    try {
      const res = await request(noDb.getHttpServer()).get('/api/v1/me').set(ACADEMY_HEADER, C.slug);
      expect([res.status, res.body.code]).toEqual([503, 'DATABASE_UNAVAILABLE']);
      expect((await request(noDb.getHttpServer()).get('/api/v1/health')).status).toBe(200);
    } finally {
      await noDb.close();
    }
  });

  it('a dedicated installation ignores X-Academy and refuses sessions of another academy', async () => {
    const dedicated = await createTestApp();
    try {
      const http = request(dedicated.getHttpServer());
      const cookie = api.sessions.b?.cookie ?? '';
      const res = await http.get('/api/v1/me').set('Cookie', cookie).set(ACADEMY_HEADER, B.slug);
      expect([res.status, res.body.code]).toEqual([401, 'UNAUTHORIZED']);
      const wrong = await http
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .set(ACADEMY_HEADER, B.slug)
        .send({ username: SAME, password: B.password });
      expect(wrong.status).toBe(401);
    } finally {
      await dedicated.close();
    }
  });
});
