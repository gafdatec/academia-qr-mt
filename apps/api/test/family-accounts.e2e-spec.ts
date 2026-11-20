import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, asNew, cleanupPeople, newGuardian, studentPayload } from './support/people.js';

describe('Family portal accounts (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let staffEmail: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    staffEmail = site.username;
    api.sessions.site = await login(app, site.username);
    api.sessions.other = await login(
      app,
      (await fx.user('other', 'SITE_ADMIN', { sites: [s2] })).username,
    );
    api.sessions.general = await login(app, (await fx.user('general', 'GENERAL_ADMIN')).username);
    api.sessions.system = await login(app, (await fx.user('system', 'SYSTEM_ADMIN')).username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const tag = () => fx.tag;

  it('student account: login = document number, temporary password once, no-store', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const res = await api.call('site', 'post', `/students/${st.id}/account`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.account).toMatchObject({
      username: st.documentNumber,
      status: 'ACTIVE',
      mustChangePassword: true,
    });
    expect(res.body.temporaryPassword).toHaveLength(16);
    const user = await fx.db.user.findUniqueOrThrow({ where: { id: res.body.account.userId } });
    expect(user.role).toBe('STUDENT');
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    const session = await login(app, st.documentNumber, res.body.temporaryPassword);
    const blocked = await api.call('site', 'get', '/students').set('Cookie', session.cookie);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'user', entityId: user.id, action: 'CREATE' },
    });
    expect(JSON.stringify(audit)).not.toContain(res.body.temporaryPassword);
    const again = await api.call('site', 'post', `/students/${st.id}/account`);
    expect([again.status, again.body.code]).toEqual([409, 'ACCOUNT_ALREADY_EXISTS']);
  });

  it('guardian account: login = email; staff details visible to staff only', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const gid = st.guardians[0]?.guardianId ?? '';
    const res = await api.call('site', 'post', `/guardians/${gid}/account`);
    expect(res.status).toBe(201);
    const g = await fx.db.guardian.findUniqueOrThrow({ where: { id: gid } });
    expect(res.body.account.username).toBe(g.email);
    const session = await login(app, g.email.toUpperCase(), res.body.temporaryPassword);
    expect(session.cookie).toContain('alq_at=');
    const dto = await api.call('site', 'get', `/guardians/${gid}`);
    expect(dto.body.account.username).toBe(g.email);
  });

  it('a login already used by another account is refused (409 USER_ALREADY_EXISTS)', async () => {
    const st = await api.createStudent(
      'site',
      studentPayload(tag(), { guardians: [asNew(newGuardian(tag(), { email: staffEmail }))] }),
    );
    const res = await api.call('site', 'post', `/guardians/${st.guardians[0]?.guardianId}/account`);
    expect([res.status, res.body.code]).toEqual([409, 'USER_ALREADY_EXISTS']);
  });

  it('only staff managers in scope: other site 404, GENERAL_ADMIN 403', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    expect((await api.call('other', 'post', `/students/${st.id}/account`)).status).toBe(404);
    expect((await api.call('general', 'post', `/students/${st.id}/account`)).body.code).toBe(
      'READ_ONLY_ROLE',
    );
    expect(
      (await api.call('other', 'post', `/guardians/${st.guardians[0]?.guardianId}/account`)).status,
    ).toBe(404);
  });

  it('inactive students cannot get an account (409 STUDENT_NOT_ACTIVE)', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    await api.call('site', 'patch', `/students/${st.id}`).send({ status: 'WITHDRAWN' });
    const res = await api.call('site', 'post', `/students/${st.id}/account`);
    expect([res.status, res.body.code]).toEqual([409, 'STUDENT_NOT_ACTIVE']);
  });

  it('reset-password: new one-time password, sessions revoked, audited without the secret', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const created = await api.call('site', 'post', `/students/${st.id}/account`);
    const first = await login(app, st.documentNumber, created.body.temporaryPassword);
    const reset = await api.call('site', 'post', `/students/${st.id}/account/reset-password`);
    expect(reset.status).toBe(200);
    expect(reset.headers['cache-control']).toContain('no-store');
    expect(reset.body.temporaryPassword).not.toBe(created.body.temporaryPassword);
    expect((await api.call('site', 'get', '/me').set('Cookie', first.cookie)).status).toBe(401);
    await login(app, st.documentNumber, reset.body.temporaryPassword);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'user', entityId: created.body.account.userId, action: 'PASSWORD_RESET' },
    });
    expect(audit?.after).toMatchObject({ by: 'admin', sessionsRevoked: 1 });
    const noAccount = await api.createStudent('site', studentPayload(tag()));
    const missing = await api.call(
      'site',
      'post',
      `/students/${noAccount.id}/account/reset-password`,
    );
    expect([missing.status, missing.body.code]).toEqual([404, 'ACCOUNT_NOT_FOUND']);
  });

  it('switching an account off revokes its sessions; on again lets it log in', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const gid = st.guardians[0]?.guardianId ?? '';
    const created = await api.call('site', 'post', `/guardians/${gid}/account`);
    const username = created.body.account.username as string;
    const session = await login(app, username, created.body.temporaryPassword);
    const off = await api
      .call('site', 'patch', `/guardians/${gid}/account`)
      .send({ status: 'INACTIVE' });
    expect(off.status).toBe(200);
    expect(off.body.status).toBe('INACTIVE');
    expect((await api.call('site', 'get', '/me').set('Cookie', session.cookie)).status).toBe(401);
    expect(
      (await api.call('site', 'patch', `/guardians/${gid}/account`).send({ status: 'LOCKED' }))
        .status,
    ).toBe(400);
    expect(
      (await api.call('site', 'patch', `/guardians/${gid}/account`).send({ status: 'ACTIVE' }))
        .status,
    ).toBe(200);
    await login(app, username, created.body.temporaryPassword);
  });

  it('changing the student document renames the login', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const created = await api.call('site', 'post', `/students/${st.id}/account`);
    const doc = `AB${st.documentNumber.slice(0, 6)}`;
    const res = await api
      .call('site', 'patch', `/students/${st.id}`)
      .send({ documentType: 'PASSPORT', documentNumber: doc.toLowerCase() });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.account.username).toBe(doc.toLowerCase());
    await login(app, doc, created.body.temporaryPassword);
  });

  it('/users still refuses to edit family accounts beyond their status', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const created = await api.call('site', 'post', `/students/${st.id}/account`);
    const res = await api
      .call('system', 'patch', `/users/${created.body.account.userId}`)
      .send({ firstName: 'Otro' });
    expect([res.status, res.body.code]).toEqual([409, 'USER_ROLE_NOT_MANAGED']);
  });
});
