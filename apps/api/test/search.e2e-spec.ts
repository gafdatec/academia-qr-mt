import { addDaysIso, limaToday } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupCatalog, createGroup, enroll } from './support/catalog.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { addCharge } from './support/insights.js';
import {
  Api,
  asExisting,
  asNew,
  cleanupPeople,
  familyLogin,
  newGuardian,
  type StudentBody,
  studentPayload,
} from './support/people.js';

interface Hit {
  kind: string;
  id: string;
  fullName: string;
  document: string;
  detail: string;
  active: boolean;
  overdue: boolean;
}

/** B12 · GET /search: accents, typos, ranking, scope, guardians through children, families 403. */
describe('Smart search (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let jose: StudentBody;
  let lucia: StudentBody;
  let other: StudentBody;
  let phone: string;
  let guardianEmail: string;
  let tag: string;
  let motherDni: string;

  const find = (who: string, params: Record<string, string>, site?: string) =>
    api.call(who, 'get', `/search?${new URLSearchParams(params)}`, site);
  const ids = (body: { items: Hit[] }) => body.items.map((h) => h.id);

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    tag = fx.tag;
    [s1, s2] = [await fx.site(1), await fx.site(2)];
    const site = await fx.user('site', 'SITE_ADMIN', { sites: [s1] });
    const site2 = await fx.user('site2', 'SITE_ADMIN', { sites: [s2] });
    const multi = await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] });
    const general = await fx.user('general', 'GENERAL_ADMIN');
    api.sessions.site = await login(app, site.username);
    api.sessions.site2 = await login(app, site2.username);
    api.sessions.multi = await login(app, multi.username);
    api.sessions.general = await login(app, general.username);

    phone = `9${String(Date.now()).slice(-8)}`;
    guardianEmail = `e2e-b12-${tag}@test.local`;
    const mother = newGuardian(tag, { firstName: 'Rosa', phone, email: guardianEmail });
    motherDni = mother.documentNumber;
    jose = await api.createStudent(
      'site',
      studentPayload(tag, {
        firstName: 'José',
        lastName: `Cárdenas ${tag}`,
        guardians: [asNew(mother, { isPrimary: true })],
      }),
    );
    lucia = await api.createStudent(
      'site',
      studentPayload(tag, {
        firstName: 'Lucía',
        lastName: `Ñahui ${tag}`,
        guardians: [asExisting(mother.documentNumber)],
      }),
    );
    // A student of the other site whose guardian is only linked there.
    other = await api.createStudent(
      'site2',
      studentPayload(tag, {
        firstName: 'Pedro',
        lastName: `Otrolocal ${tag}`,
        guardians: [asNew(newGuardian(tag, { firstName: 'Marta', lastName: `Lejana ${tag}` }))],
      }),
    );
    const group = await createGroup(api, 'site', undefined, { name: `Sub10 ${tag}` });
    await enroll(api, 'site', undefined, {
      studentId: jose.id,
      groupId: group.id,
      startDate: addDaysIso(limaToday(), -10),
    });
    await addCharge(fx, {
      studentId: jose.id,
      siteId: s1,
      amount: '80.00',
      dueDate: addDaysIso(limaToday(), -5),
    });
  });
  afterAll(async () => {
    await cleanupCatalog(fx);
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('finds without accents and with a typo; student detail = group · site; overdue flag', async () => {
    const plain = await find('site', { q: `jose cardenas ${tag}` });
    expect(plain.status).toBe(200);
    const hit = (plain.body.items as Hit[]).find((h) => h.id === jose.id);
    expect(hit).toMatchObject({ kind: 'student', fullName: `José Cárdenas ${tag}`, active: true });
    expect(hit?.overdue).toBe(true);
    expect(hit?.detail).toBe(`Sub10 ${tag} · E2E ${tag} 1`);
    expect(plain.body.total).toBeGreaterThanOrEqual(1);
    expect(plain.body).not.toHaveProperty('source');

    const typo = await find('site', { q: `${tag} cardenaz` });
    expect(ids(typo.body)).toContain(jose.id);
    const enye = await find('site', { q: `nahui ${tag}` });
    expect(ids(enye.body)).toContain(lucia.id);
  });

  it('exact DNI comes first; DNI prefix and guardian phone/email also match', async () => {
    const exact = await find('site', { q: jose.documentNumber });
    expect(exact.status).toBe(200);
    expect((exact.body.items as Hit[])[0]?.id).toBe(jose.id);
    const prefix = await find('multi', { q: lucia.documentNumber.slice(0, 7), status: 'all' });
    expect(ids(prefix.body)).toContain(lucia.id);
    const byPhone = await find('site', { q: phone.slice(-6), kind: 'guardians' });
    const guardian = (byPhone.body.items as Hit[]).find((h) => h.kind === 'guardian');
    expect(guardian?.fullName).toBe(`Rosa G ${tag}`);
    expect(guardian?.detail).toBe('Apoderado de José, Lucía');
    expect(guardian?.overdue).toBe(true);
    const byEmail = await find('site', { q: guardianEmail.slice(0, 16) });
    expect(ids(byEmail.body)).toContain(guardian?.id);
  });

  it('SITE_ADMIN only sees its site; guardians only through children in scope', async () => {
    const mine = await find('site', { q: `otrolocal ${tag}` });
    expect(ids(mine.body)).not.toContain(other.id);
    const marta = other.guardians[0]?.guardianId;
    const lejana = await find('site', { q: `marta lejana ${tag}`, status: 'all' });
    expect(lejana.status).toBe(200);
    expect(ids(lejana.body)).not.toContain(marta);
    expect(ids(lejana.body)).not.toContain(other.id);

    const multi = await find('multi', { q: `otrolocal ${tag}` });
    expect(ids(multi.body)).toContain(other.id);
    const narrowed = await find('multi', { q: `otrolocal ${tag}` }, s1);
    expect(ids(narrowed.body)).not.toContain(other.id);
    const forbidden = await find('site', { q: `jose ${tag}` }, s2);
    expect(forbidden.status).toBe(403);
    const general = await find('general', { q: `lejana ${tag}`, kind: 'guardians' });
    expect((general.body.items as Hit[])[0]?.id).toBe(marta);
  });

  it('status filter, kind filter, limit and total', async () => {
    await fx.db.student.update({ where: { id: lucia.id }, data: { status: 'WITHDRAWN' } });
    const active = await find('site', { q: `lucia ${tag}`, kind: 'students' });
    expect(ids(active.body)).not.toContain(lucia.id);
    const all = await find('site', { q: `lucia ${tag}`, kind: 'students', status: 'all' });
    expect((all.body.items as Hit[]).find((h) => h.id === lucia.id)?.active).toBe(false);
    const students = await find('site', { q: tag, kind: 'students', status: 'all', limit: '1' });
    expect(students.body.items).toHaveLength(1);
    expect(students.body.total).toBeGreaterThanOrEqual(2);
    expect((students.body.items as Hit[]).every((h) => h.kind === 'student')).toBe(true);
  });

  it('deleted people never appear', async () => {
    const extra = await api.createStudent(
      'site',
      studentPayload(tag, { firstName: 'Borrado', lastName: `Zeta ${tag}` }),
    );
    await fx.db.student.update({ where: { id: extra.id }, data: { deletedAt: new Date() } });
    const res = await find('site', { q: `borrado zeta ${tag}`, status: 'all' });
    expect(ids(res.body)).not.toContain(extra.id);
  });

  it('q is validated on the server; markup is plain text', async () => {
    expect((await find('site', { q: 'a' })).status).toBe(400);
    expect((await find('site', { q: 'x'.repeat(81) })).status).toBe(400);
    expect((await find('site', { q: '%%' })).status).toBe(400);
    expect((await find('site', { q: 'ana', limit: '50' })).status).toBe(400);
    const script = await find('site', { q: `<script>alert(1)</script> ${tag}` });
    expect(script.status).toBe(200);
    expect(Array.isArray(script.body.items)).toBe(true);
    const wildcard = await find('site', { q: '1_%3' });
    expect(wildcard.status).toBe(200);
  });

  it('a guardian with children in two sites: each admin only sees the children of its site', async () => {
    const far = await api.createStudent(
      'site2',
      studentPayload(tag, {
        firstName: 'Tomás',
        lastName: `Lejos ${tag}`,
        guardians: [asExisting(motherDni)],
      }),
    );
    const q = { q: phone.slice(-6), kind: 'guardians', status: 'all' };
    const own = (await find('site', q)).body.items as Hit[];
    expect(own[0]?.detail).toBe('Apoderado de José, Lucía');
    expect(own[0]?.detail).not.toContain('Tomás');
    const other = (await find('site2', q)).body.items as Hit[];
    expect(other[0]?.detail).toBe('Apoderado de Tomás');
    const both = (await find('multi', q)).body.items as Hit[];
    expect(both[0]?.detail).toBe('Apoderado de José, Lucía, Tomás');
    await fx.db.student.update({ where: { id: far.id }, data: { deletedAt: new Date() } });
    const after = (await find('site2', q)).body.items as Hit[];
    expect(after.map((h) => h.fullName)).not.toContain(`Rosa G ${tag}`);
  });

  it('families get 403 and anonymous 401', async () => {
    const g = await familyLogin(
      fx,
      app,
      login,
      'guardian',
      jose.guardians[0]?.guardianId ?? '',
      `gs-${tag}`,
    );
    api.sessions.guardian = g.session;
    expect((await find('guardian', { q: `jose ${tag}` })).status).toBe(403);
    expect((await find('nobody', { q: `jose ${tag}` })).status).toBe(401);
  });
});
