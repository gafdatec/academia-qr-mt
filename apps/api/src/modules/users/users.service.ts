import { Prisma } from '@alq/database';
import type {
  Page,
  UserCreateData,
  UserCreatedResponse,
  UserDto,
  UserListQuery,
  UserUpdateData,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordHasher } from '../auth/password-hasher.js';
import { generateTemporaryPassword } from './temporary-password.js';
import {
  assertEditableKeys,
  assertKeepsASystemAdmin,
  isStaffRole,
  removesActiveSystemAdmin,
  resolveSiteIds,
  sameIds,
} from './user-rules.js';
import {
  assertUsableSites,
  countActiveSystemAdmins,
  lockSystemAdmins,
  lockUser,
  revokeSessions,
  userNotFound,
} from './users.db.js';
import { diffUser, toUserDto, USER_SELECT, userSnapshot } from './users.mapper.js';

function alreadyExists(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'USER_ALREADY_EXISTS', {
    detail: 'A user with this email already exists.',
    errors: [{ path: 'email', message: 'is already registered' }],
  });
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Staff user management (SYSTEM_ADMIN only, via the permission matrix): list, read, create and
 * update. Lifecycle actions (delete, restore, reset password, unlock) are in
 * {@link UserLifecycleService}. Every write is audited in its transaction.
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hasher: PasswordHasher,
  ) {}

  async list(query: UserListQuery): Promise<Page<UserDto>> {
    const q = query.q;
    const where: Prisma.UserWhereInput = {
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      role: query.role,
      status: query.status,
      siteAssignments: query.siteId ? { some: { siteId: query.siteId } } : undefined,
      OR: q
        ? [
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { username: { contains: q, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.user.count({ where }),
      this.prisma.client.user.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: USER_SELECT,
      }),
    ]);
    return { items: rows.map(toUserDto), page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(id: string): Promise<UserDto> {
    const row = await this.prisma.client.user.findUnique({ where: { id }, select: USER_SELECT });
    if (!row) throw userNotFound();
    return toUserDto(row);
  }

  /** Creates a staff account with a one-time temporary password (must change it at login). */
  async create(
    ctx: AccessContext,
    input: UserCreateData,
    meta: RequestMeta,
  ): Promise<UserCreatedResponse> {
    // Soft-deleted users keep their email/username: restore them instead of re-creating.
    const taken = await this.prisma.client.user.findFirst({
      where: { OR: [{ username: input.email }, { email: input.email }] },
      select: { id: true },
    });
    if (taken) throw alreadyExists();

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.hasher.hash(temporaryPassword);
    try {
      const user = await this.prisma.client.$transaction(async (tx) => {
        await assertUsableSites(tx, input.siteIds);
        const row = await tx.user.create({
          data: {
            username: input.email,
            email: input.email,
            passwordHash,
            role: input.role,
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone ?? null,
            mustChangePassword: true,
            siteAssignments: { create: input.siteIds.map((siteId) => ({ siteId })) },
          },
          select: USER_SELECT,
        });
        const dto = toUserDto(row);
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          { action: 'CREATE', entity: 'user', entityId: dto.id, after: userSnapshot(dto) },
          meta,
        );
        return dto;
      });
      return { user, temporaryPassword };
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyExists();
      throw error;
    }
  }

  /**
   * Partial update. Role, deactivation or site changes revoke the user's sessions in the same
   * transaction (the next request of that user answers 401).
   */
  async update(
    ctx: AccessContext,
    id: string,
    input: UserUpdateData,
    meta: RequestMeta,
  ): Promise<UserDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        if (input.role !== undefined || input.status !== undefined) await lockSystemAdmins(tx);
        const target = await lockUser(tx, id);
        if (target.deletedAt) throw userNotFound();
        assertEditableKeys(target, ctx.userId, Object.keys(input));

        const before = toUserDto(target);
        const nextRole = input.role ?? target.role;
        const nextStatus = input.status ?? target.status;
        const currentSites = before.sites.map((s) => s.id);
        const nextSites = isStaffRole(nextRole)
          ? resolveSiteIds(nextRole, currentSites, input.siteIds)
          : currentSites;
        const sitesChanged = !sameIds(currentSites, nextSites);
        if (sitesChanged) await assertUsableSites(tx, nextSites);

        if (
          removesActiveSystemAdmin(target, { role: nextRole, status: nextStatus, deleted: false })
        ) {
          assertKeepsASystemAdmin(await countActiveSystemAdmins(tx));
        }

        const data: Prisma.UserUpdateInput = {
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          email: input.email,
          username: input.email, // staff log in with their email
          role: input.role,
          status: input.status,
        };
        await tx.user.update({ where: { id }, data });
        if (sitesChanged || nextRole !== target.role) {
          // Assignments to deleted sites are kept as history while the user stays SITE_ADMIN.
          await tx.userSite.deleteMany({
            where: {
              userId: id,
              siteId: { notIn: nextSites },
              ...(nextRole === 'SITE_ADMIN' ? { site: { deletedAt: null } } : {}),
            },
          });
          await tx.userSite.createMany({
            data: nextSites.map((siteId) => ({ userId: id, siteId })),
            skipDuplicates: true,
          });
        }

        const after = toUserDto(
          await tx.user.findUniqueOrThrow({ where: { id }, select: USER_SELECT }),
        );
        const diff = diffUser(before, after);
        if (Object.keys(diff.after).length === 0) return after; // no-op: nothing to audit

        const deactivated = target.status === 'ACTIVE' && nextStatus !== 'ACTIVE';
        const revoked =
          nextRole !== target.role || deactivated || sitesChanged
            ? await revokeSessions(tx, id, new Date())
            : 0;
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'UPDATE',
            entity: 'user',
            entityId: id,
            before: diff.before,
            after: { ...diff.after, ...(revoked > 0 ? { sessionsRevoked: revoked } : {}) },
          },
          meta,
        );
        return after;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyExists();
      throw error;
    }
  }
}
