// B39 (ADR-0001 §4) · cross-academy harness. Two academies in the same database, the API
// connected as alq_app (no BYPASSRLS) in pool mode (B40: each academy calls its own subdomain).
// Academy A is the installation's (`academia`); academy B is created here (as the owner) and
// removed at the end.
//   1. EVERY route with an id in its path (read from the OpenAPI document of the running app, so
//      a new route fails here until it is mapped) is called by the SYSTEM_ADMIN of one academy
//      with the ids of the other: 404, no data of the other academy in the answer, and the other
//      academy's rows are byte-for-byte unchanged afterwards. Both directions.
//      B40: the session of one academy on the subdomain of the other is 401 on every route.
//   2. Every list/summary GET (no path id) answered to A carries nothing of B, also when B's ids
//      are passed as filters.
//   3. Writes that reference B's rows in their body are refused and change nothing in B.
//   4. The five lookups by a key that stopped being unique in B38 (B38-08: clientRef of scans,
//      manual attendance, payments and offline sync; sha256 of imports) plus username and site
//      code: the same key in both academies never reaches the other academy's row.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { runInAcademy } from '@alq/database';
import { addDaysIso, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '../src/common/auth/access-token.service.js';
import { AcademyDirectory } from '../src/infra/prisma/academy-directory.service.js';
import { newOpaqueToken } from '../src/modules/auth/opaque-token.js';
import { createAcademy, dropAcademy } from './support/academies.js';
import { ownerDatabaseUrl } from './support/app-role.js';
import {
  classDay,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { cleanupCatalog, createPlan } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import {
  Fixtures,
  login,
  PASSWORD,
  type Session,
  sessionCookie,
  uniqueSiteCode,
} from './support/fixtures.js';
import { buildXlsx, excelDate, HEADERS, type TestCell } from './support/import-xlsx.js';
import { device, lima, manualCmd, scanCmd, sync } from './support/offline.js';
import { Api, cleanupPeople } from './support/people.js';
import { PANEL_PUBLIC_KEY } from './support/provisioning.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface AcademyData {
  key: 'A' | 'B';
  academyId: string;
  slug: string;
  fx: Fixtures;
  /** session names in `api.sessions` */
  sys: string;
  site: string;
  siteId: string;
  siteName: string;
  userIds: { sys: string; site: string };
  usernames: { sys: string };
  ids: Record<string, string>;
  /** strings that must never appear in an answer to the other academy */
  markers: string[];
}

/**
 * Rows of `academyId`, table by table, as one hash (owner connection, no RLS).
 * Academy B belongs to this file only: all its rows. Academy A is the deployment's, which the
 * other e2e files (running in parallel) keep writing: only the rows that mention one of the
 * harness's ids of A (its rows and their children), without the in-app notices and emails that
 * the cron e2e of other files send to every SYSTEM_ADMIN.
 */
async function fingerprint(
  owner: pg.Client,
  academyId: string,
  only: string[] | null = null,
): Promise<Record<string, string>> {
  const { rows: tables } = await owner.query<{ t: string }>(
    `SELECT c.relname AS t FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1`,
  );
  const out: Record<string, string> = {};
  for (const { t } of tables) {
    if (only && (t === 'notifications' || t === 'email_outbox')) continue;
    const id = pg.escapeIdentifier(t);
    const scoped = only
      ? `AND EXISTS (SELECT 1 FROM jsonb_each_text(to_jsonb(x)) e WHERE e.value = ANY ($2::text[]))`
      : '';
    const { rows } = await owner.query<{ h: string }>(
      `SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h
       FROM public.${id} x WHERE academy_id = $1 ${scoped}`,
      only ? [academyId, only] : [academyId],
    );
    out[t] = rows[0]?.h ?? '';
  }
  out.academies = (
    await owner.query<{ h: string }>(`SELECT md5(a::text) AS h FROM academies a WHERE id = $1`, [
      academyId,
    ])
  ).rows[0]?.h as string;
  return out;
}

describe('B39 · tenant isolation between two academies (e2e, every endpoint)', () => {
  let app: NestExpressApplication;
  let api: Api;
  let owner: pg.Client;
  let A: AcademyData;
  let B: AcademyData;
  const day = classDay();
  const today = limaToday();
  const tag = randomBytes(3).toString('hex');

  /** Session of an existing user of `academyId` without going through login. */
  async function mint(
    fx: Fixtures,
    academyId: string,
    user: { id: string },
    role: 'SYSTEM_ADMIN' | 'SITE_ADMIN',
  ) {
    const refresh = newOpaqueToken();
    const session = await runInAcademy(academyId, () =>
      fx.db.session.create({
        data: {
          userId: user.id,
          familyId: randomUUID(),
          refreshTokenHash: refresh.hash,
          expiresAt: new Date(Date.now() + 3_600_000),
        },
        select: { id: true },
      }),
    );
    const access = await app
      .get(AccessTokenService)
      .sign({ userId: user.id, sessionId: session.id, role, academyId });
    return { access, refresh: refresh.token, cookie: sessionCookie(access, refresh.token) };
  }

  /** The same rows in both academies (site name shared on purpose: same import file). */
  async function seed(
    key: 'A' | 'B',
    academyId: string,
    slug: string,
    siteName: string,
  ): Promise<AcademyData> {
    const fx = new Fixtures(app);
    return runInAcademy(academyId, async () => {
      const site = await fx.db.site.create({
        data: {
          code: uniqueSiteCode(),
          name: siteName,
          address: 'Av. Test 123',
          district: 'San Borja',
        },
        select: { id: true },
      });
      const sysUser = await fx.user(`sys${key.toLowerCase()}`, 'SYSTEM_ADMIN');
      const siteUser = await fx.user(`site${key.toLowerCase()}`, 'SITE_ADMIN', {
        sites: [site.id],
      });
      const sys = `${key}sys`;
      const siteSession = `${key}site`;
      api.academies[sys] = slug;
      api.academies[siteSession] = slug;
      api.sessions[sys] = await mint(fx, academyId, sysUser, 'SYSTEM_ADMIN');
      api.sessions[siteSession] = await mint(fx, academyId, siteUser, 'SITE_ADMIN');

      const e = await enrolledStudent(api, fx, siteSession);
      const group = await api.call(siteSession, 'get', `/groups/${e.group.id}`);
      const scheduleId = group.body.schedules?.[0]?.id as string;
      const plan = await createPlan(api, siteSession, undefined);
      const charge = await fx.db.charge.create({
        data: {
          studentId: e.student.id,
          siteId: site.id,
          concept: 'OTHER',
          description: `Cargo ${key} ${tag}`,
          amount: '50.00',
          dueDate: new Date(`${addDaysIso(today, 10)}T00:00:00Z`),
        },
        select: { id: true },
      });
      const payment = await fx.db.payment.create({
        data: {
          studentId: e.student.id,
          siteId: site.id,
          receiptNumber: `B39-${key}-${tag}`,
          amount: '10.00',
          method: 'CASH',
          paidAt: new Date(),
          registeredById: siteUser.id,
        },
        select: { id: true },
      });
      const attendance = await fx.db.attendance.create({
        data: {
          studentId: e.student.id,
          siteId: site.id,
          groupId: e.group.id,
          sessionDate: new Date(`${addDaysIso(day.date, -7)}T00:00:00Z`),
          checkedInAt: new Date(`${addDaysIso(day.date, -7)}T21:05:00Z`),
          status: 'PRESENT',
          method: 'MANUAL',
          notes: `B39 ${key}`,
        },
        select: { id: true },
      });
      const deviceId = await device(api, siteSession);
      const cancellation = await fx.db.classCancellation.create({
        data: {
          siteId: site.id,
          groupId: e.group.id,
          groupScheduleId: scheduleId,
          sessionDate: new Date(`${addDaysIso(day.date, 7)}T00:00:00Z`),
          reason: `Lluvia ${key}`,
          createdById: siteUser.id,
        },
        select: { id: true },
      });
      const uniform = await fx.db.uniformDelivery.create({
        data: {
          studentId: e.student.id,
          siteId: site.id,
          deliveredOn: new Date(`${today}T00:00:00Z`),
          items: `Polo ${key}`,
          deliveredById: siteUser.id,
        },
        select: { id: true },
      });
      const leave = await fx.db.enrollmentLeave.create({
        data: {
          enrollmentId: e.enrollmentId,
          studentId: e.student.id,
          siteId: site.id,
          startDate: new Date(`${addDaysIso(day.date, 14)}T00:00:00Z`),
          endDate: new Date(`${addDaysIso(day.date, 15)}T00:00:00Z`),
          reason: `Viaje ${key}`,
          createdById: siteUser.id,
        },
        select: { id: true },
      });
      const notification = await fx.db.notification.create({
        data: { userId: sysUser.id, type: 'SYSTEM', title: `Aviso ${key}`, body: `B39 ${tag}` },
        select: { id: true },
      });
      const outbox = await fx.db.emailOutbox.create({
        data: {
          template: 'PASSWORD_RESET',
          toEmail: `b39-${key}-${tag}@test.local`,
          subject: `B39 ${key}`,
          payload: {},
          status: 'FAILED',
          idempotencyKey: `b39-${key}-${tag}`,
        },
        select: { id: true },
      });
      const batch = await fx.db.importBatch.create({
        data: {
          fileName: `b39-${key}.xlsx`,
          sha256: createHash('sha256').update(`b39-${key}-${tag}`).digest('hex'),
          summary: {},
          createdById: sysUser.id,
        },
        select: { id: true },
      });
      const content = `Términos ${key} ${tag}`;
      const acceptance = await fx.db.legalAcceptance.create({
        data: {
          documentId: 'terms',
          version: '1.0',
          contentSha256: createHash('sha256').update(content).digest('hex'),
          content,
          profileSnapshot: {},
          userId: sysUser.id,
        },
        select: { id: true },
      });
      const ids: Record<string, string> = {
        sites: site.id,
        users: siteUser.id,
        students: e.student.id,
        guardians: e.guardianId,
        guardianId: e.guardianId,
        groups: e.group.id,
        scheduleId,
        'fee-plans': plan.id,
        enrollments: e.enrollmentId,
        charges: charge.id,
        payments: payment.id,
        attendance: attendance.id,
        devices: deviceId,
        'class-cancellations': cancellation.id,
        'uniform-deliveries': uniform.id,
        leaves: leave.id,
        notifications: notification.id,
        'email-outbox': outbox.id,
        imports: batch.id,
        'legal/acceptances': acceptance.id,
      };
      return {
        key,
        academyId,
        slug,
        fx,
        sys,
        site: siteSession,
        siteId: site.id,
        siteName,
        userIds: { sys: sysUser.id, site: siteUser.id },
        usernames: { sys: `e2e-sys${key.toLowerCase()}-${fx.tag}@test.local` },
        ids,
        markers: [...new Set(Object.values(ids)), fx.tag, e.student.documentNumber],
      };
    });
  }

  beforeAll(async () => {
    app = await createTestApp({
      TENANCY_MODE: 'pool',
      PROVISIONING_PUBLIC_KEY: PANEL_PUBLIC_KEY, // on, so a session gets 401 and not 503
    });
    api = new Api(app);
    owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
    await owner.connect();
    // a crashed earlier run must not leave a second academy behind
    const left = await owner.query<{ id: string }>(
      `SELECT id FROM academies WHERE slug LIKE 'e2e-b39-%'`,
    );
    for (const row of left.rows) await dropAcademy(owner, row.id);
    const home = (await app.get(AcademyDirectory).resolve('academia'))?.id as string;
    const slugB = `e2e-b39-${tag}`;
    const siteName = `E2E B39 ${tag}`;
    A = await seed('A', home, 'academia', siteName);
    B = await seed('B', await createAcademy(owner, slugB), slugB, siteName);
  }, 120_000);

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    if (B) await dropAcademy(owner, B.academyId);
    if (A) {
      await cleanupCatalog(A.fx);
      await cleanupPeople(A.fx);
      await A.fx.cleanup();
      await owner.query(`UPDATE sites SET deleted_at = now() WHERE id = $1`, [A.siteId]);
    }
    await owner?.end();
    await app?.close();
  });

  // ---------------------------------------------------------------------------
  // 1 · every route with an id in its path
  // ---------------------------------------------------------------------------

  /** Path parameters that are not rows of an academy (documented, never an academy's data). */
  const NOT_ACADEMY_IDS: Record<string, string> = {
    'GET /api/v1/legal/{doc}': 'published legal text (same for everyone)',
    'GET /api/v1/legal/{doc}/versions': 'published legal text (same for everyone)',
    'GET /api/v1/legal/{doc}/versions/{version}': 'published legal text (same for everyone)',
    'GET /api/v1/storage/local/{token}':
      'local disk driver only: signed, expiring token; files per academy come in B41',
    'PUT /api/v1/onboarding/tours/{key}': 'tour key of the caller (a constant, not a row)',
  };

  /** Minimal valid bodies, so the call reaches the lookup instead of the validation pipe. */
  const BODIES: Record<string, unknown> = {
    'PATCH /api/v1/attendance/{id}': { status: 'EXCUSED', notes: 'Corrección B39' },
    'PATCH /api/v1/enrollments/{id}': { discountPercent: 10 },
    'PATCH /api/v1/fee-plans/{id}': { name: 'Plan B39' },
    'PATCH /api/v1/groups/{id}': { name: 'Grupo B39' },
    'PATCH /api/v1/groups/{id}/schedules/{scheduleId}': { location: 'Cancha B39' },
    'PATCH /api/v1/guardians/{id}': { phone: '912345678' },
    'PATCH /api/v1/guardians/{id}/account': { status: 'INACTIVE' },
    'PATCH /api/v1/sites/{id}': { name: 'Local B39' },
    'PATCH /api/v1/students/{id}': { notes: 'B39' },
    'PATCH /api/v1/students/{id}/account': { status: 'INACTIVE' },
    'PATCH /api/v1/students/{id}/guardians/{guardianId}': { receivesNotifications: false },
    'PATCH /api/v1/users/{id}': { firstName: 'B39' },
    'POST /api/v1/charges/{id}/waive': { reason: 'Condonación B39' },
    'POST /api/v1/enrollments/{id}/end': { endDate: today, reason: 'B39' },
    'POST /api/v1/enrollments/{id}/leaves': {
      startDate: addDaysIso(day.date, 21),
      endDate: addDaysIso(day.date, 22),
      reason: 'Viaje B39',
    },
    'POST /api/v1/groups/{id}/schedules': {
      weekday: 'FRIDAY',
      startTime: '08:00',
      endTime: '09:00',
      location: null,
    },
    'POST /api/v1/leaves/{id}/end-early': { lastDay: addDaysIso(day.date, 14) },
    'POST /api/v1/leaves/{id}/cancel': { reason: 'B39' },
    'POST /api/v1/payments/{id}/void': { reason: 'Anulación B39' },
    'POST /api/v1/students/{id}/guardians': {
      mode: 'existing',
      documentNumber: '12345678',
      relationship: 'FATHER',
    },
    'POST /api/v1/students/{id}/uniform-deliveries': { items: 'Polo B39' },
    'POST /api/v1/students/{id}/debt-reminder': {},
    'POST /api/v1/class-cancellations/{id}/revoke': { reason: 'B39' },
    'POST /api/v1/uniform-deliveries/{id}/revoke': { reason: 'B39' },
    'PUT /api/v1/charges/{id}/installments': {
      parts: [
        { amount: '25.00', dueDate: addDaysIso(today, 10) },
        { amount: '25.00', dueDate: addDaysIso(today, 40) },
      ],
    },
  };

  function routes(): { method: string; path: string; key: string }[] {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().build());
    const out: { method: string; path: string; key: string }[] = [];
    for (const [path, ops] of Object.entries(doc.paths)) {
      for (const method of Object.keys(ops)) {
        out.push({ method: method.toUpperCase(), path, key: `${method.toUpperCase()} ${path}` });
      }
    }
    return out;
  }

  /** Fills the path with the victim's ids; null when a parameter has no mapping. */
  function fill(path: string, victim: AcademyData): string | null {
    const resource = path.replace(/^\/api\/v1\//, '').split('/{')[0] ?? '';
    let ok = true;
    const filled = path.replace(/\{([^}]+)\}/g, (_, name: string) => {
      const value = name === 'id' ? victim.ids[resource] : victim.ids[name];
      if (!value) ok = false;
      return value ?? '';
    });
    return ok ? filled.replace(/^\/api\/v1/, '') : null;
  }

  function leaks(body: unknown, victim: AcademyData, url: string): string[] {
    const text = JSON.stringify(body ?? null);
    // the problem's `instance` echoes the requested path (ids the attacker already sent)
    const scrubbed = url ? text.split(url.split('?')[0] ?? url).join('') : text;
    return victim.markers.filter((m) => m && scrubbed.includes(m));
  }

  async function attackIdRoutes(attacker: AcademyData, victim: AcademyData) {
    // A is shared with the other e2e files: only the harness's own rows of A
    const only = victim.key === 'A' ? [...new Set(Object.values(victim.ids))] : null;
    const before = await fingerprint(owner, victim.academyId, only);
    const unmapped: string[] = [];
    const wrong: string[] = [];
    let checked = 0;
    for (const r of routes()) {
      // PB14: signed by the Panel, never by a user (pb14-provisioning.e2e-spec.ts).
      if (r.path.startsWith('/api/v1/provisioning/')) continue;
      if (!r.path.includes('{') || NOT_ACADEMY_IDS[r.key]) continue;
      const url = fill(r.path, victim);
      if (!url) {
        unmapped.push(r.key);
        continue;
      }
      const method = r.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
      let req = api.call(attacker.sys, method, url, attacker.siteId);
      if (r.key === 'PUT /api/v1/students/{id}/photo') {
        req = req.set('Content-Type', 'image/png').send(Buffer.from('89504e470d0a1a0a', 'hex'));
      } else if (r.key === 'POST /api/v1/students/{id}/whatsapp-reminder') {
        req = req.send({ guardianId: victim.ids.guardianId, clientRef: uuidv7() });
      } else if (method !== 'get' && method !== 'delete') {
        req = req.send((BODIES[r.key] as object | undefined) ?? {});
      }
      const res = await req;
      checked += 1;
      const leaked = leaks(res.body, victim, `/api/v1${url}`);
      if (res.status !== 404 || leaked.length > 0) {
        wrong.push(`${r.key} → ${res.status} ${res.body?.code ?? ''} ${leaked.join(',')}`);
      }
    }
    expect(unmapped, 'routes with an id that the harness does not map yet').toEqual([]);
    expect(wrong, 'routes that did not answer 404 to the other academy').toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(70);
    expect(await fingerprint(owner, victim.academyId, only)).toEqual(before);
  }

  it('A cannot read, change or delete any row of B through any route with an id (404)', async () => {
    await attackIdRoutes(A, B);
  }, 120_000);

  it('and B cannot do it to A either', async () => {
    await attackIdRoutes(B, A);
  }, 120_000);

  it('B40 · a session is refused (401) on the subdomain of the other academy, on every route', async () => {
    const isPublic =
      /\/(auth\/(login|refresh|logout|password\/(forgot|reset))|health.*|legal(\/\{doc\}.*)?|cron\/.*|academy\/(brand|logo)|trial-signups(\/confirm)?|storage\/local\/.*)$/;
    const before = await fingerprint(owner, B.academyId);
    const open: string[] = [];
    let checked = 0;
    api.sessions.crossed = api.sessions[A.sys] as Session;
    api.academies.crossed = B.slug;
    for (const r of routes()) {
      if (isPublic.test(r.path)) continue;
      const url = fill(r.path, B) ?? r.path.replace(/^\/api\/v1/, '').replace(/\{[^}]+\}/g, 'x');
      const method = r.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
      const res = await api.call('crossed', method, url);
      checked += 1;
      if (res.status !== 401) open.push(`${r.key} → ${res.status} ${res.body?.code ?? ''}`);
    }
    expect(open).toEqual([]);
    expect(checked).toBeGreaterThan(110);
    expect(await fingerprint(owner, B.academyId)).toEqual(before);
  }, 120_000);

  // ---------------------------------------------------------------------------
  // 2 · lists and summaries
  // ---------------------------------------------------------------------------

  it('lists, searches, reports and dashboards of A carry nothing of B (also with B ids as filters)', async () => {
    const found: string[] = [];
    const filters = [
      '',
      `?siteId=${B.siteId}`,
      `?studentId=${B.ids.students}`,
      `?groupId=${B.ids.groups}&enrollmentId=${B.ids.enrollments}`,
      `?q=${B.fx.tag}`,
    ];
    let checked = 0;
    for (const r of routes()) {
      if (r.method !== 'GET' || r.path.includes('{')) continue;
      const base = r.path.replace(/^\/api\/v1/, '');
      for (const f of filters) {
        const res = await api.call(A.sys, 'get', `${base}${f}`, A.siteId).buffer(true);
        checked += 1;
        const text =
          res.body instanceof Buffer ? res.body.toString('utf8') : JSON.stringify(res.body);
        const hit = B.markers.filter((m) => text.includes(m));
        if (hit.length > 0) found.push(`GET ${base}${f} → ${res.status} ${hit.join(',')}`);
      }
    }
    expect(found).toEqual([]);
    expect(checked).toBeGreaterThan(150);
  }, 180_000);

  // ---------------------------------------------------------------------------
  // 3 · writes that point to B's rows in their body
  // ---------------------------------------------------------------------------

  it('writes of A that reference rows of B are refused and change nothing in B', async () => {
    const before = await fingerprint(owner, B.academyId);
    const sends: [string, string, unknown][] = [
      [
        'post',
        '/enrollments',
        { studentId: B.ids.students, groupId: B.ids.groups, startDate: today },
      ],
      [
        'post',
        '/attendance',
        {
          studentId: B.ids.students,
          groupId: B.ids.groups,
          status: 'PRESENT',
          notes: 'B39',
          clientRef: uuidv7(),
        },
      ],
      [
        'post',
        '/payments',
        { studentId: B.ids.students, amount: '5.00', method: 'CASH', clientRef: uuidv7() },
      ],
      [
        'post',
        '/charges',
        {
          studentId: B.ids.students,
          concept: 'OTHER',
          description: 'B39',
          amount: '5.00',
          dueDate: today,
        },
      ],
      [
        'post',
        '/class-cancellations',
        { groupId: B.ids.groups, sessionDate: day.date, reason: 'B39' },
      ],
      [
        'post',
        '/groups',
        { siteId: B.siteId, name: 'Grupo B39', category: 'Sub-10', capacity: 10, schedules: [] },
      ],
      ['post', '/fee-plans', { siteId: B.siteId, name: 'Plan B39', amount: '10.00' }],
      [
        'post',
        '/users',
        {
          username: `b39-${tag}@test.local`,
          role: 'SITE_ADMIN',
          firstName: 'B',
          lastName: '39',
          siteIds: [B.siteId],
        },
      ],
      [
        'post',
        `/students/${A.ids.students}/guardians`,
        { mode: 'existing', guardianId: B.ids.guardians, relationship: 'FATHER' },
      ],
      ['post', '/devices', { id: uuidv7(), label: 'B39', siteId: B.siteId }],
    ];
    const accepted: string[] = [];
    for (const [method, path, body] of sends) {
      const res = await api.call(A.sys, method as 'post', path, A.siteId).send(body as object);
      if (res.status < 400 || leaks(res.body, B, '').length > 0) {
        accepted.push(
          `${method} ${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 120)}`,
        );
      }
    }
    // the QR of a student of B, scanned by A (same signing key until QR v2, B41)
    setLimaTime(app, day.date, '16:05');
    const qrB = await qrOf(api, B.site, B.ids.students as string);
    const scanned = await scan(api, A.sys, qrB, {}).set('x-site-id', A.siteId);
    if (scanned.status < 400) accepted.push(`scan of B's QR → ${scanned.status}`);
    expect(accepted).toEqual([]);
    expect(await fingerprint(owner, B.academyId)).toEqual(before);
  }, 60_000);

  // ---------------------------------------------------------------------------
  // 4 · keys that are unique per academy (B38-08) and login
  // ---------------------------------------------------------------------------

  it('B38-08 · scan: the same clientRef in both academies records in each one', async () => {
    const clientRef = uuidv7();
    setLimaTime(app, day.date, '16:05');
    const qrB = await qrOf(api, B.site, B.ids.students as string);
    const qrA = await qrOf(api, A.site, A.ids.students as string);
    const inB = await scan(api, B.site, qrB, { clientRef });
    expect([inB.status, inB.body.result]).toEqual([200, 'RECORDED']);
    const inA = await scan(api, A.site, qrA, { clientRef });
    expect([inA.status, inA.body.result], JSON.stringify(inA.body)).toEqual([200, 'RECORDED']);
    expect(inA.body.attendance.id).not.toBe(inB.body.attendance.id);
    const replay = await scan(api, A.site, qrA, { clientRef });
    expect(replay.body.attendance?.id).toBe(inA.body.attendance.id);
  });

  it('B38-08 · manual attendance: the same clientRef in both academies', async () => {
    const clientRef = uuidv7();
    setLimaTime(app, day.date, '16:10');
    const manual = (who: AcademyData) =>
      api.call(who.site, 'post', '/attendance').send({
        studentId: who.ids.students,
        groupId: who.ids.groups,
        status: 'EXCUSED',
        notes: `Manual ${who.key}`,
        clientRef,
      });
    // the scan above may have recorded today: use another student's day? the manual record
    // of the same student and group on the same day is ALREADY_RECORDED; both academies behave
    // the same, and neither sees the other's row.
    const inB = await manual(B);
    const inA = await manual(A);
    expect(inA.status, JSON.stringify(inA.body)).toBe(inB.status);
    if (inA.body.attendance?.id && inB.body.attendance?.id) {
      expect(inA.body.attendance.id).not.toBe(inB.body.attendance.id);
    }
    const rows = await owner.query<{ academy_id: string }>(
      `SELECT academy_id FROM attendances WHERE client_ref = $1 ORDER BY 1`,
      [clientRef],
    );
    for (const r of rows.rows) expect([A.academyId, B.academyId]).toContain(r.academy_id);
    expect(leaks(inA.body, B, '')).toEqual([]);
  });

  it('B38-08 · payments: the same clientRef in both academies creates one payment in each', async () => {
    const clientRef = uuidv7();
    const pay = (who: AcademyData) =>
      api
        .call(who.site, 'post', '/payments')
        .send({ studentId: who.ids.students, amount: '7.00', method: 'CASH', clientRef });
    const inB = await pay(B);
    expect(inB.status, JSON.stringify(inB.body)).toBe(201);
    const inA = await pay(A);
    expect(inA.status, JSON.stringify(inA.body)).toBe(201);
    const rows = await owner.query<{ academy_id: string; student_id: string }>(
      `SELECT academy_id, student_id FROM payments WHERE client_ref = $1`,
      [clientRef],
    );
    expect(rows.rows).toHaveLength(2);
    expect(new Set(rows.rows.map((r) => r.academy_id))).toEqual(
      new Set([A.academyId, B.academyId]),
    );
    expect(leaks(inA.body, B, '')).toEqual([]);
    // replay in A answers A's payment
    const again = await pay(A);
    expect([200, 201]).toContain(again.status);
    expect(leaks(again.body, B, '')).toEqual([]);
  });

  it('B38-08 · offline sync: the same clientRef in both academies is applied in each', async () => {
    setLimaTime(app, day.date, '18:30');
    const clientRef = uuidv7();
    const run = async (who: AcademyData) => {
      const dev = await device(api, who.site);
      return sync(api, who.site, dev, lima(day.date, '18:30'), [
        manualCmd(
          {
            studentId: who.ids.students as string,
            groupId: who.ids.groups as string,
            status: 'PRESENT',
          },
          lima(addDaysIso(day.date, -14), '16:05'),
          clientRef,
        ),
      ]);
    };
    const inB = await run(B);
    expect(inB.status, JSON.stringify(inB.body)).toBe(200);
    const inA = await run(A);
    expect(inA.status, JSON.stringify(inA.body)).toBe(200);
    expect(inA.body.results[0]?.outcome, JSON.stringify(inA.body)).toBe(
      inB.body.results[0]?.outcome,
    );
    expect(inA.body.results[0]?.outcome).not.toBe('duplicate');
    expect(leaks(inA.body, B, '')).toEqual([]);
    // a scan command with B's QR in A's batch is never applied
    const dev = await device(api, A.site);
    const qrB = await qrOf(api, B.site, B.ids.students as string);
    const foreign = await sync(api, A.site, dev, lima(day.date, '18:30'), [
      scanCmd(qrB, lima(addDaysIso(day.date, -21), '16:05')),
    ]);
    expect(foreign.body.results?.[0]?.outcome).not.toBe('applied');
  });

  it('B38-08 · imports: the same file (sha256) loads in both academies', async () => {
    const g = String(40_000_000 + Math.floor(Math.random() * 9_000_000));
    const s = String(50_000_000 + Math.floor(Math.random() * 9_000_000));
    const guardian: TestCell[] = [
      1,
      'DNI',
      g,
      `Rojas ${tag}`,
      'Rosa',
      '987654321',
      `rosa.${g}@correo.pe`,
      'Jr. Puno 456',
      'Sí',
      'Sí',
      'No',
    ];
    const student: TestCell[] = [
      1,
      A.siteName,
      `Quispe ${tag}`,
      'Mateo',
      'DNI',
      s,
      excelDate('2015-04-10'),
      excelDate('2025-02-03'),
      'Sub-10 Carga',
      'Mensualidad Carga',
      null,
      null,
      excelDate(addDaysIso(today, 20)),
      null,
      'No',
      g,
      'Madre',
      null,
      null,
      null,
    ];
    const file = buildXlsx({
      Locales: [[...HEADERS.Locales], [1, A.siteName, 'Av. Test 123', 'San Borja']],
      Grupos: [
        [...HEADERS.Grupos],
        [
          1,
          A.siteName,
          'Sub-10 Carga',
          'Sub-10',
          2014,
          2016,
          'Luis Mendoza',
          20,
          'Lunes',
          16 / 24,
          17.5 / 24,
          'Cancha 1',
        ],
      ],
      Planes: [
        [...HEADERS.Planes],
        [1, A.siteName, 'Mensualidad Carga', 120, 'Cada 30 días desde la inscripción', null, null],
      ],
      Apoderados: [[...HEADERS.Apoderados], guardian],
      Alumnos: [[...HEADERS.Alumnos], student],
    });
    const send = (who: AcademyData, path: string) =>
      api.call(who.sys, 'post', path).set('Content-Type', XLSX_TYPE).send(file);
    const load = async (who: AcademyData) => {
      const p = await send(who, '/imports/preview?fileName=b39.xlsx');
      expect(p.status, JSON.stringify(p.body)).toBe(200);
      return send(who, `/imports?fileName=b39.xlsx&sha256=${p.body.sha256}`);
    };
    const inB = await load(B);
    expect(inB.status, JSON.stringify(inB.body)).toBe(201);
    const inA = await load(A);
    expect(inA.status, JSON.stringify(inA.body)).toBe(201);
    const again = await load(A);
    expect([again.status, again.body.code]).toEqual([409, 'IMPORT_ALREADY_APPLIED']);
    const students = await owner.query<{ academy_id: string }>(
      `SELECT academy_id FROM students WHERE document_number = $1`,
      [s],
    );
    expect(new Set(students.rows.map((r) => r.academy_id))).toEqual(
      new Set([A.academyId, B.academyId]),
    );
    // the imported rows of A are soft-deleted with the file's cleanup (people of this file)
    await owner.query(
      `UPDATE enrollments SET status = 'ENDED', end_date = GREATEST(start_date, CURRENT_DATE)
       WHERE student_id IN (SELECT id FROM students WHERE document_number = $1 AND academy_id = $2)
         AND status IN ('ACTIVE', 'PAUSED')`,
      [s, A.academyId],
    );
  }, 60_000);

  it('username and site code: the same value in both academies, login reaches A only', async () => {
    const username = `b39-same-${tag}@test.local`;
    const create = (who: AcademyData, password: string) =>
      runInAcademy(who.academyId, async () => {
        const hash = await import('../src/modules/auth/password-hasher.js').then((m) =>
          new m.PasswordHasher().hash(password),
        );
        return who.fx.db.user.create({
          data: {
            username,
            email: username,
            role: 'GENERAL_ADMIN',
            passwordHash: hash,
            firstName: 'Mismo',
            lastName: who.key,
          },
          select: { id: true },
        });
      });
    const inA = await create(A, PASSWORD);
    await create(B, `${PASSWORD}-B`);
    const session = await login(app, username, PASSWORD, A.slug);
    api.academies.x = A.slug;
    const me = await api.call('x', 'get', '/me').set('Cookie', session.cookie);
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).toContain(inA.id);
    // B's password never opens A's user (no fallback to the other academy)
    const wrong = await api
      .call('x', 'post', '/auth/login')
      .send({ username, password: `${PASSWORD}-B` });
    expect(wrong.status).toBe(401);
    // A creates a site with the code B already uses
    const codeB = await owner.query<{ code: string }>(`SELECT code FROM sites WHERE id = $1`, [
      B.siteId,
    ]);
    const site = await api.call(A.sys, 'post', '/sites').send({
      code: codeB.rows[0]?.code,
      name: `Copia ${tag}`,
      address: 'Av. 1',
      district: 'Lima',
    });
    expect([201, 409]).toContain(site.status);
    if (site.status === 409) {
      // only because A already had that code (never because of B)
      const inAcademyA = await owner.query(
        `SELECT 1 FROM sites WHERE academy_id = $1 AND code = $2`,
        [A.academyId, codeB.rows[0]?.code],
      );
      expect(inAcademyA.rowCount).toBe(1);
    }
    await owner.query(`UPDATE users SET deleted_at = now(), status = 'INACTIVE' WHERE id = $1`, [
      inA.id,
    ]);
  });
});
