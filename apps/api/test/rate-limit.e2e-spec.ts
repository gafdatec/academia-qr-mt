import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/create-test-app.js';

describe('Rate limiting (e2e, Redis)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => app.close());

  it('login: 20 attempts per IP per 15 min, then 429 with Retry-After', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 20; i++) {
      await http
        .post('/api/v1/auth/login')
        .send({ username: `rl-${i}@test.local`, password: 'x' })
        .expect(401);
    }
    const res = await http
      .post('/api/v1/auth/login')
      .send({ username: 'rl@test.local', password: 'x' })
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(res.body.retryAfter).toBe(Number(res.headers['retry-after']));
  });

  it('readiness is public but rate limited (60/min per IP)', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 60; i++) await http.get('/api/v1/health/ready').expect(200);
    await http.get('/api/v1/health/ready').expect(429);
    await http.get('/api/v1/health').expect(200); // liveness is never limited
  });
});
