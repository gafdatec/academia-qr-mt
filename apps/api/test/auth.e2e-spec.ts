import { ACCESS_COOKIE, REFRESH_COOKIE } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import {
  cookieValue,
  Fixtures,
  login,
  ORIGIN,
  PASSWORD,
  sessionCookie,
} from './support/fixtures.js';

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let http: ReturnType<typeof request>;
  let siteId: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    http = request(app.getHttpServer());
    siteId = await fx.site(1);
  });
  afterAll(async () => {
    await fx.cleanup();
    await app.close();
  });

  it('login sets httpOnly SameSite=Lax cookies and returns the profile', async () => {
    const u = await fx.user('login', 'SITE_ADMIN', { sites: [siteId] });
    const res = await http
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ username: `  ${u.username.toUpperCase()} `, password: PASSWORD })
      .expect(200);
    expect(res.body).toMatchObject({ id: u.id, role: 'SITE_ADMIN', mustChangePassword: false });
    expect(res.body.sites.map((s: { id: string }) => s.id)).toEqual([siteId]);
    expect(res.body.passwordHash).toBeUndefined();
    const cookies = (res.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(cookies).toMatch(
      new RegExp(`${ACCESS_COOKIE}=[^;]+; Max-Age=900; Path=/api; .*HttpOnly; SameSite=Lax`),
    );
    expect(cookies).toMatch(
      new RegExp(`${REFRESH_COOKIE}=[^;]+; Max-Age=604800; Path=/api/v1/auth; .*HttpOnly`),
    );
    expect(res.headers['cache-control']).toBe('no-store');

    const me = await http
      .get('/api/v1/me')
      .set('Cookie', sessionCookie(cookieValue(res, ACCESS_COOKIE) ?? '', ''));
    expect(me.status).toBe(200);
    expect(me.body.username).toBe(u.username);
    const audit = await fx.db.auditLog.count({ where: { entityId: u.id, action: 'LOGIN' } });
    expect(audit).toBe(1);
  });

  it('wrong password and unknown user get the same generic 401', async () => {
    const u = await fx.user('generic', 'SITE_ADMIN');
    const bad = await http
      .post('/api/v1/auth/login')
      .send({ username: u.username, password: 'nope-nope-nope' });
    const unknown = await http
      .post('/api/v1/auth/login')
      .send({ username: `x-${u.username}`, password: 'nope' });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.code).toBe('INVALID_CREDENTIALS');
    expect(bad.body.detail).toBe(unknown.body.detail);
    expect(bad.headers['set-cookie']).toBeUndefined();
  });

  it('locks the account after 5 consecutive failures (even the right password fails)', async () => {
    const u = await fx.user('lock', 'SITE_ADMIN');
    for (let i = 0; i < 5; i++) {
      await http
        .post('/api/v1/auth/login')
        .send({ username: u.username, password: `wrong-${i}` })
        .expect(401);
    }
    const locked = await fx.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(locked.lockedUntil?.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    await http
      .post('/api/v1/auth/login')
      .send({ username: u.username, password: PASSWORD })
      .expect(401);
    const failures = await fx.db.auditLog.findMany({
      where: { entityId: u.id, action: 'LOGIN_FAILED' },
    });
    expect(failures).toHaveLength(6);
    expect(failures.every((f) => f.actorId === null)).toBe(true);

    await fx.db.user.update({
      where: { id: u.id },
      data: { lockedUntil: new Date(Date.now() - 1_000) },
    });
    await login(app, u.username);
  });

  it('inactive users cannot log in and lose their sessions at once', async () => {
    const u = await fx.user('inactive', 'SITE_ADMIN');
    const s = await login(app, u.username);
    await http.get('/api/v1/me').set('Cookie', s.cookie).expect(200);
    await fx.db.user.update({ where: { id: u.id }, data: { status: 'INACTIVE' } });
    const res = await http.get('/api/v1/me').set('Cookie', s.cookie).expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
    await http
      .post('/api/v1/auth/login')
      .send({ username: u.username, password: PASSWORD })
      .expect(401);
  });

  it('refresh rotates the token; replaying an old one revokes the whole family', async () => {
    const u = await fx.user('refresh', 'SITE_ADMIN');
    const s1 = await login(app, u.username);
    const r1 = await http.post('/api/v1/auth/refresh').set('Cookie', s1.cookie).expect(204);
    const access2 = cookieValue(r1, ACCESS_COOKIE) ?? '';
    const refresh2 = cookieValue(r1, REFRESH_COOKIE) ?? '';
    expect(refresh2).not.toBe(s1.refresh);
    await http.get('/api/v1/me').set('Cookie', sessionCookie(access2, refresh2)).expect(200);

    // Parallel-tab race: the old token within the grace window → 401 but cookies kept.
    const race = await http.post('/api/v1/auth/refresh').set('Cookie', s1.cookie).expect(401);
    expect(race.body.code).toBe('SESSION_INVALID');
    expect(race.headers['set-cookie']).toBeUndefined();

    // Real reuse (after the grace window): every session of the family dies.
    await fx.db.session.updateMany({
      where: { userId: u.id, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });
    const reuse = await http.post('/api/v1/auth/refresh').set('Cookie', s1.cookie).expect(401);
    expect((reuse.headers['set-cookie'] as unknown as string[]).join()).toContain(
      `${REFRESH_COOKIE}=;`,
    );
    await http.get('/api/v1/me').set('Cookie', sessionCookie(access2, refresh2)).expect(401);
    await http
      .post('/api/v1/auth/refresh')
      .set('Cookie', sessionCookie(access2, refresh2))
      .expect(401);
    const audit = await fx.db.auditLog.findFirst({
      where: { action: 'LOGOUT', entity: 'session' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject({ reason: 'REFRESH_TOKEN_REUSE', userId: u.id });
  });

  it('refresh without/with a garbage cookie → 401 SESSION_INVALID', async () => {
    expect((await http.post('/api/v1/auth/refresh').expect(401)).body.code).toBe('SESSION_INVALID');
    await http
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${'a'.repeat(43)}`)
      .expect(401);
  });

  it('logout revokes the session and clears cookies', async () => {
    const u = await fx.user('logout', 'GENERAL_ADMIN');
    const s = await login(app, u.username);
    const res = await http
      .post('/api/v1/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', s.cookie)
      .expect(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join()).toContain(
      `${ACCESS_COOKIE}=;`,
    );
    await http.get('/api/v1/me').set('Cookie', s.cookie).expect(401);
    await http.post('/api/v1/auth/refresh').set('Cookie', s.cookie).expect(401);
    await http.post('/api/v1/auth/logout').expect(204); // idempotent, no session
  });

  it('mustChangePassword blocks everything but self-service until the password changes', async () => {
    const u = await fx.user('mustchange', 'SYSTEM_ADMIN', { mustChangePassword: true });
    const s = await login(app, u.username);
    const other = await login(app, u.username);
    const blocked = await http.get('/api/v1/audit-logs').set('Cookie', s.cookie).expect(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(
      (await http.get('/api/v1/me').set('Cookie', s.cookie).expect(200)).body.mustChangePassword,
    ).toBe(true);

    const wrong = await http
      .post('/api/v1/auth/password/change')
      .set('Cookie', s.cookie)
      .send({ currentPassword: 'not-it-at-all', newPassword: 'Nueva-Clave-2026' })
      .expect(400);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    const weak = await http
      .post('/api/v1/auth/password/change')
      .set('Cookie', s.cookie)
      .send({ currentPassword: PASSWORD, newPassword: 'short' })
      .expect(400);
    expect(weak.body.code).toBe('VALIDATION_FAILED');

    await http
      .post('/api/v1/auth/password/change')
      .set('Cookie', s.cookie)
      .send({ currentPassword: PASSWORD, newPassword: 'Nueva-Clave-2026' })
      .expect(204);
    await http.get('/api/v1/audit-logs').set('Cookie', s.cookie).expect(200);
    await http.get('/api/v1/me').set('Cookie', other.cookie).expect(401); // other sessions revoked
    await login(app, u.username, 'Nueva-Clave-2026');
  });

  it('forgot + reset: queued email, single-use token, sessions revoked, account unlocked', async () => {
    const u = await fx.user('reset', 'SITE_ADMIN');
    const s = await login(app, u.username);
    await fx.db.user.update({
      where: { id: u.id },
      data: { lockedUntil: new Date(Date.now() + 600_000) },
    });

    await http
      .post('/api/v1/auth/password/forgot')
      .send({ email: u.email?.toUpperCase() })
      .expect(202);
    await http
      .post('/api/v1/auth/password/forgot')
      .send({ email: `nobody-${u.email}` })
      .expect(202);
    const mail = await fx.db.emailOutbox.findFirstOrThrow({
      where: { relatedId: u.id, template: 'PASSWORD_RESET' },
    });
    expect(mail.toEmail).toBe(u.email);
    const resetUrl = new URL((mail.payload as { resetUrl: string }).resetUrl);
    expect(resetUrl.origin).toBe(ORIGIN);
    const token = resetUrl.searchParams.get('token') ?? '';
    const stored = await fx.db.passwordResetToken.findFirstOrThrow({ where: { userId: u.id } });
    expect(stored.tokenHash).not.toContain(token);

    await http
      .post('/api/v1/auth/password/reset')
      .send({ token, newPassword: 'Reset-Clave-2026' })
      .expect(204);
    const again = await http
      .post('/api/v1/auth/password/reset')
      .send({ token, newPassword: 'Otra-Clave-2026' })
      .expect(400);
    expect(again.body.code).toBe('INVALID_RESET_TOKEN');
    await http.get('/api/v1/me').set('Cookie', s.cookie).expect(401);
    await login(app, u.username, 'Reset-Clave-2026');
    expect(
      await fx.db.auditLog.count({ where: { entityId: u.id, action: 'PASSWORD_RESET' } }),
    ).toBe(1);
  });

  it('rejects state-changing requests from another origin (CSRF)', async () => {
    const res = await http
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ username: 'x@test.local', password: 'x' })
      .expect(403);
    expect(res.body.code).toBe('ORIGIN_MISMATCH');
  });

  it('protected routes without a session → 401; unknown routes stay 404', async () => {
    expect((await http.get('/api/v1/me').expect(401)).body.code).toBe('UNAUTHORIZED');
    await http.get('/api/v1/me').set('Cookie', `${ACCESS_COOKIE}=garbage`).expect(401);
    await http.get('/api/v1/nope').expect(404);
  });
});
