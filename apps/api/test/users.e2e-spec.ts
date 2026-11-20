import type { UserRole } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN, type Session, uniqueEmail } from './support/fixtures.js';

describe('Users (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let http: ReturnType<typeof request>;
  let s1: string;
  let s2: string;
  let sysId: string;
  let sys: Session;
  let n = 0;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    http = request(app.getHttpServer());
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const admin = await fx.user('sys', 'SYSTEM_ADMIN');
    sysId = admin.id;
    sys = await login(app, admin.username);
  });
  afterAll(async () => {
    await fx.cleanup();
    await app.close();
  });

  const call = (s: Session | null, method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    http[method](`/api/v1${path}`)
      .set('Origin', ORIGIN)
      .set('Cookie', s?.cookie ?? '');
  /** A fresh user (fixture password) with a live session; dedicated to one test. */
  const staff = async (role: UserRole, sites?: string[]) => {
    const u = await fx.user(`u${++n}x${Date.now()}`, role, { sites });
    return { ...u, session: await login(app, u.username) };
  };
  const createUser = async (body: object) => {
    const res = await call(sys, 'post', '/users').send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res;
  };
  const me = (s: Session) => http.get('/api/v1/me').set('Cookie', s.cookie);
  const siteAdminBody = (email = uniqueEmail('sa')) => ({
    email,
    firstName: 'Rosa',
    lastName: 'Quispe',
    role: 'SITE_ADMIN',
    siteIds: [s1],
  });

  it('creates a staff user: 201 + one-time temporary password, no-store, no hash anywhere', async () => {
    const res = await createUser(siteAdminBody());
    const { user, temporaryPassword } = res.body;
    expect(res.headers['cache-control']).toContain('no-store');
    expect(temporaryPassword).toMatch(/^[A-Za-z2-9]{16}$/);
    expect(user).toMatchObject({ role: 'SITE_ADMIN', mustChangePassword: true, status: 'ACTIVE' });
    expect(user.sites.map((s: { id: string }) => s.id)).toEqual([s1]);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/i);
    const row = await fx.db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
    const audit = await fx.db.auditLog.findFirstOrThrow({
      where: { entity: 'user', entityId: user.id, action: 'CREATE' },
    });
    expect(JSON.stringify(audit.after)).not.toContain(temporaryPassword);
    expect(JSON.stringify(audit.after)).not.toMatch(/password/i);
  });

  it('the temporary password logs in but must be changed first', async () => {
    const body = siteAdminBody();
    const { temporaryPassword } = (await createUser(body)).body;
    const session = await login(app, body.email, temporaryPassword);
    const res = await call(session, 'get', '/sites');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('validates role/site combinations (400)', async () => {
    const base = { email: uniqueEmail('v'), firstName: 'Ana', lastName: 'Lopez' };
    for (const bad of [
      { role: 'SITE_ADMIN', siteIds: [] },
      { role: 'GENERAL_ADMIN', siteIds: [s1] },
      { role: 'GUARDIAN' },
      { role: 'SYSTEM_ADMIN', passwordHash: 'x' },
    ]) {
      const res = await call(sys, 'post', '/users').send({ ...base, ...bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('a deleted or unknown site cannot be assigned (400 INVALID_SITE_ASSIGNMENT)', async () => {
    const gone = await fx.site(99);
    await fx.db.site.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    for (const siteIds of [[gone], [s1, '0190f1d2-8a6b-7c3d-9e4f-0123456789ab']]) {
      const res = await call(sys, 'post', '/users').send({ ...siteAdminBody(), siteIds });
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.code).toBe('INVALID_SITE_ASSIGNMENT');
    }
  });

  it('a duplicated email (any case) answers 409 USER_ALREADY_EXISTS', async () => {
    const email = uniqueEmail('dup');
    await createUser(siteAdminBody(email));
    const res = await call(sys, 'post', '/users').send(siteAdminBody(email.toUpperCase()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('USER_ALREADY_EXISTS');
  });

  it('the email of a soft-deleted user stays taken (restore it instead)', async () => {
    const email = uniqueEmail('del');
    const { user } = (await createUser(siteAdminBody(email))).body;
    await call(sys, 'delete', `/users/${user.id}`).expect(204);
    const res = await call(sys, 'post', '/users').send(siteAdminBody(email));
    expect(res.status).toBe(409);
  });

  it('GENERAL_ADMIN and SITE_ADMIN get 403 on every users route', async () => {
    for (const who of [await staff('GENERAL_ADMIN'), await staff('SITE_ADMIN', [s1])]) {
      for (const [method, path] of [
        ['get', '/users'],
        ['get', `/users/${sysId}`],
        ['post', '/users'],
        ['post', `/users/${sysId}/reset-password`],
      ] as const) {
        expect((await call(who.session, method, path).send({})).status).toBe(403);
      }
    }
  });

  it('lists with filters; deleted users only with includeDeleted=true', async () => {
    const a = (await createUser(siteAdminBody())).body.user;
    const b = (await createUser({ ...siteAdminBody(), siteIds: [s2] })).body.user;
    await call(sys, 'delete', `/users/${b.id}`).expect(204);
    const ids = async (q: string) =>
      (
        (await call(sys, 'get', `/users?pageSize=100&${q}`).expect(200)).body.items as {
          id: string;
        }[]
      ).map((u) => u.id);
    expect(await ids(`q=${a.email}`)).toEqual([a.id]);
    expect(await ids(`siteId=${s1}&role=SITE_ADMIN`)).toContain(a.id);
    expect(await ids(`siteId=${s1}`)).not.toContain(b.id);
    expect(await ids(`q=${b.email}`)).toEqual([]);
    expect(await ids(`q=${b.email}&includeDeleted=true`)).toEqual([b.id]);
  });

  it('PATCH updates the profile; a new email also becomes the username', async () => {
    const u = (await createUser(siteAdminBody())).body.user;
    const email = uniqueEmail('new');
    const res = await call(sys, 'patch', `/users/${u.id}`).send({ firstName: 'Rosa María', email });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ firstName: 'Rosa María', email, username: email });
    const audit = await fx.db.auditLog.findFirstOrThrow({
      where: { entityId: u.id, action: 'UPDATE' },
    });
    expect(Object.keys(audit.after as object).sort()).toEqual(['email', 'firstName', 'username']);
  });

  it('changing sites replaces them and revokes the user sessions', async () => {
    const u = await staff('SITE_ADMIN', [s1]);
    const res = await call(sys, 'patch', `/users/${u.id}`).send({ siteIds: [s2] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.sites.map((s: { id: string }) => s.id)).toEqual([s2]);
    expect((await me(u.session)).status).toBe(401);
  });

  it('SITE_ADMIN → GENERAL_ADMIN clears the site assignments', async () => {
    const u = await staff('SITE_ADMIN', [s1, s2]);
    await call(sys, 'patch', `/users/${u.id}`).send({ role: 'GENERAL_ADMIN' }).expect(200);
    expect(await fx.db.userSite.count({ where: { userId: u.id } })).toBe(0);
    const back = await call(sys, 'patch', `/users/${u.id}`).send({ role: 'SITE_ADMIN' });
    expect(back.body.code).toBe('INVALID_SITE_ASSIGNMENT');
  });

  it('nobody changes their own role, status or account state (409 CANNOT_MODIFY_SELF)', async () => {
    for (const [method, path, body] of [
      ['patch', `/users/${sysId}`, { role: 'GENERAL_ADMIN' }],
      ['patch', `/users/${sysId}`, { status: 'INACTIVE' }],
      ['delete', `/users/${sysId}`, {}],
      ['post', `/users/${sysId}/reset-password`, {}],
    ] as const) {
      const res = await call(sys, method, path).send(body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CANNOT_MODIFY_SELF');
    }
  });

  it('a SYSTEM_ADMIN may edit their own name', async () => {
    const res = await call(sys, 'patch', `/users/${sysId}`).send({ lastName: 'Sistema' });
    expect(res.status).toBe(200);
    expect(res.body.lastName).toBe('Sistema');
  });

  it('guardian accounts: only status here; profile and delete answer 409', async () => {
    const g = await fx.user(`g${Date.now()}`, 'GUARDIAN');
    const name = await call(sys, 'patch', `/users/${g.id}`).send({ firstName: 'Otro' });
    expect(name.body.code).toBe('USER_ROLE_NOT_MANAGED');
    await call(sys, 'patch', `/users/${g.id}`).send({ status: 'INACTIVE' }).expect(200);
    expect((await call(sys, 'delete', `/users/${g.id}`)).body.code).toBe('USER_ROLE_NOT_MANAGED');
  });

  it('deactivating a user revokes their access at once (401)', async () => {
    const u = await staff('GENERAL_ADMIN');
    await call(sys, 'patch', `/users/${u.id}`).send({ status: 'INACTIVE' }).expect(200);
    expect((await me(u.session)).status).toBe(401);
  });

  it('DELETE soft-deletes, revokes sessions and devices; login then fails', async () => {
    const u = await staff('SITE_ADMIN', [s1]);
    await fx.db.device.create({ data: { userId: u.id, label: 'Celular', siteId: s1 } });
    await call(sys, 'delete', `/users/${u.id}`).expect(204);
    expect((await me(u.session)).status).toBe(401);
    expect(await fx.db.device.count({ where: { userId: u.id, revokedAt: null } })).toBe(0);
    expect(await fx.db.session.count({ where: { userId: u.id, revokedAt: null } })).toBe(0);
    const res = await http.post('/api/v1/auth/login').send({ username: u.username, password: 'x' });
    expect(res.status).toBe(401);
    expect((await call(sys, 'delete', `/users/${u.id}`)).status).toBe(404);
  });

  it('restore reactivates a deleted user with mustChangePassword', async () => {
    const u = (await createUser(siteAdminBody())).body.user;
    await call(sys, 'delete', `/users/${u.id}`).expect(204);
    const res = await call(sys, 'post', `/users/${u.id}/restore`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'ACTIVE', deletedAt: null, mustChangePassword: true });
    expect((await call(sys, 'post', `/users/${u.id}/restore`)).status).toBe(404);
  });

  it('reset-password: new temp password, sessions revoked, lock cleared, links burned', async () => {
    const u = await staff('GENERAL_ADMIN');
    await fx.db.user.update({
      where: { id: u.id },
      data: { failedLoginCount: 4, lockedUntil: new Date(Date.now() + 600_000) },
    });
    await fx.db.passwordResetToken.create({
      data: { userId: u.id, tokenHash: `h${Date.now()}`, expiresAt: new Date(Date.now() + 1e6) },
    });
    const res = await call(sys, 'post', `/users/${u.id}/reset-password`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect((await me(u.session)).status).toBe(401);
    const row = await fx.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect([row.failedLoginCount, row.lockedUntil, row.mustChangePassword]).toEqual([
      0,
      null,
      true,
    ]);
    expect(await fx.db.passwordResetToken.count({ where: { userId: u.id, usedAt: null } })).toBe(0);
    await login(app, u.username, res.body.temporaryPassword);
    expect(
      await fx.db.auditLog.count({
        where: { entityId: u.id, action: 'PASSWORD_RESET', actorId: sysId },
      }),
    ).toBe(1);
  });

  it('unlock clears the failed-login lock (204)', async () => {
    const u = await fx.user(`lock${Date.now()}`, 'SITE_ADMIN', { sites: [s1] });
    await fx.db.user.update({
      where: { id: u.id },
      data: { failedLoginCount: 5, lockedUntil: new Date(Date.now() + 600_000) },
    });
    await call(sys, 'post', `/users/${u.id}/unlock`).expect(204);
    const row = await fx.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect([row.failedLoginCount, row.lockedUntil]).toEqual([0, null]);
    await login(app, u.username);
  });

  it('reset-password is rate limited per admin (11th → 429)', async () => {
    const admin = await staff('SYSTEM_ADMIN');
    const target = await fx.user(`rl${Date.now()}`, 'GENERAL_ADMIN');
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      codes.push((await call(admin.session, 'post', `/users/${target.id}/reset-password`)).status);
    }
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('unknown ids answer 404 and malformed ids 400', async () => {
    const missing = '0190f1d2-8a6b-7c3d-9e4f-0123456789ab';
    expect((await call(sys, 'get', `/users/${missing}`)).status).toBe(404);
    expect((await call(sys, 'patch', `/users/${missing}`).send({ lastName: 'Xu' })).status).toBe(
      404,
    );
    expect((await call(sys, 'get', '/users/nope')).status).toBe(400);
  });
});
