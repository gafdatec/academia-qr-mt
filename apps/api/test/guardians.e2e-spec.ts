import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  asExisting,
  asNew,
  cleanupPeople,
  familyLogin,
  newGuardian,
  studentPayload,
} from './support/people.js';

interface GuardianBody {
  id: string;
  email: string;
  phone: string;
  documentNumber: string;
  imageConsentAt: string | null;
  account: { username: string } | null;
  children: { studentId: string; siteId: string }[];
}

describe('Guardians (e2e)', () => {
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
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
    };
    staffEmail = users.other.username;
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const tag = () => fx.tag;
  /** A guardian with one child in s1 and one in s2. */
  const family = async () => {
    const g = newGuardian(tag());
    const a = await api.createStudent('site', studentPayload(tag(), { guardians: [asNew(g)] }));
    const b = await api.createStudent(
      'other',
      studentPayload(tag(), { guardians: [asExisting(g.documentNumber)] }),
    );
    return { g, id: a.guardians[0]?.guardianId ?? '', a, b };
  };

  it('staff see guardians through their children in scope (children list scoped too)', async () => {
    const f = await family();
    const lonely = await api.createStudent('other', studentPayload(tag()));
    const res = await api.call(
      'site',
      'get',
      `/guardians?pageSize=100&q=${encodeURIComponent(`G ${tag()}`)}`,
    );
    expect(res.status).toBe(200);
    const items = res.body.items as GuardianBody[];
    const mine = items.find((g) => g.id === f.id);
    expect(mine?.children.map((c) => c.studentId)).toEqual([f.a.id]);
    expect(items.map((g) => g.id)).not.toContain(lonely.guardians[0]?.guardianId);
    const all = await api.call('general', 'get', `/guardians/${f.id}`);
    expect(all.body.children.map((c: { studentId: string }) => c.studentId).sort()).toEqual(
      [f.a.id, f.b.id].sort(),
    );
    expect(
      (await api.call('site', 'get', `/guardians/${lonely.guardians[0]?.guardianId}`)).status,
    ).toBe(404);
  });

  it('lookup by document: staff get the name only; families are refused', async () => {
    const f = await family();
    const res = await api.call(
      'site',
      'get',
      `/guardians/lookup?documentNumber=${f.g.documentNumber}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      found: true,
      guardian: { firstName: f.g.firstName, lastName: f.g.lastName },
    });
    const miss = await api.call('general', 'get', '/guardians/lookup?documentNumber=11111111');
    expect(miss.body).toEqual({ found: false, guardian: null });
    expect((await api.call('site', 'get', '/guardians/lookup?documentNumber=12')).status).toBe(400);
    api.sessions.g1 = (await familyLogin(fx, app, login, 'guardian', f.id, 'lookup-g')).session;
    const fam = await api.call(
      'g1',
      'get',
      `/guardians/lookup?documentNumber=${f.g.documentNumber}`,
    );
    expect([fam.status, fam.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('staff PATCH: contact data, consents, masked audit; data consent cannot be withdrawn', async () => {
    const f = await family();
    const res = await api
      .call('site', 'patch', `/guardians/${f.id}`)
      .send({ phone: '+51911222333', imageConsent: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.phone).toBe('+51911222333');
    expect(res.body.imageConsentAt).not.toBeNull();
    expect(
      (await api.call('site', 'patch', `/guardians/${f.id}`).send({ dataConsent: false })).status,
    ).toBe(400);
    const doc = await api
      .call('site', 'patch', `/guardians/${f.id}`)
      .send({ documentNumber: '1234567X' });
    expect(doc.status).toBe(400);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'guardian', entityId: f.id, action: 'UPDATE' },
    });
    expect(audit?.after).toMatchObject({ phone: '+51911222333', imageConsent: true });
  });

  it('document of another guardian: 409 GUARDIAN_ALREADY_EXISTS', async () => {
    const [x, y] = [await family(), await family()];
    const res = await api
      .call('site', 'patch', `/guardians/${x.id}`)
      .send({ documentNumber: y.g.documentNumber });
    expect([res.status, res.body.code]).toEqual([409, 'GUARDIAN_ALREADY_EXISTS']);
  });

  it('an email change follows the portal account; a login taken by staff is refused', async () => {
    const f = await family();
    const created = await api.call('site', 'post', `/guardians/${f.id}/account`);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const next = `e2e-new-${tag()}-${f.g.documentNumber}@test.local`;
    const res = await api
      .call('site', 'patch', `/guardians/${f.id}`)
      .send({ email: next.toUpperCase() });
    expect(res.status).toBe(200);
    expect(res.body.account.username).toBe(next);
    const taken = await api.call('site', 'patch', `/guardians/${f.id}`).send({ email: staffEmail });
    expect([taken.status, taken.body.code]).toEqual([409, 'USER_ALREADY_EXISTS']);
  });

  it('GENERAL_ADMIN cannot write; SITE_ADMIN cannot touch guardians out of scope', async () => {
    const f = await family();
    const ro = await api
      .call('general', 'patch', `/guardians/${f.id}`)
      .send({ phone: '911111111' });
    expect([ro.status, ro.body.code]).toEqual([403, 'READ_ONLY_ROLE']);
    const lonely = await api.createStudent('other', studentPayload(tag()));
    const gid = lonely.guardians[0]?.guardianId;
    expect(
      (await api.call('site', 'patch', `/guardians/${gid}`).send({ phone: '911111111' })).status,
    ).toBe(404);
    expect((await api.call('site', 'post', `/guardians/${gid}/account`)).status).toBe(404);
  });

  it('a guardian reads and edits their own profile only through /guardians/me', async () => {
    const f = await family();
    const other = await family();
    api.sessions.g2 = (await familyLogin(fx, app, login, 'guardian', f.id, 'self-g')).session;
    const me = await api.call('g2', 'get', '/guardians/me');
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(f.id);
    expect(me.body.account).toBeNull();
    expect(me.body.children).toHaveLength(2);
    const list = await api.call('g2', 'get', '/guardians');
    expect((list.body.items as GuardianBody[]).map((g) => g.id)).toEqual([f.id]);
    expect((await api.call('g2', 'get', `/guardians/${other.id}`)).status).toBe(404);
    const ok = await api
      .call('g2', 'patch', '/guardians/me')
      .send({ phone: '+51900000001', notifyByEmail: false });
    expect(ok.status).toBe(200);
    for (const bad of [
      { email: 'x@test.local' },
      { documentNumber: '12345678' },
      { firstName: 'Otro' },
    ]) {
      expect(
        (await api.call('g2', 'patch', '/guardians/me').send(bad)).status,
        JSON.stringify(bad),
      ).toBe(400);
    }
    const viaId = await api
      .call('g2', 'patch', `/guardians/${f.id}`)
      .send({ phone: '+51900000002' });
    expect([viaId.status, viaId.body.code]).toEqual([403, 'FORBIDDEN']);
    expect((await api.call('g2', 'post', `/guardians/${f.id}/account`)).status).toBe(403);
    const audit = await fx.db.auditLog.findFirst({
      where: { entity: 'guardian', entityId: f.id, action: 'UPDATE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject({ by: 'guardian' });
  });

  it('staff have no guardian profile: /guardians/me answers 403', async () => {
    const res = await api.call('site', 'get', '/guardians/me');
    expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('DELETE needs no live children; orphans are only visible to all-sites roles', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const gid = st.guardians[0]?.guardianId ?? '';
    const acc = await familyLogin(fx, app, login, 'guardian', gid, 'orphan-g');
    const busy = await api.call('site', 'delete', `/guardians/${gid}`);
    expect([busy.status, busy.body.code]).toEqual([409, 'GUARDIAN_HAS_STUDENTS']);
    expect((await api.call('site', 'delete', `/students/${st.id}`)).status).toBe(204);
    expect((await api.call('site', 'get', `/guardians/${gid}`)).status).toBe(404);
    expect((await api.call('system', 'delete', `/guardians/${gid}`)).status).toBe(204);
    expect((await api.call('site', 'get', '/me').set('Cookie', acc.session.cookie)).status).toBe(
      401,
    );
    expect((await api.call('general', 'get', `/guardians/${gid}`)).status).toBe(404);
    const restored = await api.call('system', 'post', `/guardians/${gid}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.account.status).toBe('INACTIVE');
  });

  it('a guardian whose record was deleted resolves to nobody (no stale ownership)', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const gid = st.guardians[0]?.guardianId ?? '';
    const acc = await familyLogin(fx, app, login, 'guardian', gid, 'stale-g');
    await fx.db.guardian.update({ where: { id: gid }, data: { deletedAt: new Date() } });
    const res = await api.call('site', 'get', '/students').set('Cookie', acc.session.cookie);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    await fx.db.guardian.update({ where: { id: gid }, data: { deletedAt: null } });
  });
});
