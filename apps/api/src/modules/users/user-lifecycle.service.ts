import type { Prisma } from '@alq/database';
import type { TemporaryPasswordResponse, UserDto } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { PasswordHasher } from '../auth/password-hasher.js';
import { generateTemporaryPassword } from './temporary-password.js';
import {
  assertKeepsASystemAdmin,
  assertNotSelf,
  assertStaff,
  removesActiveSystemAdmin,
} from './user-rules.js';
import {
  countActiveSystemAdmins,
  lockSystemAdmins,
  lockUser,
  revokeSessions,
  userNotFound,
} from './users.db.js';
import { toUserDto, USER_SELECT } from './users.mapper.js';

type Tx = Prisma.TransactionClient;

/** Delete / restore / reset password / unlock. SYSTEM_ADMIN only; audited in the same tx. */
@Injectable()
export class UserLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hasher: PasswordHasher,
  ) {}

  /** Soft delete: sessions and offline devices are revoked at once. Staff accounts only. */
  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    assertNotSelf(id, ctx.userId);
    await this.prisma.client.$transaction(async (tx) => {
      await lockSystemAdmins(tx);
      const target = await lockUser(tx, id);
      if (target.deletedAt) throw userNotFound();
      assertStaff(target.role);
      if (removesActiveSystemAdmin(target, { ...target, deleted: true })) {
        assertKeepsASystemAdmin(await countActiveSystemAdmins(tx));
      }
      const now = new Date();
      await tx.user.update({ where: { id }, data: { deletedAt: now, status: 'INACTIVE' } });
      const sessionsRevoked = await revokeSessions(tx, id, now);
      const devices = await tx.device.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.record(tx, ctx, meta, {
        action: 'DELETE',
        entity: 'user',
        entityId: id,
        before: { status: target.status, deletedAt: null },
        after: {
          status: 'INACTIVE',
          deletedAt: now.toISOString(),
          sessionsRevoked,
          devicesRevoked: devices.count,
        },
      });
    });
  }

  /** Back to ACTIVE with mustChangePassword; the admin then issues a temporary password. */
  async restore(ctx: AccessContext, id: string, meta: RequestMeta): Promise<UserDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const target = await lockUser(tx, id);
      if (!target.deletedAt) throw userNotFound();
      assertStaff(target.role);
      const row = await tx.user.update({
        where: { id },
        data: { deletedAt: null, status: 'ACTIVE', mustChangePassword: true },
        select: USER_SELECT,
      });
      await this.record(tx, ctx, meta, {
        action: 'RESTORE',
        entity: 'user',
        entityId: id,
        before: { status: target.status, deletedAt: target.deletedAt.toISOString() },
        after: { status: 'ACTIVE', deletedAt: null, mustChangePassword: true },
      });
      return toUserDto(row);
    });
  }

  /**
   * New one-time password for any role (also guardians/students). Unlocks the account, revokes
   * every session and burns pending reset links. The password is never stored or audited.
   */
  async resetPassword(
    ctx: AccessContext,
    id: string,
    meta: RequestMeta,
  ): Promise<TemporaryPasswordResponse> {
    assertNotSelf(id, ctx.userId);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.hasher.hash(temporaryPassword);
    await this.prisma.client.$transaction(async (tx) => {
      const target = await lockUser(tx, id);
      if (target.deletedAt) throw userNotFound();
      const now = new Date();
      await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
      });
      const sessionsRevoked = await revokeSessions(tx, id, now);
      const tokens = await tx.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: now },
      });
      await this.record(tx, ctx, meta, {
        action: 'PASSWORD_RESET',
        entity: 'user',
        entityId: id,
        after: {
          by: 'admin',
          mustChangePassword: true,
          sessionsRevoked,
          resetLinksInvalidated: tokens.count,
        },
      });
    });
    return { temporaryPassword };
  }

  /** Clears the failed-login lock (B4: 5 failures → 15 min). */
  async unlock(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await lockUser(tx, id);
      const target = await tx.user.findUniqueOrThrow({
        where: { id },
        select: { deletedAt: true, status: true, failedLoginCount: true, lockedUntil: true },
      });
      if (target.deletedAt) throw userNotFound();
      await tx.user.update({
        where: { id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          ...(target.status === 'LOCKED' ? { status: 'ACTIVE' } : {}),
        },
      });
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'user',
        entityId: id,
        before: {
          failedLoginCount: target.failedLoginCount,
          lockedUntil: target.lockedUntil?.toISOString() ?? null,
        },
        after: { failedLoginCount: 0, lockedUntil: null, unlocked: true },
      });
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
