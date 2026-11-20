import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, familyLogin, studentPayload } from './support/people.js';

/** B6 audit triage items fixed in B7 (A01/A02 guardians.manage, A04 link rate limit). */
describe('B6 triage carry-overs (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let guardianId: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    const s1 = await fx.site(1);
    const users = {
      general: await fx.user('general', 'GENERAL_ADMIN'),
      site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
    };
    for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
    const st = await api.createStudent('site', studentPayload(fx.tag));
    guardianId = st.guardians[0]?.guardianId ?? '';
    api.sessions.parent = (
      await familyLogin(fx, app, login, 'guardian', guardianId, 'g-manage')
    ).session;
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  it('staff-only guardian routes refuse families at the guard (guardians.manage)', async () => {
    const own = `/guardians/${guardianId}`;
    const calls = [
      api.call('parent', 'patch', own).send({ phone: '911111111' }),
      api.call('parent', 'delete', own),
      api.call('parent', 'post', `${own}/restore`),
      api.call('parent', 'post', `${own}/account`),
      api.call('parent', 'post', `${own}/account/reset-password`),
      api.call('parent', 'patch', `${own}/account`).send({ status: 'INACTIVE' }),
      api.call('parent', 'get', '/guardians/lookup?documentNumber=12345678'),
    ];
    for (const res of await Promise.all(calls)) {
      expect([res.status, res.body.code, res.body.detail]).toEqual([
        403,
        'FORBIDDEN',
        'Your role does not allow this action.',
      ]);
    }
    // the guardian's own profile still works
    expect((await api.call('parent', 'get', '/guardians/me')).status).toBe(200);
    expect(
      (await api.call('parent', 'patch', '/guardians/me').send({ phone: '922222222' })).status,
    ).toBe(200);
  });

  it('lookup (search.read) is for every staff role, GENERAL_ADMIN included', async () => {
    const q = '/guardians/lookup?documentNumber=12345678';
    expect((await api.call('general', 'get', q)).status).toBe(200);
    expect((await api.call('site', 'get', q)).status).toBe(200);
  });

  it('POST /students/:id/guardians is rate limited per user (60 / 15 min)', async () => {
    const st = await api.createStudent('site', studentPayload(fx.tag));
    let last = 0;
    for (let i = 0; i < 61; i++) {
      const res = await api.call('site', 'post', `/students/${st.id}/guardians`).send({});
      last = res.status;
      if (i < 60) expect(res.status).toBe(400);
    }
    expect(last).toBe(429);
  });
});
