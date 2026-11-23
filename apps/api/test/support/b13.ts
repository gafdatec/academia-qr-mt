import type { NestExpressApplication } from '@nestjs/platform-express';
import type { RawEnv } from '../../src/infra/config/env.schema.js';
import { cleanupCatalog } from './catalog.js';
import { createTestApp, type TestAppOptions } from './create-test-app.js';
import { Fixtures, login } from './fixtures.js';
import { Api, cleanupPeople } from './people.js';

export interface B13Context {
  app: NestExpressApplication;
  fx: Fixtures;
  api: Api;
  s1: string;
  s2: string;
  userIds: Record<'system' | 'general' | 'site' | 'other', string>;
}

/** App + two sites + the four staff sessions (`system`, `general`, `site` of s1, `other` of s2). */
export async function b13Setup(
  options: TestAppOptions = {},
  env: RawEnv = {},
): Promise<B13Context> {
  const app = await createTestApp(env, [], options);
  const fx = new Fixtures(app);
  const api = new Api(app);
  const [s1, s2] = [await fx.site(1), await fx.site(2)];
  const users = {
    system: await fx.user('system', 'SYSTEM_ADMIN'),
    general: await fx.user('general', 'GENERAL_ADMIN'),
    site: await fx.user('site', 'SITE_ADMIN', { sites: [s1] }),
    other: await fx.user('other', 'SITE_ADMIN', { sites: [s2] }),
  };
  for (const [key, u] of Object.entries(users)) api.sessions[key] = await login(app, u.username);
  const userIds = {
    system: users.system.id,
    general: users.general.id,
    site: users.site.id,
    other: users.other.id,
  };
  return { app, fx, api, s1, s2, userIds };
}

export async function b13Teardown(c: B13Context): Promise<void> {
  await cleanupCatalog(c.fx);
  await cleanupPeople(c.fx);
  await c.fx.cleanup();
  await c.app.close();
}

/** Manual charge through the API (201 asserted by the caller when needed). */
export function charge(api: Api, who: string, body: Record<string, unknown>) {
  return api
    .call(who, 'post', '/charges')
    .send({ concept: 'UNIFORM', description: 'Uniforme completo', amount: '100.00', ...body });
}
