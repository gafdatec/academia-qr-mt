import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';
import { Api } from './support/people.js';

const NEW = 'cron-secret-b20-new-0123456789abcdefghijk';
const OLD = 'cron-secret-b20-old-0123456789abcdefghijk';
const JOBS = ['email', 'reminders', 'maintenance', 'billing', 'purge?dryRun=1'];

/**
 * B20 · rotation of the cron secret: with CRON_SECRET_PREVIOUS every `POST /cron/*` accepts the
 * old and the new value (docs/deploy/railway.md §8). Only `purge?dryRun=1` is run for real: it
 * changes nothing, so this file never touches data of the other e2e files.
 */
describe('B20 · CRON_SECRET rotation (e2e)', () => {
  let app: NestExpressApplication;
  let api: Api;

  beforeAll(async () => {
    app = await createTestApp({ CRON_SECRET: NEW, CRON_SECRET_PREVIOUS: OLD });
    api = new Api(app);
  });
  afterAll(() => app.close());

  const cron = (path: string, secret: string) =>
    api.call('none', 'post', `/cron/${path}`).set('Authorization', `Bearer ${secret}`);

  it('every job still refuses an unknown secret', async () => {
    for (const job of JOBS) {
      const res = await cron(job, 'wrong-secret-b20-0123456789abcdefghijklmn');
      expect([job, res.status, res.body.code]).toEqual([job, 401, 'UNAUTHORIZED']);
    }
  });

  it('the new and the old secret both run the job while the rotation lasts', async () => {
    for (const secret of [NEW, OLD]) {
      const res = await cron('purge?dryRun=1', secret);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.dryRun).toBe(true);
    }
  });
});
