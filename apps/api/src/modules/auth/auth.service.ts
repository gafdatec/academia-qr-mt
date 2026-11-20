import { AUTH_POLICY, type LoginInput, type MeResponse } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordHasher } from './password-hasher.js';
import { type IssuedTokens, SessionService } from './session.service.js';

export interface LoginResult {
  tokens: IssuedTokens;
  me: MeResponse;
}

type FailureReason = 'UNKNOWN_USER' | 'INACTIVE' | 'LOCKED' | 'BAD_PASSWORD';

/** One generic answer for every failure: never reveals whether the user exists or is locked. */
export function invalidCredentials(): AppException {
  return new AppException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', {
    detail: 'Invalid username or password, or the account is temporarily locked.',
  });
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginInput, meta: RequestMeta): Promise<LoginResult> {
    const now = new Date();
    const user = await this.prisma.client.user.findFirst({
      where: { username: input.username, deletedAt: null },
      select: { id: true, role: true, status: true, passwordHash: true, lockedUntil: true },
    });

    let failure: FailureReason | null = null;
    if (!user) failure = 'UNKNOWN_USER';
    else if (user.status !== 'ACTIVE') failure = 'INACTIVE';
    else if (user.lockedUntil && user.lockedUntil > now) failure = 'LOCKED';

    if (!user || failure) {
      await this.hasher.verifyDummy(input.password); // same cost as a real check
      await this.recordFailure(user?.id ?? null, failure ?? 'UNKNOWN_USER', meta);
      throw invalidCredentials();
    }

    if (!(await this.hasher.verify(user.passwordHash, input.password))) {
      const locked = await this.registerFailedAttempt(user.id);
      await this.recordFailure(user.id, 'BAD_PASSWORD', meta, locked);
      throw invalidCredentials();
    }

    const tokens = await this.prisma.client.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
      });
      const issued = await this.sessions.create(tx, user.id, user.role, meta);
      await this.sessions.pruneSessions(tx, user.id, now);
      await this.audit.record(
        tx,
        { userId: user.id, role: user.role },
        {
          action: 'LOGIN',
          entity: 'user',
          entityId: user.id,
          after: { sessionId: issued.sessionId },
        },
        meta,
      );
      return issued;
    });
    return { tokens, me: await this.me(user.id) };
  }

  async me(userId: string): Promise<MeResponse> {
    const user = await this.prisma.client.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        role: true,
        firstName: true,
        lastName: true,
        email: true,
        mustChangePassword: true,
        siteAssignments: {
          where: { site: { deletedAt: null } },
          select: { site: { select: { id: true, code: true, name: true } } },
        },
      },
    });
    const { siteAssignments, ...rest } = user;
    let sites = siteAssignments.map((a) => a.site);
    if (user.role === 'SYSTEM_ADMIN' || user.role === 'GENERAL_ADMIN') {
      sites = await this.prisma.client.site.findMany({
        where: { deletedAt: null, status: 'ACTIVE' },
        select: { id: true, code: true, name: true },
      });
    } else if (user.role !== 'SITE_ADMIN') {
      sites = [];
    }
    sites.sort((a, b) => a.code.localeCompare(b.code));
    return { ...rest, sites };
  }

  /**
   * Atomically counts a failed attempt; on the Nth consecutive failure locks the account for
   * AUTH_POLICY.lockMinutes and restarts the counter. Returns true when it just locked.
   */
  private async registerFailedAttempt(userId: string): Promise<boolean> {
    const max = AUTH_POLICY.maxFailedLogins;
    const minutes = AUTH_POLICY.lockMinutes;
    const rows = await this.prisma.client.$queryRaw<{ locked: boolean }[]>`
      UPDATE public.users
         SET failed_login_count = CASE WHEN failed_login_count + 1 >= ${max} THEN 0 ELSE failed_login_count + 1 END,
             locked_until = CASE WHEN failed_login_count + 1 >= ${max}
                                 THEN now() + make_interval(mins => ${minutes}::int)
                                 ELSE locked_until END,
             updated_at = now()
       WHERE id = ${userId}::uuid
   RETURNING (locked_until IS NOT NULL AND locked_until > now()) AS locked`;
    return rows[0]?.locked ?? false;
  }

  private recordFailure(
    userId: string | null,
    reason: FailureReason,
    meta: RequestMeta,
    locked = false,
  ): Promise<void> {
    // The actor of a failed login is unknown (could be anyone): the account goes in entityId.
    return this.audit.recordSafe(
      { userId: null, role: null },
      {
        action: 'LOGIN_FAILED',
        entity: 'user',
        entityId: userId,
        after: { reason, ...(locked ? { locked: true } : {}) },
      },
      meta,
    );
  }
}
