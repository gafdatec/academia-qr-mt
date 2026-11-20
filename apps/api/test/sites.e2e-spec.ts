import { SITE_HEADER } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN, type Session, validSitePayload } from './support/fixtures.js';

type Who = 'system' | 'general' | 'site' | 'none';
interface SiteBody {
  id: string;
  code: string;
  name: string;
  status: string;
  lateToleranceMinutes: number;
}

describe('Sites (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let http: ReturnType<typeof request>;
  let own: string; // site of the SITE_ADMIN
  let other: string;
  const as: Partial<Record<Who, Session>> = {};

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    http = request(app.getHttpServer());
    [own, other] = [await fx.site(1), await fx.site(2)];
    as.system = await login(app, (await fx.user('system', 'SYSTEM_ADMIN')).username);
    as.general = await login(app, (await fx.user('general', 'GENERAL_ADMIN')).username);
    as.site = await login(app, (await fx.user('site', 'SITE_ADMIN', { sites: [own] })).username);
  });
  afterAll(async () => {
    await fx.cleanup();
    await app.close();
  });

  const call = (who: Who, method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    http[method](`/api/v1${path}`)
      .set('Origin', ORIGIN)
      .set('Cookie', as[who as Exclude<Who, 'none'>]?.cookie ?? '');
  const create = async (overrides = {}): Promise<SiteBody> => {
    const res = await call('system', 'post', '/sites').send(validSitePayload(overrides));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as SiteBody;
  };
  const listIds = async (who: Who, query: string): Promise<string[]> => {
    const res = await call(who, 'get', `/sites?pageSize=100&${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.items as SiteBody[]).map((s) => s.id);
  };
  const audits = (entityId: string, action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE') =>
    fx.db.auditLog.findMany({ where: { entity: 'site', entityId, action } });

  it('SYSTEM_ADMIN creates a site: 201, code normalized, receipt sequence and audit row', async () => {
    const payload = validSitePayload({ latitude: -12.065432, longitude: -75.210123 });
    const code = String(payload.code);
    const site = await create({ ...payload, code: `  ${code.toLowerCase()} ` });
    expect(site.code).toBe(code);
    expect(site).toMatchObject({ latitude: -12.065432, longitude: -75.210123, status: 'ACTIVE' });
    const seq = await fx.db.sequence.findUnique({
      where: { siteId_name: { siteId: site.id, name: 'receipt' } },
    });
    expect(seq?.value).toBe(0);
    expect(await audits(site.id, 'CREATE')).toHaveLength(1);
  });

  it('a duplicated code (any case) answers 409 SITE_CODE_TAKEN', async () => {
    const site = await create();
    const res = await call('system', 'post', '/sites').send(
      validSitePayload({ code: site.code.toLowerCase() }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.code).toBe('SITE_CODE_TAKEN');
  });

  it('rejects invalid payloads with 400 VALIDATION_FAILED', async () => {
    for (const bad of [
      { code: 'BAD' },
      { mapsUrl: 'javascript:alert(1)' },
      { mapsUrl: 'https://evil.example/maps' },
      { latitude: -12.06 },
      { deletedAt: '2020-01-01T00:00:00Z' },
      { lateToleranceMinutes: 999 },
    ]) {
      const res = await call('system', 'post', '/sites').send(validSitePayload(bad));
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('GENERAL_ADMIN cannot create sites (403 READ_ONLY_ROLE)', async () => {
    const res = await call('general', 'post', '/sites').send(validSitePayload());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('READ_ONLY_ROLE');
  });

  it('SITE_ADMIN cannot create or edit sites (403 FORBIDDEN)', async () => {
    const created = await call('site', 'post', '/sites').send(validSitePayload());
    const edited = await call('site', 'patch', `/sites/${own}`).send({ name: 'Hacked' });
    expect([created.status, edited.status]).toEqual([403, 403]);
    expect(created.body.code).toBe('FORBIDDEN');
  });

  it('SITE_ADMIN lists only its sites; GENERAL_ADMIN lists all', async () => {
    const mine = await listIds('site', '');
    expect(mine).toContain(own);
    expect(mine).not.toContain(other);
    const all = await listIds('general', `q=E2E%20${fx.tag}`);
    expect(all).toEqual(expect.arrayContaining([own, other]));
  });

  it('q filters by name/code/district and total matches', async () => {
    const site = await create({ name: `Filtro ${fx.tag} único` });
    const res = await call('general', 'get', `/sites?q=${encodeURIComponent(site.code)}`);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].id).toBe(site.id);
    expect(await listIds('general', `q=Filtro%20${fx.tag}`)).toEqual([site.id]);
  });

  it('SITE_ADMIN reading another site gets 404 (no enumeration); bad ids give 400', async () => {
    expect((await call('site', 'get', `/sites/${other}`)).status).toBe(404);
    expect((await call('site', 'get', `/sites/${own}`)).status).toBe(200);
    expect((await call('system', 'get', '/sites/not-a-uuid')).status).toBe(400);
  });

  it('PATCH updates and audits only the changed fields', async () => {
    const site = await create();
    const res = await call('system', 'patch', `/sites/${site.id}`).send({
      name: 'Nombre nuevo',
      lateToleranceMinutes: 10,
      district: 'San Borja', // unchanged → not audited
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ name: 'Nombre nuevo', lateToleranceMinutes: 10 });
    const [audit] = await audits(site.id, 'UPDATE');
    expect(Object.keys(audit?.after as object).sort()).toEqual(['lateToleranceMinutes', 'name']);
  });

  it('code is immutable: PATCH with code answers 400', async () => {
    const site = await create();
    const res = await call('system', 'patch', `/sites/${site.id}`).send({ code: 'ZZZ-99' });
    expect(res.status).toBe(400);
  });

  it('a no-op PATCH answers 200 and writes no audit row', async () => {
    const site = await create();
    const res = await call('system', 'patch', `/sites/${site.id}`).send({ name: site.name });
    expect(res.status).toBe(200);
    expect(await audits(site.id, 'UPDATE')).toHaveLength(0);
  });

  it('DELETE is refused while the site has active students (409)', async () => {
    const site = await create();
    await fx.student(site.id);
    const res = await call('system', 'delete', `/sites/${site.id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.code).toBe('SITE_HAS_ACTIVE_STUDENTS');
  });

  it('DELETE soft-deletes: 204, hidden for GENERAL, audit DELETE', async () => {
    const site = await create();
    expect((await call('system', 'delete', `/sites/${site.id}`)).status).toBe(204);
    expect(await listIds('general', `q=${site.code}`)).not.toContain(site.id);
    expect(await listIds('general', `q=${site.code}&includeDeleted=true`)).not.toContain(site.id);
    expect((await call('general', 'get', `/sites/${site.id}`)).status).toBe(404);
    expect((await call('system', 'delete', `/sites/${site.id}`)).status).toBe(404);
    expect(await audits(site.id, 'DELETE')).toHaveLength(1);
  });

  it('includeDeleted=true shows deleted sites to SYSTEM_ADMIN only when asked', async () => {
    const site = await create();
    await call('system', 'delete', `/sites/${site.id}`).expect(204);
    expect(await listIds('system', `q=${site.code}`)).not.toContain(site.id);
    expect(await listIds('system', `q=${site.code}&includeDeleted=false`)).not.toContain(site.id);
    expect(await listIds('system', `q=${site.code}&includeDeleted=true`)).toContain(site.id);
    const bad = await call('system', 'get', '/sites?includeDeleted=true&includeDeleted=false');
    expect(bad.status).toBe(400);
  });

  it('a SITE_ADMIN of a deleted site loses it (list and x-site-id)', async () => {
    const site = await create();
    const admin = await fx.user(`lost${Date.now()}`, 'SITE_ADMIN', { sites: [site.id] });
    const session = await login(app, admin.username);
    await call('system', 'delete', `/sites/${site.id}`).expect(204);
    const list = await http.get('/api/v1/sites').set('Cookie', session.cookie).expect(200);
    expect(list.body.total).toBe(0);
    const scoped = await call('system', 'get', '/sites').set(SITE_HEADER, site.id);
    expect(scoped.status).toBe(403);
    expect(scoped.body.code).toBe('SITE_FORBIDDEN');
  });

  it('restore brings a deleted site back as INACTIVE (audited); twice → 404', async () => {
    const site = await create();
    await call('system', 'delete', `/sites/${site.id}`).expect(204);
    const res = await call('system', 'post', `/sites/${site.id}/restore`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id: site.id, status: 'INACTIVE', deletedAt: null });
    expect(await audits(site.id, 'RESTORE')).toHaveLength(1);
    expect((await call('system', 'post', `/sites/${site.id}/restore`)).status).toBe(404);
  });

  it('anonymous requests answer 401', async () => {
    expect((await call('none', 'get', '/sites')).status).toBe(401);
  });

  it('a deactivated or deleted user loses access with the same cookie (401)', async () => {
    const a = await fx.user(`inact${Date.now()}`, 'GENERAL_ADMIN');
    const b = await fx.user(`del${Date.now()}`, 'GENERAL_ADMIN');
    const [sa, sb] = [await login(app, a.username), await login(app, b.username)];
    await fx.db.user.update({ where: { id: a.id }, data: { status: 'INACTIVE' } });
    await fx.db.user.update({ where: { id: b.id }, data: { deletedAt: new Date() } });
    expect((await http.get('/api/v1/sites').set('Cookie', sa.cookie)).status).toBe(401);
    expect((await http.get('/api/v1/sites').set('Cookie', sb.cookie)).status).toBe(401);
  });
});
