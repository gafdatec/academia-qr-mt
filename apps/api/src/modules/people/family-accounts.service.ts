import type {
  AccountCreatedResponse,
  AccountStatusData,
  PersonAccountDto,
  TemporaryPasswordResponse,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { PasswordHasher } from '../auth/password-hasher.js';
import { generateTemporaryPassword } from '../users/temporary-password.js';
import { revokeSessions } from '../users/users.db.js';
import { assertLoginFree, lockGuardian, lockStudent, type Tx } from './people.db.js';
import { ACCOUNT_SELECT, toAccountDto } from './people.mapper.js';

export type PersonKind = 'student' | 'guardian';

interface Person {
  userId: string | null;
  /** Why an account cannot be created (inactive student, missing consent), if any. */
  blocked: AppException | null;
  siteId: string | null;
  login: string;
  email: string | null;
  firstName: string;
  lastName: string;
}

const accountNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'ACCOUNT_NOT_FOUND', {
    detail: 'This person has no portal account.',
  });

/**
 * Portal accounts of students (login = document number) and guardians (login = email).
 * Managed by staff in scope through the person's routes; `/users` only lists them.
 * Temporary passwords are returned once and never stored, logged or audited.
 */
@Injectable()
export class FamilyAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hasher: PasswordHasher,
  ) {}

  async create(
    ctx: AccessContext,
    kind: PersonKind,
    id: string,
    meta: RequestMeta,
  ): Promise<AccountCreatedResponse> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.hasher.hash(temporaryPassword);
    const account = await this.prisma.client.$transaction(async (tx) => {
      const person = await this.load(tx, ctx, kind, id);
      if (person.userId) {
        throw new AppException(HttpStatus.CONFLICT, 'ACCOUNT_ALREADY_EXISTS', {
          detail: 'This person already has a portal account.',
        });
      }
      if (person.blocked) throw person.blocked;
      await assertLoginFree(tx, person.login);
      const user = await tx.user.create({
        data: {
          username: person.login,
          email: person.email,
          passwordHash,
          role: kind === 'student' ? 'STUDENT' : 'GUARDIAN',
          firstName: person.firstName,
          lastName: person.lastName,
          mustChangePassword: true,
        },
        select: ACCOUNT_SELECT,
      });
      if (kind === 'student') {
        await tx.student.update({ where: { id }, data: { userId: user.id } });
      } else {
        await tx.guardian.update({ where: { id }, data: { userId: user.id } });
      }
      await this.record(tx, ctx, meta, {
        action: 'CREATE',
        entity: 'user',
        entityId: user.id,
        siteId: person.siteId,
        after: { role: kind === 'student' ? 'STUDENT' : 'GUARDIAN', [`${kind}Id`]: id },
      });
      return toAccountDto(user) as PersonAccountDto;
    });
    return { account, temporaryPassword };
  }

  /** New temporary password: unlocks, revokes every session and burns pending reset links. */
  async resetPassword(
    ctx: AccessContext,
    kind: PersonKind,
    id: string,
    meta: RequestMeta,
  ): Promise<TemporaryPasswordResponse> {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.hasher.hash(temporaryPassword);
    await this.prisma.client.$transaction(async (tx) => {
      const person = await this.load(tx, ctx, kind, id);
      const userId = this.requireAccount(person);
      const now = new Date();
      const user = await tx.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
        select: { status: true },
      });
      if (user.status === 'LOCKED') {
        await tx.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } });
      }
      const sessionsRevoked = await revokeSessions(tx, userId, now);
      const tokens = await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });
      await this.record(tx, ctx, meta, {
        action: 'PASSWORD_RESET',
        entity: 'user',
        entityId: userId,
        siteId: person.siteId,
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

  /** ACTIVE / INACTIVE. Switching off revokes every session at once. */
  async setStatus(
    ctx: AccessContext,
    kind: PersonKind,
    id: string,
    input: AccountStatusData,
    meta: RequestMeta,
  ): Promise<PersonAccountDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const person = await this.load(tx, ctx, kind, id);
      const userId = this.requireAccount(person);
      const before = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: ACCOUNT_SELECT,
      });
      if (before.status === input.status) return toAccountDto(before) as PersonAccountDto;
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          status: input.status,
          ...(input.status === 'ACTIVE' ? { failedLoginCount: 0, lockedUntil: null } : {}),
        },
        select: ACCOUNT_SELECT,
      });
      const sessionsRevoked =
        input.status === 'INACTIVE' ? await revokeSessions(tx, userId, new Date()) : 0;
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'user',
        entityId: userId,
        siteId: person.siteId,
        before: { status: before.status },
        after: { status: input.status, ...(sessionsRevoked > 0 ? { sessionsRevoked } : {}) },
      });
      return toAccountDto(user) as PersonAccountDto;
    });
  }

  /** Locks the person (in scope, not deleted) and returns what the account needs. */
  private async load(tx: Tx, ctx: AccessContext, kind: PersonKind, id: string): Promise<Person> {
    if (kind === 'student') {
      await lockStudent(tx, ctx, id);
      const s = await tx.student.findUniqueOrThrow({
        where: { id },
        select: {
          userId: true,
          siteId: true,
          status: true,
          documentNumber: true,
          firstName: true,
          lastName: true,
        },
      });
      const blocked =
        s.status === 'ACTIVE'
          ? null
          : new AppException(HttpStatus.CONFLICT, 'STUDENT_NOT_ACTIVE', {
              detail: 'Only active students can receive a portal account.',
            });
      return { ...s, blocked, login: s.documentNumber.toLowerCase(), email: null };
    }
    await lockGuardian(tx, ctx, id);
    const g = await tx.guardian.findUniqueOrThrow({
      where: { id },
      select: { userId: true, email: true, firstName: true, lastName: true, dataConsentAt: true },
    });
    const blocked = g.dataConsentAt
      ? null
      : new AppException(HttpStatus.CONFLICT, 'CONSENT_REQUIRED', {
          detail: 'Record the data processing consent of the guardian first.',
        });
    return { ...g, blocked, siteId: ctx.activeSiteId, login: g.email };
  }

  private requireAccount(person: Person): string {
    if (!person.userId) throw accountNotFound();
    return person.userId;
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
