import { Body, Controller, Get, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Public } from '../src/common/auth/decorators.js';
import { createTestApp } from './support/create-test-app.js';

const EchoSchema = z.object({
  dni: z.string().regex(/^\d{8}$/),
  name: z.string().min(2),
});

/** Test-only routes (not part of the API) to exercise the global pipe and filter. */
@Controller('e2e')
@Public()
class E2eController {
  @Post('echo')
  echo(@Body({ schema: EchoSchema }) body: z.infer<typeof EchoSchema>) {
    return body;
  }

  @Get('boom')
  boom(): never {
    throw new Error('connection to postgresql://admin:s3cret@db failed');
  }
}

const PROBLEM = /^application\/problem\+json/;

describe('HTTP core (e2e)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp({}, [E2eController]);
  });
  afterAll(async () => app.close());

  it('sets security headers and a request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a safe incoming x-request-id in the header and in problems', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .set('x-request-id', 'web-req-0001')
      .expect(404);
    expect(res.headers['x-request-id']).toBe('web-req-0001');
    expect(res.body.requestId).toBe('web-req-0001');
  });

  it('unknown route → 404 NOT_FOUND problem without echoing the query', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope?dni=70000001').expect(404);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', status: 404, instance: '/api/v1/nope' });
    expect(JSON.stringify(res.body)).not.toContain('70000001');
  });

  it('routes live under /api/v1 only', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
  });

  it('valid body passes the Standard Schema pipe', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/e2e/echo')
      .send({ dni: '70000001', name: 'Rosa', extra: 'stripped' })
      .expect(201);
    expect(res.body).toEqual({ dni: '70000001', name: 'Rosa' });
  });

  it('invalid body → 400 VALIDATION_FAILED with field errors', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/e2e/echo')
      .send({ dni: '123', name: 'R' })
      .expect(400);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['dni', 'name']);
  });

  it('malformed JSON → 400 MALFORMED_JSON', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/e2e/echo')
      .set('content-type', 'application/json')
      .send('{"dni": ')
      .expect(400);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body.code).toBe('MALFORMED_JSON');
  });

  it('body over 1 MB → 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/e2e/echo')
      .send({ dni: '70000001', name: 'x'.repeat(1_100_000) })
      .expect(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('unexpected errors → 500 INTERNAL_ERROR without internals', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/e2e/boom').expect(500);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body).toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('s3cret');
    expect(raw).not.toContain('stack');
  });

  it('Swagger is disabled unless SWAGGER_ENABLED', async () => {
    await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(404);
  });
});

describe('Swagger (e2e, development only)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp({ SWAGGER_ENABLED: 'true' });
  });
  afterAll(async () => app.close());

  it('serves the OpenAPI document with the health routes and ProblemDetails', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(['/api/v1/health', '/api/v1/health/ready']),
    );
    expect(res.body.components.schemas.ProblemDetails).toBeDefined();
  });
});
