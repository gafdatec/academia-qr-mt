import type { StudentDto } from '@alq/shared';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import { deactivateAccount, lockStudent, personAnonymized, type Tx } from '../people/people.db.js';
import { assertSystemAdmin } from '../people/people-scope.js';
import { PlanLimitService } from '../subscription/plan-limit.service.js';
import { DeletedPhotoPurger } from './deleted-photo-purger.js';
import { STUDENT_SELECT, toStudentDto } from './students.mapper.js';
import { assertNoActiveEnrollments } from './students.rules.js';

/** Soft delete and restore of students; audited in the same transaction. */
@Injectable()
export class StudentLifecycleService {
  private readonly logger = new Logger(StudentLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly photos: DeletedPhotoPurger,
    private readonly limit: PlanLimitService,
  ) {}

  /**
   * Soft delete; the portal account is switched off and its sessions revoked. B16: the photo
   * is removed from the bucket after the commit (best effort; maintenance retries).
   */
  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, id);
      await assertNoActiveEnrollments(tx, id);
      const row = await tx.student.findUniqueOrThrow({
        where: { id },
        select: { siteId: true, userId: true, photoPath: true },
      });
      const now = new Date();
      await tx.student.update({ where: { id }, data: { deletedAt: now } });
      const account = await deactivateAccount(tx, row.userId, now);
      await this.record(tx, ctx, meta, {
        action: 'DELETE',
        entity: 'student',
        entityId: id,
        siteId: row.siteId,
        before: { deletedAt: null },
        after: {
          deletedAt: now.toISOString(),
          ...account,
          ...(row.photoPath ? { photo: 'scheduled for removal' } : {}),
        },
      });
    });
    // The delete is committed: never answer 500 for it; maintenance retries the photo.
    try {
      await this.photos.purge([id]);
    } catch {
      this.logger.warn('could not remove the photo of a deleted student');
    }
  }

  /** SYSTEM_ADMIN only. The portal account stays INACTIVE until staff switch it on. */
  async restore(ctx: AccessContext, id: string, meta: RequestMeta): Promise<StudentDto> {
    assertSystemAdmin(ctx);
    return this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, id, 'deleted');
      const current = await tx.student.findUniqueOrThrow({
        where: { id },
        select: {
          siteId: true,
          status: true,
          deletedAt: true,
          anonymizedAt: true,
          site: { select: { deletedAt: true } },
        },
      });
      if (current.anonymizedAt) throw personAnonymized();
      if (current.site.deletedAt) {
        throw new AppException(HttpStatus.CONFLICT, 'SITE_NOT_ACTIVE', {
          detail: 'Restore the site of this student first.',
        });
      }
      // B17: a restored ACTIVE/SUSPENDED student counts for the plan again.
      if (current.status !== 'WITHDRAWN') await this.limit.assertRoom(tx, 1);
      await tx.student.update({ where: { id }, data: { deletedAt: null } });
      await this.record(tx, ctx, meta, {
        action: 'RESTORE',
        entity: 'student',
        entityId: id,
        siteId: current.siteId,
        before: { deletedAt: current.deletedAt?.toISOString() ?? null },
        after: { deletedAt: null },
      });
      const row = await tx.student.findUniqueOrThrow({ where: { id }, select: STUDENT_SELECT });
      return toStudentDto(row, 'staff');
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
