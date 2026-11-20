import { SITE_HEADER } from '@alq/shared';
import { Controller, Get, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessContext, scopeWhere } from '../src/common/auth/access-context.js';
import { Ctx, Permission, RequireSite } from '../src/common/auth/decorators.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login, ORIGIN, type Session } from './support/fixtures.js';

/** Test-only routes that behave like future site-scoped modules (B6+). */
@Controller('e2e-rbac')
class RbacProbeController {
  @Get('students')
  @Permission('students', 'read')
  list(@Ctx() ctx: AccessContext) {
    return { where: scopeWhere(ctx), activeSiteId: ctx.activeSiteId };
  }

  @Post('students')
  @Permission('students', 'write')
  @RequireSite()
  create(@Ctx() ctx: AccessContext) {
    return { siteId: ctx.activeSiteId };
  }

  @Get('naked')
  naked() {
    return { leaked: true };
  }
}

describe('RBAC + site scope (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let http: ReturnType<typeof request>;
  let s1: string;
  let s2: string;
  let s3: string;
  const as: Record<string, Session> = {};

  beforeAll(async () => {
    app = await createTestApp({}, [RbacProbeController]);
    fx = new Fixtures(app);
    http = request(app.getHttpServer());
    [s1, s2, s3] = [await fx.site(1), await fx.site(2), await fx.site(3)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      multi: await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] }),
      guardian: await fx.user('guardian', 'GUARDIAN'),
    };
    for (const [key, u] of Object.entries(users)) as[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await fx.cleanup();
    await app.close();
  });

  const get = (who: string, path: string, site?: string) => {
    const req = http.get(path).set('Cookie', as[who]?.cookie ?? '');
    return site ? req.set(SITE_HEADER, site) : req;
  };
  const post = (who: string, path: string, site?: string) => {
    const req = http
      .post(path)
      .set('Origin', ORIGIN)
      .set('Cookie', as[who]?.cookie ?? '')
      .send({});
    return site ? req.set(SITE_HEADER, site) : req;
  };

  it('a SITE_ADMIN with one site is scoped to it automatically', async () => {
    const res = await get('site', '/api/v1/e2e-rbac/students').expect(200);
    expect(res.body).toEqual({ where: { siteId: s1 }, activeSiteId: s1 });
  });

  it('a SITE_ADMIN cannot select a site that is not assigned to them', async () => {
    const res = await get('site', '/api/v1/e2e-rbac/students', s2).expect(403);
    expect(res.body.code).toBe('SITE_FORBIDDEN');
  });

  it('a multi-site admin sees all assigned sites, and must pick one to write', async () => {
    const all = await get('multi', '/api/v1/e2e-rbac/students').expect(200);
    expect(all.body.where).toEqual({ siteId: { in: [s1, s2].sort() } });
    expect((await post('multi', '/api/v1/e2e-rbac/students').expect(400)).body.code).toBe(
      'SITE_REQUIRED',
    );
    expect((await post('multi', '/api/v1/e2e-rbac/students', s2).expect(201)).body).toEqual({
      siteId: s2,
    });
    await post('multi', '/api/v1/e2e-rbac/students', s3).expect(403);
  });

  it('SYSTEM_ADMIN reaches any live site; deleted or unknown sites are refused', async () => {
    expect((await get('system', '/api/v1/e2e-rbac/students').expect(200)).body.where).toEqual({});
    expect((await get('system', '/api/v1/e2e-rbac/students', s3).expect(200)).body.where).toEqual({
      siteId: s3,
    });
    await fx.db.site.update({ where: { id: s3 }, data: { deletedAt: new Date() } });
    await get('system', '/api/v1/e2e-rbac/students', s3).expect(403);
    await get('system', '/api/v1/e2e-rbac/students', '0190f1d2-8a6b-7c3d-9e4f-0a1b2c3d4e5f').expect(
      403,
    );
  });

  it('an invalid site header is a validation error', async () => {
    const res = await get('system', '/api/v1/e2e-rbac/students', "x' OR 1=1").expect(400);
    expect(res.body.errors).toEqual([{ path: SITE_HEADER, message: 'must be a UUID' }]);
  });

  it('GENERAL_ADMIN reads everything but never writes', async () => {
    await get('general', '/api/v1/e2e-rbac/students', s1).expect(200);
    const res = await post('general', '/api/v1/e2e-rbac/students', s1).expect(403);
    expect(res.body.code).toBe('READ_ONLY_ROLE');
    await get('general', '/api/v1/audit-logs').expect(200);
  });

  it('guardians cannot pick sites nor use site-scoped staff queries', async () => {
    expect((await get('guardian', '/api/v1/e2e-rbac/students', s1).expect(403)).body.code).toBe(
      'SITE_FORBIDDEN',
    );
    expect((await get('guardian', '/api/v1/e2e-rbac/students').expect(403)).body.code).toBe(
      'FORBIDDEN',
    );
    expect((await post('guardian', '/api/v1/e2e-rbac/students').expect(403)).body.code).toBe(
      'FORBIDDEN',
    );
    await get('guardian', '/api/v1/audit-logs').expect(403);
    expect((await get('guardian', '/api/v1/me').expect(200)).body.sites).toEqual([]);
  });

  it('routes without @Permission are denied by default', async () => {
    const res = await get('system', '/api/v1/e2e-rbac/naked').expect(403);
    expect(res.body.leaked).toBeUndefined();
  });

  it('audit log: SYSTEM_ADMIN filters and paginates; SITE_ADMIN is denied', async () => {
    const res = await get('system', `/api/v1/audit-logs?action=LOGIN&pageSize=2&page=1`).expect(
      200,
    );
    expect(res.body).toMatchObject({ page: 1, pageSize: 2 });
    expect(res.body.total).toBeGreaterThanOrEqual(5);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0].action).toBe('LOGIN');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|refreshTokenHash/);
    await get('system', '/api/v1/audit-logs?pageSize=1000').expect(400);
    await get('site', '/api/v1/audit-logs').expect(403);
  });

  it('removing a site assignment applies on the next request (no stale token scope)', async () => {
    const multi = await fx.db.user.findFirstOrThrow({
      where: { lastName: 'multi', username: { contains: fx.tag } },
    });
    await fx.db.userSite.delete({ where: { userId_siteId: { userId: multi.id, siteId: s2 } } });
    await get('multi', '/api/v1/e2e-rbac/students', s2).expect(403);
    expect((await get('multi', '/api/v1/e2e-rbac/students').expect(200)).body.where).toEqual({
      siteId: s1,
    });
  });
});
