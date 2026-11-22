import { Prisma } from '@alq/database';
import {
  isValidDocument,
  limaToday,
  type Page,
  type StudentCreateData,
  type StudentDto,
  type StudentListQuery,
  type StudentSummaryDto,
  type StudentUpdateData,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, assertSiteAccess, isStaff } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import {
  assertActiveSite,
  assertLoginFree,
  guardianExists,
  lockStudent,
  resolveGuardian,
  studentNotFound,
  type Tx,
} from '../people/people.db.js';
import { auditDiff, maskSnapshot, toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere, withDeleted } from '../people/people-scope.js';
import { PlanLimitService } from '../subscription/plan-limit.service.js';
import {
  STUDENT_SELECT,
  STUDENT_SUMMARY_SELECT,
  type StudentRow,
  studentSnapshot,
  toStudentDto,
  toStudentSummary,
} from './students.mapper.js';
import {
  assertNoActiveEnrollments,
  invalidField,
  studentExists,
  targetSiteOf,
} from './students.rules.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Students: staff in site scope manage them; guardians see their children; a student sees
 * themselves. Out-of-scope ids answer 404. Writes are audited in their transaction.
 * Delete/restore → StudentLifecycleService; links → StudentGuardiansService; photo →
 * StudentPhotoService.
 */
/**
 * F15 filter "Uniforme pendiente": a UNIFORM charge still in force without a live delivery
 * (the rule of `UniformsService.forStudent`, status PENDING).
 */
