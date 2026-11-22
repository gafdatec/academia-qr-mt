import type { IncomingMessage, ServerResponse } from 'node:http';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/env.schema.js';
import { buildLoggerParams, REDACT_PATHS, resolveRequestId, stripQuery } from './logger.options.js';

const config = loadConfig({
  JWT_ACCESS_SECRET: 'Zq3v8Kp1Lm6Tn0Rx4Wb7Yc2Hd5Jf9Gs1Qa8Ue3Io6Pz0Mk4Nv7Bl2Cx5Dw9Ey3Ft',
  QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
  NODE_ENV: 'production',
  APP_URL: 'https://asistencia.example.com',
  DATABASE_URL: 'postgresql://u:p@db.example.com:6543/postgres',
  REDIS_URL: 'rediss://default:p@cache.example.com:6379',
  STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'https://storage.example.com',
  S3_BUCKET: 'student-photos',
  S3_ACCESS_KEY_ID: 'tid_access_key_0123',
  S3_SECRET_ACCESS_KEY: 'bucket-secret-key-0123456789',
  CRON_SECRET: 'cron-secret-for-logger-spec-0123456789abcdef',
  MAIL_PROVIDER: 'mailtrap',
  MAILTRAP_API_TOKEN: 'mailtrap-token-for-logger-spec-0123',
  MAIL_FROM: 'no-responder@asistencia.example.com',
  INSTANCE_ID: 'academia-prod',
  LICENSE_PUBLIC_KEY: 'Lc8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0',
});

const req = (headers: Record<string, string | string[]>) => ({ headers }) as IncomingMessage;

describe('logger options', () => {
  it('reuses a safe incoming request id and replaces unsafe ones', () => {
    expect(resolveRequestId(req({ 'x-request-id': 'web-0123456789' }))).toBe('web-0123456789');
    const generated = resolveRequestId(req({ 'x-request-id': '<script>alert(1)</script>' }));
    expect(generated).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId(req({}))).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('strips query strings (they may contain DNI or names)', () => {
    expect(stripQuery('/api/v1/search?q=70000001')).toBe('/api/v1/search');
    expect(stripQuery('/api/v1/health')).toBe('/api/v1/health');
    expect(stripQuery(undefined)).toBe('');
  });

  it('echoes the request id in the response header', () => {
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (k: string, v: string) => (headers[k] = v),
    } as unknown as ServerResponse;
    const pinoHttp = buildLoggerParams(config).pinoHttp as {
      genReqId: (r: IncomingMessage, s: ServerResponse) => string;
    };
    const id = pinoHttp.genReqId(req({ 'x-request-id': 'abcdefgh-1' }), res);
    expect(id).toBe('abcdefgh-1');
    expect(headers['x-request-id']).toBe('abcdefgh-1');
  });

  it('uses JSON logs (no pretty transport) in production', () => {
    const pinoHttp = buildLoggerParams(config).pinoHttp as { transport?: unknown; level: string };
    expect(pinoHttp.transport).toBeUndefined();
    expect(pinoHttp.level).toBe('info');
  });

  it('redacts secrets and personal data', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, sink);
    logger.info({
      req: { headers: { authorization: 'Bearer abc', cookie: 'sid=xyz' } },
      body: {
        dni: '70000001',
        documentNumber: '41234567',
        email: 'rosa@example.com',
        password: 'hunter22',
        firstName: 'Rosa',
      },
      res: { temporaryPassword: 'Tmp-PwdX9kQ7mZ2w' },
    });
    const out = lines.join('');
    for (const secret of [
      'Bearer abc',
      'sid=xyz',
      '70000001',
      '41234567',
      'rosa@example.com',
      'hunter22',
      'Rosa',
      'Tmp-PwdX9kQ7mZ2w',
    ]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('[redacted]');
  });
});
