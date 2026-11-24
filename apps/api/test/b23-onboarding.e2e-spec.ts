import type { OnboardingStateDto, OnboardingTourStateDto } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { Api, cleanupPeople, studentPayload } from './support/people.js';

/**
 * B23 · `/onboarding/*`: own progress only, guides by role, "Primeros pasos" computed from the
 * caller's data scope. Each user of this file is new (the rows are keyed by user).
 */
describe('B23 · in-app onboarding (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let api: Api;
  let site: string;

  beforeAll(async () => {
    app = await createTestApp();
    fx = new Fixtures(app);
    api = new Api(app);
    site = await fx.site(1);
    const other = await fx.site(2);
    api.sessions.site = await login(
      app,
      (await fx.user('site', 'SITE_ADMIN', { sites: [site] })).username,
    );
    api.sessions.other = await login(
      app,
      (await fx.user('other', 'SITE_ADMIN', { sites: [other] })).username,
    );
    api.sessions.gen = await login(app, (await fx.user('gen', 'GENERAL_ADMIN')).username);
    api.sessions.sys = await login(app, (await fx.user('sys', 'SYSTEM_ADMIN')).username);
    api.sessions.must = await login(
      app,
      (await fx.user('must', 'SITE_ADMIN', { sites: [site], mustChangePassword: true })).username,
    );
  });
  afterAll(async () => {
    await cleanupPeople(fx);
    await fx.cleanup();
    await app.close();
  });

  const state = async (who: string) => {
    const res = await api.call(who, 'get', '/onboarding/me');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as OnboardingStateDto;
  };
  const save = (who: string, key: string, body: object) =>
    api.call(who, 'put', `/onboarding/tours/${key}`).send(body);
  const done = (s: OnboardingStateDto) =>
    Object.fromEntries(s.checklist.items.map((item) => [item.id, item.done]));

  it('needs a session; a new user starts with everything pending', async () => {
    expect((await api.call('none', 'get', '/onboarding/me')).status).toBe(401);
    const s = await state('site');
    expect(s.welcome).toBe('PENDING');
    expect(s.tours.map((t) => t.key)).toContain('admin.scanner');
    expect(s.tours.map((t) => t.key)).not.toContain('admin.users');
    expect(s.checklist.items.map((i) => i.id)).toEqual([
      'overview',
      'fee-plans',
      'groups',
      'students',
      'attendance',
      'payments',
    ]);
    expect(done(s).students).toBe(false);
  });

  it('saves a guide for the caller only, and validates key and body', async () => {
    const ok = await save('site', 'admin.students', { status: 'COMPLETED', step: 4 });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body as OnboardingTourStateDto).toEqual({
      key: 'admin.students',
      version: 1,
      status: 'COMPLETED',
      step: 4,
    });
    const mine = (await state('site')).tours.find((t) => t.key === 'admin.students');
    expect(mine?.status).toBe('COMPLETED');
    const theirs = (await state('other')).tours.find((t) => t.key === 'admin.students');
    expect(theirs?.status).toBe('PENDING');

    expect((await save('site', 'admin.nope', { status: 'COMPLETED' })).status).toBe(400);
    expect((await save('site', 'admin.students', { status: 'PENDING' })).status).toBe(400);
    expect((await save('site', 'admin.students', { status: 'DISMISSED', step: 99 })).status).toBe(
      400,
    );
    expect(
      (await save('site', 'admin.students', { status: 'DISMISSED', userId: 'x' })).status,
    ).toBe(400);
    // A guide of another role.
    expect((await save('site', 'admin.users', { status: 'COMPLETED' })).status).toBe(403);
  });

  it('the read-only GENERAL_ADMIN and a user who must change the password can save', async () => {
    expect((await save('gen', 'admin.overview', { status: 'COMPLETED', step: 6 })).status).toBe(
      200,
    );
    expect(done(await state('gen')).overview).toBe(true);
    expect((await save('must', 'welcome', { status: 'DISMISSED' })).status).toBe(200);
  });

  it('data items follow the records of the caller sites, not the other site', async () => {
    expect(done(await state('site')).students).toBe(false);
    await api.createStudent('site', studentPayload(fx.tag));
    expect(done(await state('site')).students).toBe(true);
    expect(done(await state('other')).students).toBe(false);
    // The SYSTEM_ADMIN sees the whole academy (other files created sites too).
    expect(done(await state('sys')).sites).toBe(true);
  });

  it('dismiss-all keeps completed guides; reset brings everything back', async () => {
    const res = await api.call('site', 'post', '/onboarding/dismiss-all');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const dismissed = res.body as OnboardingStateDto;
    expect(dismissed.welcome).toBe('DISMISSED');
    expect(dismissed.checklist.dismissed).toBe(true);
    const byKey = Object.fromEntries(dismissed.tours.map((t) => [t.key, t.status]));
    expect(byKey['admin.students']).toBe('COMPLETED');
    expect(byKey['admin.scanner']).toBe('DISMISSED');

    const reset = await api.call('site', 'post', '/onboarding/reset');
    expect(reset.status).toBe(200);
    const fresh = reset.body as OnboardingStateDto;
    expect(fresh.welcome).toBe('PENDING');
    expect(fresh.checklist.dismissed).toBe(false);
    expect(fresh.tours.every((t) => t.status === 'PENDING')).toBe(true);
    // Data items are not progress: they stay done.
    expect(done(fresh).students).toBe(true);
  });
});
