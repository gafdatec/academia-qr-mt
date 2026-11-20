import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../infra/config/env.schema.js';
import { AppException } from '../errors/app.exception.js';
import { OriginGuard } from './origin.guard.js';

const guard = new OriginGuard(
  loadConfig({
    NODE_ENV: 'test',
    APP_URL: 'https://asistencia.example.com/',
    DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
    REDIS_URL: 'redis://127.0.0.1:1',
    JWT_ACCESS_SECRET: 'unit-test-access-secret-0123456789abcdef',
    QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
  }),
);

const run = (method: string, headers: Record<string, string>) =>
  guard.canActivate({
    switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
  } as unknown as ExecutionContext);

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof AppException ? error.code : 'other';
  }
  return undefined;
};

describe('OriginGuard', () => {
  it('lets safe methods through', () => {
    expect(run('GET', { origin: 'https://evil.example' })).toBe(true);
  });
  it('accepts same-origin and origin-less unsafe requests', () => {
    expect(run('POST', { origin: 'https://asistencia.example.com' })).toBe(true);
    expect(run('POST', {})).toBe(true);
  });
  it('rejects foreign, null and cross-site requests', () => {
    expect(codeOf(() => run('POST', { origin: 'https://evil.example' }))).toBe('ORIGIN_MISMATCH');
    expect(codeOf(() => run('DELETE', { origin: 'null' }))).toBe('ORIGIN_MISMATCH');
    expect(codeOf(() => run('POST', { 'sec-fetch-site': 'cross-site' }))).toBe('ORIGIN_MISMATCH');
    expect(codeOf(() => run('POST', { origin: 'http://localhost:4000' }))).toBe('ORIGIN_MISMATCH');
  });
});
