import {
  AUTH_POLICY,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type ResetPasswordInput,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { hashIdentity, RateLimitService } from '../../common/rate-limit/rate-limit.service.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { academyUrl } from '../../infra/prisma/academy-url.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { newOpaqueToken, sha256 } from './opaque-token.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';

/** Max reset emails per address per hour (silently ignored above it: no enumeration). */
export const FORGOT_PER_EMAIL = { name: 'forgot-email', limit: 3, windowSeconds: 3_600 };

/** Web page that reads `?token=` and posts it to /auth/password/reset (F1). */
export const RESET_PAGE_PATH = '/restablecer-contrasena';

@Injectable()
export class PasswordService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimitService,
    private readonly mail: MailService,
  ) {}

  /** Changes the caller's password; other sessions are revoked, the current one stays. */
  async change(ctx: AccessContext, input: ChangePasswordInput, meta: RequestMeta): Promise<void> {
    const user = await this.prisma.client.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { passwordHash: true },
    });
    if (!(await this.hasher.verify(user.passwordHash, input.currentPassword))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_CREDENTIALS', {
        detail: 'The current password is not correct.',
        errors: [{ path: 'currentPassword', message: 'is not correct' }],
      });
    }
    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.prisma.client.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: ctx.userId },
        data: { passwordHash, mustChangePassword: false },
      });
      const revoked = await this.sessions.revokeAllForUser(tx, ctx.userId, ctx.sessionId);
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'user',
          entityId: ctx.userId,
          after: { passwordChanged: true, otherSessionsRevoked: revoked },
        },
        meta,
      );
    });
  }

  /**
   * Always succeeds from the caller's point of view (202) so it cannot be used to discover
   * accounts. When an active user has this email, a 30-min single-use token is created and the
   * email is queued in `email_outbox` and sent right after the commit (B11 dispatcher).
   */
  async forgot(input: ForgotPasswordInput): Promise<void> {
    const limit = await this.limiter.hit(FORGOT_PER_EMAIL, hashIdentity(input.email));
    if (!limit.allowed) return;

    const user = await this.prisma.client.user.findFirst({
      where: { email: input.email, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!user?.email) return;
    const email = user.email;

    const { token, hash } = newOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + AUTH_POLICY.passwordResetTtlMinutes * 60_000);
    const resetUrl = new URL(RESET_PAGE_PATH, academyUrl(this.config));
    resetUrl.searchParams.set('token', token);

    await this.prisma.client.$transaction(async (tx) => {
      // Only the newest link works.
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      const row = await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hash, expiresAt },
        select: { id: true },
      });
      if (!this.mail.isEnabled('PASSWORD_RESET')) return;
      await tx.emailOutbox.create({
        data: {
          template: 'PASSWORD_RESET',
          toEmail: email,
          toName: `${user.firstName} ${user.lastName}`,
          subject: 'Restablece tu contraseña',
          payload: {
            firstName: user.firstName,
            resetUrl: resetUrl.toString(),
            expiresInMinutes: AUTH_POLICY.passwordResetTtlMinutes,
          },
          idempotencyKey: `password-reset:${row.id}`,
          relatedEntity: 'user',
          relatedId: user.id,
        },
      });
    });
    this.mail.kick();
  }

  /** Consumes a reset token: new password, account unlocked, every session revoked. */
  async reset(input: ResetPasswordInput, meta: RequestMeta): Promise<void> {
    const now = new Date();
    const record = await this.prisma.client.passwordResetToken.findUnique({
      where: { tokenHash: sha256(input.token) },
      select: {
        id: true,
        usedAt: true,
        expiresAt: true,
        user: { select: { id: true, role: true, status: true, deletedAt: true } },
      },
    });
    const valid =
      record &&
      !record.usedAt &&
      record.expiresAt > now &&
      record.user.status === 'ACTIVE' &&
      !record.user.deletedAt;
    if (!valid) throw invalidResetToken();
    const { user } = record;

    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.prisma.client.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw invalidResetToken(); // used concurrently
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
      });
      const revoked = await this.sessions.revokeAllForUser(tx, user.id);
      await this.audit.record(
        tx,
        { userId: user.id, role: user.role },
        {
          action: 'PASSWORD_RESET',
          entity: 'user',
          entityId: user.id,
          after: { sessionsRevoked: revoked },
        },
        meta,
      );
    });
  }
}

function invalidResetToken(): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, 'INVALID_RESET_TOKEN', {
    detail: 'The reset link is invalid or has expired.',
  });
}
