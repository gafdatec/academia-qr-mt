import { randomUUID } from 'node:crypto';
import type { Prisma } from '@alq/database';
import type { UserRole } from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AccessTokenService } from '../../common/auth/access-token.service.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { newOpaqueToken, OPAQUE_TOKEN, sha256 } from './opaque-token.js';

/** A rotated refresh token presented again within this window is a benign race (two tabs). */
export const REFRESH_REUSE_GRACE_MS = 15_000;
/** Oldest sessions beyond this number are revoked at login. */
export const MAX_ACTIVE_SESSIONS = 10;

export interface IssuedTokens {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
}

type Db = Pick<Prisma.TransactionClient, 'session'>;

export type RefreshOutcome =
  | { kind: 'rotated'; tokens: IssuedTokens; userId: string; role: UserRole }
  | { kind: 'invalid' } // unknown/expired token or inactive user → clear cookies
  | { kind: 'race' } // rotated a moment ago by a parallel request → keep cookies
  | { kind: 'reuse'; userId: string; role: UserRole; familyId: string; revoked: number };

/**
 * Refresh sessions: opaque 256-bit tokens (only SHA-256 stored), rotated on every use, with
 * reuse detection per family (a stolen, already-rotated token revokes the whole family).
 */
@Injectable()
export class SessionService {
  private readonly refreshTtlMs: number;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokenService,
  ) {
    this.refreshTtlMs = config.REFRESH_TOKEN_TTL_DAYS * 86_400_000;
  }

  /** New session (new family) for a fresh login. Call inside the login transaction. */
  async create(db: Db, userId: string, role: UserRole, meta: RequestMeta): Promise<IssuedTokens> {
    return this.issue(db, userId, role, randomUUID(), meta);
  }

  /** Keeps at most MAX_ACTIVE_SESSIONS live sessions per user (newest win). */
  async pruneSessions(db: Db, userId: string, now = new Date()): Promise<void> {
    const stale = await db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      skip: MAX_ACTIVE_SESSIONS,
      select: { id: true },
    });
    if (stale.length === 0) return;
    await db.session.updateMany({
      where: { id: { in: stale.map((s) => s.id) } },
      data: { revokedAt: now },
    });
  }

  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<RefreshOutcome> {
    if (!refreshToken || !OPAQUE_TOKEN.test(refreshToken)) return { kind: 'invalid' };
    const now = new Date();
    const session = await this.prisma.client.session.findUnique({
      where: { refreshTokenHash: sha256(refreshToken) },
      select: {
        id: true,
        userId: true,
        familyId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { role: true, status: true, deletedAt: true } },
      },
    });
    if (!session) return { kind: 'invalid' };
    const { user } = session;

    if (session.revokedAt) {
      if (now.getTime() - session.revokedAt.getTime() <= REFRESH_REUSE_GRACE_MS) {
        return { kind: 'race' };
      }
      const revoked = await this.revokeFamily(session.familyId, now);
      return {
        kind: 'reuse',
        userId: session.userId,
        role: user.role,
        familyId: session.familyId,
        revoked,
      };
    }
    if (session.expiresAt <= now || user.status !== 'ACTIVE' || user.deletedAt) {
      return { kind: 'invalid' };
    }

    return this.prisma.client.$transaction(async (tx) => {
      // Atomic claim: only one concurrent refresh can rotate this session.
      const claimed = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, lastUsedAt: now },
      });
      if (claimed.count === 0) return { kind: 'race' } as const;
      const tokens = await this.issue(tx, session.userId, user.role, session.familyId, meta);
      return { kind: 'rotated', tokens, userId: session.userId, role: user.role } as const;
    });
  }

  /** Revokes the session of a refresh token and/or a session id. Returns the owner if found. */
  async revoke(
    refreshToken: string | undefined,
    sessionId: string | undefined,
  ): Promise<{ userId: string; role: UserRole } | null> {
    const or: Prisma.SessionWhereInput[] = [];
    if (refreshToken && OPAQUE_TOKEN.test(refreshToken)) {
      or.push({ refreshTokenHash: sha256(refreshToken) });
    }
    if (sessionId) or.push({ id: sessionId });
    if (or.length === 0) return null;
    const sessions = await this.prisma.client.session.findMany({
      where: { OR: or },
      select: { id: true, userId: true, revokedAt: true, user: { select: { role: true } } },
    });
    const live = sessions.filter((s) => !s.revokedAt).map((s) => s.id);
    if (live.length > 0) {
      await this.prisma.client.session.updateMany({
        where: { id: { in: live }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    const owner = sessions[0];
    return owner ? { userId: owner.userId, role: owner.user.role } : null;
  }

  /** Revokes every live session of a user, optionally keeping one (the caller's). */
  async revokeAllForUser(db: Db, userId: string, exceptSessionId?: string): Promise<number> {
    const result = await db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  private async revokeFamily(familyId: string, now: Date): Promise<number> {
    const result = await this.prisma.client.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return result.count;
  }

  private async issue(
    db: Db,
    userId: string,
    role: UserRole,
    familyId: string,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    const refresh = newOpaqueToken();
    const session = await db.session.create({
      data: {
        userId,
        familyId,
        refreshTokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      select: { id: true, academyId: true },
    });
    // B39: the token carries the academy of the session (AuthGuard binds the request to it).
    const accessToken = await this.accessTokens.sign({
      userId,
      sessionId: session.id,
      role,
      academyId: session.academyId,
    });
    return { sessionId: session.id, accessToken, refreshToken: refresh.token };
  }
}
