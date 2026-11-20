import { Prisma } from '@alq/database';
import {
  type GuardianDto,
  type GuardianSelfUpdateData,
  type GuardianUpdateData,
  isValidDocument,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import {
  assertLoginFree,
  dropPhotosWithoutConsent,
  guardianExists,
  lockGuardian,
  type Tx,
} from '../people/people.db.js';
import { auditDiff } from '../people/people.mapper.js';
import { assertStaffCaller, childVisibleWhere, ownGuardianId } from '../people/people-scope.js';
import {
  type GuardianRow,
  guardianSelect,
  guardianSnapshot,
  toGuardianDto,
} from './guardians.mapper.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Guardian profile changes: staff in scope (`PATCH /guardians/:id`) or the guardian
 * themselves (`PATCH /guardians/me`, contact data and image consent only). Withdrawing the
 * image consent removes the photos of children left without any consent (Ley 29733).
 */
@Injectable()
export class GuardianProfileService {
  private readonly logger = new Logger(GuardianProfileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async update(
    ctx: AccessContext,
    id: string,
    input: GuardianUpdateData,
    meta: RequestMeta,
  ): Promise<GuardianDto> {
    assertStaffCaller(ctx);
    return this.applyUpdate(ctx, id, input, meta, 'staff');
  }

  async updateSelf(
    ctx: AccessContext,
    input: GuardianSelfUpdateData,
    meta: RequestMeta,
  ): Promise<GuardianDto> {
    return this.applyUpdate(ctx, ownGuardianId(ctx), input, meta, 'self');
  }

  private async applyUpdate(
    ctx: AccessContext,
    id: string,
    input: GuardianUpdateData,
    meta: RequestMeta,
    view: 'staff' | 'self',
  ): Promise<GuardianDto> {
    const select = guardianSelect(childVisibleWhere(ctx));
    let dropped: { key: string }[] = [];
    try {
      const dto = await this.prisma.client.$transaction(async (tx) => {
        await lockGuardian(tx, ctx, id);
        const before = await tx.guardian.findUniqueOrThrow({ where: { id }, select });
        const docType = input.documentType ?? before.documentType;
        const docNumber = input.documentNumber ?? before.documentNumber;
        if (!isValidDocument(docType, docNumber)) {
          throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
            detail: 'The request contains invalid fields.',
            errors: [{ path: 'documentNumber', message: 'does not match the document type' }],
          });
        }
        const now = new Date();
        const { dataConsent, imageConsent, ...fields } = input;
        await tx.guardian.update({
          where: { id },
          data: {
            ...fields,
            ...(dataConsent && !before.dataConsentAt ? { dataConsentAt: now } : {}),
            ...(imageConsent === true && !before.imageConsentAt ? { imageConsentAt: now } : {}),
            ...(imageConsent === false ? { imageConsentAt: null } : {}),
          },
        });
        let after = await tx.guardian.findUniqueOrThrow({ where: { id }, select });
        const diff = auditDiff(guardianSnapshot(before), guardianSnapshot(after));
        if (Object.keys(diff.after).length === 0) return toGuardianDto(after, view);
        if (await this.syncAccount(tx, after)) {
          after = await tx.guardian.findUniqueOrThrow({ where: { id }, select });
        }
        if (before.imageConsentAt && !after.imageConsentAt) {
          dropped = await this.dropChildrenPhotos(tx, ctx, meta, id);
        }
        await this.record(tx, ctx, meta, {
          action: 'UPDATE',
          entity: 'guardian',
          entityId: id,
          before: diff.before,
          after: { ...diff.after, ...(view === 'self' ? { by: 'guardian' } : {}) },
        });
        return toGuardianDto(after, view);
      });
      await this.removeQuietly(dropped.map((d) => d.key));
      return dto;
    } catch (error) {
      if (isUniqueViolation(error)) throw guardianExists('documentNumber');
      throw error;
    }
  }

  /** Image consent withdrawn: children left without any consent lose their photo. */
  private async dropChildrenPhotos(tx: Tx, ctx: AccessContext, meta: RequestMeta, id: string) {
    const links = await tx.studentGuardian.findMany({
      where: { guardianId: id },
      select: { studentId: true },
    });
    const dropped = await dropPhotosWithoutConsent(
      tx,
      links.map((l) => l.studentId),
    );
    for (const d of dropped) {
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'student',
        entityId: d.studentId,
        siteId: d.siteId,
        before: { photo: 'set' },
        after: { photo: null, reason: 'image consent withdrawn', guardianId: id },
      });
    }
    return dropped;
  }

  /** Keeps the portal account in step (guardians log in with their email). */
  private async syncAccount(tx: Tx, row: GuardianRow): Promise<boolean> {
    if (!row.user) return false;
    if (row.email !== row.user.username) await assertLoginFree(tx, row.email, row.user.id);
    await tx.user.update({
      where: { id: row.user.id },
      data: {
        username: row.email,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
      },
    });
    return true;
  }

  private async removeQuietly(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.storage.remove(keys);
    } catch {
      this.logger.warn(`could not delete ${keys.length} photo object(s)`);
    }
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
