import { USER_ROLES, type UserRole } from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';

export const JWT_ISSUER = 'alq-api';
export const JWT_AUDIENCE = 'alq-web';
const ALG = 'HS256';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccessTokenClaims {
  userId: string;
  sessionId: string;
  role: UserRole;
  /** B39: academy of the session (claim `aid`). */
  academyId: string;
}

/**
 * Short-lived access JWT (HS256, 15 min by default) carried in an httpOnly cookie.
 * The token only identifies the session: role, status and sites are re-read from the
 * database on every request, so revocations and role changes apply immediately.
 */
@Injectable()
export class AccessTokenService {
  private readonly key: Uint8Array;
  readonly ttlSeconds: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
    this.ttlSeconds = config.JWT_ACCESS_TTL_SECONDS;
  }

  sign(claims: AccessTokenClaims, now = new Date()): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    return new SignJWT({ sid: claims.sessionId, role: claims.role, aid: claims.academyId })
      .setProtectedHeader({ alg: ALG, typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(iat + this.ttlSeconds)
      .sign(this.key);
  }

  /** Returns the claims or null for any invalid/expired/foreign token (never throws). */
  async verify(token: string): Promise<AccessTokenClaims | null> {
    if (token.length > 2_048) return null;
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [ALG],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        clockTolerance: 5,
        requiredClaims: ['sub', 'exp', 'iat'],
      });
      const { sub, sid, role, aid } = payload;
      if (typeof sub !== 'string' || !UUID.test(sub)) return null;
      if (typeof sid !== 'string' || !UUID.test(sid)) return null;
      // B39: tokens issued before B39 have no academy → 401 → the web refreshes once.
      if (typeof aid !== 'string' || !UUID.test(aid)) return null;
      if (typeof role !== 'string' || !(USER_ROLES as readonly string[]).includes(role))
        return null;
      return { userId: sub, sessionId: sid, role: role as UserRole, academyId: aid.toLowerCase() };
    } catch (error) {
      if (error instanceof errors.JOSEError) return null;
      throw error;
    }
  }
}
