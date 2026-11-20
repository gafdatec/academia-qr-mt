import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import {
  Api,
  cleanupPeople,
  familyLogin,
  type StudentBody,
  studentPayload,
} from './support/people.js';

describe('Students lifecycle: move, delete, restore (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let s1: string;
  let s2: string;
  let s3: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    [s1, s2, s3] = [await fx.site(1), await fx.site(2), await fx.site(3)];
    const users = {
      system: await fx.user('system', 'SYSTEM_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
      multi: await fx.user('multi', 'SITE_ADMIN', { sites: [s1, s2] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const tag = () => fx.tag;
  const audits = (entity: string, entityId: string, action: string) =>
    fx.db.auditLog.findMany({ where: { entity, entityId, action: action as never } });

  it('moving a student needs the target site in scope and active', async () => {
    const st = await api.createStudent('multi', studentPayload(tag()), s1);
    const out = await api.call('multi', 'patch', `/students/${st.id}`, s1).send({ siteId: s3 });
    expect([out.status, out.body.code]).toEqual([403, 'SITE_FORBIDDEN']);
    const moved = await api.call('multi', 'patch', `/students/${st.id}`, s1).send({ siteId: s2 });
    expect(moved.status).toBe(200);
    expect(moved.body.site.id).toBe(s2);
    expect((await api.call('site', 'get', `/students/${st.id}`)).status).toBe(404);
  });

  it('students with an ACTIVE enrollment cannot be deleted or moved (409)', async () => {
    const st = await api.createStudent('multi', studentPayload(tag()), s1);
    const group = await fx.db.group.create({
      data: { siteId: s1, name: `G ${tag()} ${st.id.slice(-6)}` },
    });
    await fx.db.enrollment.create({
      data: {
        studentId: st.id,
        groupId: group.id,
        startDate: new Date('2026-03-01'),
        billingAnchorDate: new Date('2026-03-01'),
      },
    });
    const del = await api.call('multi', 'delete', `/students/${st.id}`, s1);
    expect([del.status, del.body.code]).toEqual([409, 'STUDENT_HAS_ACTIVE_ENROLLMENTS']);
    const move = await api.call('multi', 'patch', `/students/${st.id}`, s1).send({ siteId: s2 });
    expect(move.body.code).toBe('STUDENT_HAS_ACTIVE_ENROLLMENTS');
  });

  it('DELETE is soft: hidden, account switched off, restore is SYSTEM_ADMIN only', async () => {
    const st = await api.createStudent('site', studentPayload(tag()));
    const acc = await familyLogin(fx, app, login, 'student', st.id, 'student-del');
    expect((await api.call('site', 'delete', `/students/${st.id}`)).status).toBe(204);
    expect((await api.call('site', 'get', `/students/${st.id}`)).status).toBe(404);
    const me = await api.call('site', 'get', '/me').set('Cookie', acc.session.cookie);
    expect(me.status).toBe(401);
    const user = await fx.db.user.findUniqueOrThrow({ where: { id: acc.userId } });
    expect(user.status).toBe('INACTIVE');
    const listed = await api.call(
      'system',
      'get',
      `/students?pageSize=100&includeDeleted=true&q=${st.documentNumber}`,
    );
    expect((listed.body.items as StudentBody[]).map((s) => s.id)).toContain(st.id);
    const denied = await api.call('site', 'post', `/students/${st.id}/restore`);
    expect([denied.status, denied.body.code]).toEqual([403, 'FORBIDDEN']);
    const restored = await api.call('system', 'post', `/students/${st.id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.account.status).toBe('INACTIVE');
    expect(await audits('student', st.id, 'RESTORE')).toHaveLength(1);
  });
});
