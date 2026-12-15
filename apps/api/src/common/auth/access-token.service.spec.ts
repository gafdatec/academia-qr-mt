import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../infra/config/env.schema.js';
import { AccessTokenService, JWT_AUDIENCE, JWT_ISSUER } from './access-token.service.js';

const SECRET = 'unit-test-access-secret-0123456789abcdef';
const config = loadConfig({
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
  REDIS_URL: 'redis://127.0.0.1:1',
  JWT_ACCESS_SECRET: SECRET,
  QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
});
const service = new AccessTokenService(config);
const claims = {
  userId: '0190f1d2-8a6b-7c3d-9e4f-0a1b2c3d4e5f',
  sessionId: '0190f1d2-8a6b-7c3d-9e4f-0a1b2c3d4e60',
  role: 'SITE_ADMIN' as const,
  academyId: '0190f1d2-8a6b-7c3d-9e4f-0a1b2c3d4e61',
};

describe('AccessTokenService', () => {
  it('round-trips claims', async () => {
    expect(await service.verify(await service.sign(claims))).toEqual(claims);
  });

  it('B39: rejects tokens without a valid academy (aid)', async () => {
    const key = new TextEncoder().encode(SECRET);
    const now = Math.floor(Date.now() / 1000);
    const token = (aid: unknown) =>
      new SignJWT({ sid: claims.sessionId, role: claims.role, ...(aid ? { aid } : {}) })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(claims.userId)
        .setIssuer(JWT_ISSUER)
        .setAudience(JWT_AUDIENCE)
        .setIssuedAt(now)
        .setExpirationTime(now + 60)
        .sign(key);
    expect(await service.verify(await token(undefined))).toBeNull();
    expect(await service.verify(await token('academia'))).toBeNull();
    expect(await service.verify(await token(claims.academyId.toUpperCase()))).toEqual(claims);
  });

  it('rejects expired tokens', async () => {
    const old = await service.sign(claims, new Date(Date.now() - 3_600_000));
    expect(await service.verify(old)).toBeNull();
  });

  it('rejects tokens signed with another key, alg none and garbage', async () => {
    const other = new AccessTokenService({ ...config, JWT_ACCESS_SECRET: `${SECRET}-other` });
    expect(await service.verify(await other.sign(claims))).toBeNull();
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({ sub: claims.userId, sid: claims.sessionId }),
    ).toString('base64url');
    expect(await service.verify(`${header}.${body}.`)).toBeNull();
    expect(await service.verify('not-a-jwt')).toBeNull();
    expect(await service.verify('x'.repeat(5_000))).toBeNull();
  });

  it('rejects wrong audience/issuer and unknown roles', async () => {
    const key = new TextEncoder().encode(SECRET);
    const base = () =>
      new SignJWT({ sid: claims.sessionId, role: 'SITE_ADMIN' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.userId)
        .setIssuedAt()
        .setExpirationTime('5m');
    expect(
      await service.verify(await base().setIssuer('evil').setAudience(JWT_AUDIENCE).sign(key)),
    ).toBeNull();
    expect(
      await service.verify(await base().setIssuer(JWT_ISSUER).setAudience('other').sign(key)),
    ).toBeNull();
    const badRole = await new SignJWT({ sid: claims.sessionId, role: 'ROOT' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
    expect(await service.verify(badRole)).toBeNull();
  });
});
