import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';

describe('health (e2e, real Postgres + Redis)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => app.close());

  it('GET /api/v1/health → 200 liveness', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'api', timezone: 'America/Lima' });
  });

  it('GET /api/v1/health/ready → 200 ok with both dependencies up', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.checks.database).toMatchObject({ status: 'up' });
    expect(res.body.checks.redis).toMatchObject({ status: 'up' });
  });
});

describe('health (e2e, Redis down)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp({ REDIS_URL: 'redis://127.0.0.1:1' });
  });
  afterAll(async () => app.close());

  it('is still ready but degraded (Redis is only a cache)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.checks).toMatchObject({
      database: { status: 'up' },
      redis: { status: 'down' },
    });
  });
});

describe('health (e2e, database down)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp({ DATABASE_URL: 'postgresql://nobody:nopass@127.0.0.1:1/none' });
  });
  afterAll(async () => app.close());

  it('returns 503 DATABASE_UNAVAILABLE as problem+json without connection details', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'urn:alq:problem:database-unavailable',
      status: 503,
      code: 'DATABASE_UNAVAILABLE',
      checks: { database: { status: 'down' } },
    });
    expect(JSON.stringify(res.body)).not.toContain('nopass');
  });
});
