import {
  MAX_GUARDIANS_PER_STUDENT,
  type StudentDto,
  type StudentGuardianData,
  type StudentGuardianUpdateData,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import {
  type DroppedPhoto,
  dropPhotosWithoutConsent,
  lockStudent,
  resolveGuardian,
  type Tx,
} from '../people/people.db.js';
import { STUDENT_SELECT, toStudentDto } from './students.mapper.js';

const linkNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Guardian link not found.' });

/** Live links of a student (guardians not deleted), oldest first. */
function liveLinks(tx: Tx, studentId: string) {
  return tx.studentGuardian.findMany({
    where: { studentId, guardian: { deletedAt: null } },
    orderBy: { createdAt: 'asc' },
    select: { guardianId: true, isPrimary: true, relationship: true, receivesNotifications: true },
  });
}

/**
 * Student ↔ guardian links. A student always keeps 1..4 live guardians and exactly one
 * primary (enforced here and by a partial unique index). Unlinking the last guardian with
 * image consent removes the student's photo (Ley 29733).
 */
@Injectable()
export class StudentGuardiansService {
  private readonly logger = new Logger(StudentGuardiansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async link(
    ctx: AccessContext,
    studentId: string,
    input: StudentGuardianData,
    meta: RequestMeta,
  ): Promise<StudentDto> {
    return this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, studentId);
      const links = await liveLinks(tx, studentId);
      if (links.length >= MAX_GUARDIANS_PER_STUDENT) {
        throw new AppException(HttpStatus.CONFLICT, 'GUARDIAN_LIMIT_REACHED', {
          detail: `A student can have at most ${MAX_GUARDIANS_PER_STUDENT} guardians.`,
        });
      }
      const now = new Date();
      const guardian = await resolveGuardian(tx, input, 'guardian', now);
      const existing = await tx.studentGuardian.findUnique({
        where: { studentId_guardianId: { studentId, guardianId: guardian.id } },
        select: { guardianId: true },
      });
      if (existing) {
        throw new AppException(HttpStatus.CONFLICT, 'GUARDIAN_ALREADY_LINKED', {
          detail: 'This guardian is already linked to the student.',
        });
      }
      const isPrimary = input.isPrimary || !links.some((l) => l.isPrimary);
      if (isPrimary) await this.demoteAll(tx, studentId);
      await tx.studentGuardian.create({
        data: {
          studentId,
          guardianId: guardian.id,
          relationship: input.relationship,
          isPrimary,
          receivesNotifications: input.receivesNotifications,
        },
      });
      const siteId = await this.siteOf(tx, studentId);
      if (guardian.created) {
        await this.record(tx, ctx, meta, {
          action: 'CREATE',
          entity: 'guardian',
          entityId: guardian.id,
          siteId,
          after: { createdForStudent: studentId, dataConsent: true },
        });
      }
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'student',
        entityId: studentId,
        siteId,
        after: {
          guardianLinked: { guardianId: guardian.id, relationship: input.relationship, isPrimary },
        },
      });
      return this.read(tx, studentId);
    });
  }

  async updateLink(
    ctx: AccessContext,
    studentId: string,
    guardianId: string,
    input: StudentGuardianUpdateData,
    meta: RequestMeta,
  ): Promise<StudentDto> {
    return this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, studentId);
      const link = (await liveLinks(tx, studentId)).find((l) => l.guardianId === guardianId);
      if (!link) throw linkNotFound();
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const key of ['relationship', 'isPrimary', 'receivesNotifications'] as const) {
        if (input[key] !== undefined && input[key] !== link[key]) {
          before[key] = link[key];
          after[key] = input[key];
        }
      }
      if (Object.keys(after).length === 0) return this.read(tx, studentId);
      if (after.isPrimary) await this.demoteAll(tx, studentId);
      await tx.studentGuardian.update({
        where: { studentId_guardianId: { studentId, guardianId } },
        data: input,
      });
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'student',
        entityId: studentId,
        siteId: await this.siteOf(tx, studentId),
        before: { guardianLink: { guardianId, ...before } },
        after: { guardianLink: { guardianId, ...after } },
      });
      return this.read(tx, studentId);
    });
  }

  /** The last live guardian cannot be removed; a removed primary is replaced by the oldest. */
  async unlink(
    ctx: AccessContext,
    studentId: string,
    guardianId: string,
    meta: RequestMeta,
  ): Promise<void> {
    const dropped = await this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, studentId);
      const links = await liveLinks(tx, studentId);
      const link = links.find((l) => l.guardianId === guardianId);
      if (!link) throw linkNotFound();
      if (links.length === 1) {
        throw new AppException(HttpStatus.CONFLICT, 'STUDENT_NEEDS_GUARDIAN', {
          detail: 'A student must keep at least one guardian.',
        });
      }
      await tx.studentGuardian.delete({
        where: { studentId_guardianId: { studentId, guardianId } },
      });
      const heir = links.find((l) => l.guardianId !== guardianId);
      if (link.isPrimary && heir) {
        await tx.studentGuardian.update({
          where: { studentId_guardianId: { studentId, guardianId: heir.guardianId } },
          data: { isPrimary: true },
        });
      }
      const photos = await dropPhotosWithoutConsent(tx, [studentId]);
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'student',
        entityId: studentId,
        siteId: await this.siteOf(tx, studentId),
        before: { guardianLink: { guardianId, relationship: link.relationship } },
        after: {
          guardianUnlinked: guardianId,
          ...(link.isPrimary && heir ? { newPrimary: heir.guardianId } : {}),
          ...(photos.length > 0 ? { photo: 'removed: no image consent left' } : {}),
        },
      });
      return photos;
    });
    await this.deleteObjects(dropped);
  }

  private async demoteAll(tx: Tx, studentId: string): Promise<void> {
    await tx.studentGuardian.updateMany({
      where: { studentId, isPrimary: true },
      data: { isPrimary: false },
    });
  }

  private async siteOf(tx: Tx, studentId: string): Promise<string> {
    const s = await tx.student.findUniqueOrThrow({
      where: { id: studentId },
      select: { siteId: true },
    });
    return s.siteId;
  }

  private async read(tx: Tx, studentId: string): Promise<StudentDto> {
    const row = await tx.student.findUniqueOrThrow({
      where: { id: studentId },
      select: STUDENT_SELECT,
    });
    return toStudentDto(row, 'staff');
  }

  /** After commit, best effort: a leftover object is private and unreachable without a URL. */
  async deleteObjects(dropped: readonly DroppedPhoto[]): Promise<void> {
    if (dropped.length === 0) return;
    try {
      await this.storage.remove(dropped.map((d) => d.key));
    } catch {
      this.logger.warn(`could not delete ${dropped.length} photo object(s)`);
    }
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