const UNIFORM_PENDING_WHERE: Prisma.StudentWhereInput = {
  charges: {
    some: {
      concept: 'UNIFORM',
      status: { in: ['PENDING', 'PARTIALLY_PAID', 'PAID'] },
      uniformDeliveries: { none: { revokedAt: null } },
    },
  },
};

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly limit: PlanLimitService,
  ) {}

  async list(ctx: AccessContext, query: StudentListQuery): Promise<Page<StudentSummaryDto>> {
    const q = query.q;
    const where: Prisma.StudentWhereInput = {
      AND: [
        studentVisibleWhere(ctx),
        withDeleted(ctx, query.includeDeleted) ? {} : { deletedAt: null },
        query.guardianId ? { guardians: { some: { guardianId: query.guardianId } } } : {},
        query.uniform === 'pending' ? UNIFORM_PENDING_WHERE : {},
        q
          ? {
              OR: [
                { firstName: { contains: q, mode: 'insensitive' } },
                { lastName: { contains: q, mode: 'insensitive' } },
                { documentNumber: { contains: q.toUpperCase() } },
              ],
            }
          : {},
      ],
      status: query.status,
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.student.count({ where }),
      this.prisma.client.student.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: STUDENT_SUMMARY_SELECT,
      }),
    ]);
    return { items: rows.map(toStudentSummary), page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(ctx: AccessContext, id: string): Promise<StudentDto> {
    const row = await this.prisma.client.student.findFirst({
      where: {
        AND: [{ id }, studentVisibleWhere(ctx)],
        ...(ctx.role === 'SYSTEM_ADMIN' ? {} : { deletedAt: null }),
      },
      select: STUDENT_SELECT,
    });
    if (!row) throw studentNotFound();
    return toStudentDto(row, isStaff(ctx) ? 'staff' : 'family');
  }

  /** Student + guardian links (+ new guardians) in one transaction. */
  async create(
    ctx: AccessContext,
    input: StudentCreateData,
    meta: RequestMeta,
  ): Promise<StudentDto> {
    const siteId = targetSiteOf(ctx, input.siteId);
    assertSiteAccess(ctx, siteId);
    const enrollmentDate = input.enrollmentDate ?? limaToday();
    if (input.birthDate >= enrollmentDate) {
      throw invalidField('birthDate', 'must be before the enrollment date');
    }
    let stage = 'student';
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await assertActiveSite(tx, siteId);
        await this.limit.assertRoom(tx, 1); // B17: student limit of the plan
        const taken = await tx.student.findFirst({
          where: { documentType: input.documentType, documentNumber: input.documentNumber },
          select: { id: true },
        });
        if (taken) throw studentExists();
        const student = await tx.student.create({
          data: {
            siteId,
            firstName: input.firstName,
            lastName: input.lastName,
            documentType: input.documentType,
            documentNumber: input.documentNumber,
            birthDate: toDbDate(input.birthDate),
            enrollmentDate: toDbDate(enrollmentDate),
            notes: input.notes ?? null,
          },
          select: { id: true },
        });
        const now = new Date();
        const primary = Math.max(
          0,
          input.guardians.findIndex((g) => g.isPrimary),
        );
        for (const [i, g] of input.guardians.entries()) {
          stage = `guardians.${i}`;
          const guardian = await resolveGuardian(tx, g, stage, now);
          await tx.studentGuardian.create({
            data: {
              studentId: student.id,
              guardianId: guardian.id,
              relationship: g.relationship,
              isPrimary: i === primary,
              receivesNotifications: g.receivesNotifications,
            },
          });
          if (guardian.created) {
            await this.record(tx, ctx, meta, {
              action: 'CREATE',
              entity: 'guardian',
              entityId: guardian.id,
              siteId,
              after: {
                createdWithStudent: student.id,
                dataConsent: true,
                imageConsent: g.mode === 'new' && g.guardian.imageConsent,
              },
            });
          }
        }
        const row = await this.read(tx, student.id);
        await this.record(tx, ctx, meta, {
          action: 'CREATE',
          entity: 'student',
          entityId: student.id,
          siteId,
          after: {
            ...maskSnapshot(studentSnapshot(row)),
            guardians: row.guardians.map((l) => ({
              guardianId: l.guardian.id,
              relationship: l.relationship,
              isPrimary: l.isPrimary,
            })),
          },
        });
        return toStudentDto(row, 'staff');
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw stage === 'student'
          ? studentExists()
          : guardianExists(`${stage}.guardian.documentNumber`);
      }
      throw error;
    }
  }

  async update(
    ctx: AccessContext,
    id: string,
    input: StudentUpdateData,
    meta: RequestMeta,
  ): Promise<StudentDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await lockStudent(tx, ctx, id);
        const before = await this.read(tx, id);
        const next = {
          documentType: input.documentType ?? before.documentType,
          documentNumber: input.documentNumber ?? before.documentNumber,
          birthDate: input.birthDate ?? before.birthDate.toISOString().slice(0, 10),
          enrollmentDate: input.enrollmentDate ?? before.enrollmentDate.toISOString().slice(0, 10),
        };
        if (!isValidDocument(next.documentType, next.documentNumber)) {
          throw invalidField('documentNumber', 'does not match the document type (DNI = 8 digits)');
        }
        if (next.birthDate >= next.enrollmentDate) {
          throw invalidField('birthDate', 'must be before the enrollment date');
        }
        if (input.status === 'WITHDRAWN' && before.status !== 'WITHDRAWN') {
          await assertNoActiveEnrollments(tx, id);
        } else if (input.status && before.status === 'WITHDRAWN') {
          await this.limit.assertRoom(tx, 1); // B17: reactivating counts for the plan again
        }
        if (input.siteId && input.siteId !== before.site.id) {
          assertSiteAccess(ctx, input.siteId);
          await assertActiveSite(tx, input.siteId);
          await assertNoActiveEnrollments(tx, id);
        }
        await tx.student.update({
          where: { id },
          data: {
            siteId: input.siteId,
            firstName: input.firstName,
            lastName: input.lastName,
            documentType: input.documentType,
            documentNumber: input.documentNumber,
            birthDate: input.birthDate ? toDbDate(input.birthDate) : undefined,
            enrollmentDate: input.enrollmentDate ? toDbDate(input.enrollmentDate) : undefined,
            status: input.status,
            notes: input.notes,
          },
        });
        const after = await this.read(tx, id);
        const diff = auditDiff(studentSnapshot(before), studentSnapshot(after));
        if (Object.keys(diff.after).length === 0) return toStudentDto(after, 'staff');
        await this.syncAccount(tx, after);
        await this.record(tx, ctx, meta, {
          action: 'UPDATE',
          entity: 'student',
          entityId: id,
          siteId: after.site.id,
          before: diff.before,
          after: diff.after,
        });
        return toStudentDto(after.user ? await this.read(tx, id) : after, 'staff');
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw studentExists();
      throw error;
    }
  }

  private read(tx: Tx, id: string): Promise<StudentRow> {
    return tx.student.findUniqueOrThrow({ where: { id }, select: STUDENT_SELECT });
  }

  /** Keeps the portal account in step with the person (login = document number). */
  private async syncAccount(tx: Tx, row: StudentRow): Promise<void> {
    if (!row.user) return;
    const username = row.documentNumber.toLowerCase();
    if (username !== row.user.username) await assertLoginFree(tx, username, row.user.id);
    await tx.user.update({
      where: { id: row.user.id },
      data: { username, firstName: row.firstName, lastName: row.lastName },
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}
