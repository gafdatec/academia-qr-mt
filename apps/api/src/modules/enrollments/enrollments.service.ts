import { Prisma } from '@alq/database';
import {
  addDaysIso,
  type EnrollmentCreateData,
  type EnrollmentDto,
  type EnrollmentListQuery,
  limaToday,
  MAX_ANCHOR_DAYS,
  MAX_START_DAYS_AHEAD,
  type Page,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DebtService } from '../attendance/debt.service.js';
import { AuditService } from '../audit/audit.service.js';
import { billingHorizon, issuePeriods, lockBilling, settle } from '../billing/billing.db.js';
import { countOpenEnrollments, lockGroup, OPEN_STATUSES } from '../groups/catalog.db.js';
import { assertActiveSite, lockStudent } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import {
  checkPlanAndDiscount,
  enrollmentNotFound,
  groupNotActive,
  siteMismatch,
  studentNotActive,
} from './enrollment-rules.js';
import {
  ENROLLMENT_SELECT,
  enrollmentSnapshot,
  isOutOfCategory,
  readEnrollment,
  toEnrollmentDto,
} from './enrollments.mapper.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const alreadyEnrolled = () =>
  new AppException(HttpStatus.CONFLICT, 'ENROLLMENT_ALREADY_EXISTS', {
    detail: 'The student already has an open enrollment in this group.',
  });

/**
 * Enrollments = a student in a group of the SAME site, with an optional fee plan and discount.
 * Staff in site scope only. Creating one locks the student row first (FOR UPDATE, B6 triage
 * T01: serializes with deleting/moving/withdrawing the student), then the group (capacity) and
 * the plan (FOR SHARE). Plan/discount/pause/end → EnrollmentChangesService.
 */
@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly debts: DebtService,
  ) {}

  async list(ctx: AccessContext, query: EnrollmentListQuery): Promise<Page<EnrollmentDto>> {
    const status =
      query.status === 'ALL' ? undefined : query.status === 'OPEN' ? OPEN_STATUSES : query.status;
    const where: Prisma.EnrollmentWhereInput = {
      AND: [
        { group: scopeWhere(ctx) },
        query.studentId ? { studentId: query.studentId } : {},
        query.groupId ? { groupId: query.groupId } : {},
      ],
      status,
    };
    const [total, rows] = await this.prisma.client.$transaction([
      this.prisma.client.enrollment.count({ where }),
      this.prisma.client.enrollment.findMany({
        where,
        orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: ENROLLMENT_SELECT,
      }),
    ]);
    return {
      items: rows.map(toEnrollmentDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async findOne(ctx: AccessContext, id: string): Promise<EnrollmentDto> {
    const row = await this.prisma.client.enrollment.findFirst({
      where: { AND: [{ id }, { group: scopeWhere(ctx) }] },
      select: ENROLLMENT_SELECT,
    });
    if (!row) throw enrollmentNotFound();
    return toEnrollmentDto(row);
  }

  async create(
    ctx: AccessContext,
    input: EnrollmentCreateData,
    meta: RequestMeta,
  ): Promise<EnrollmentDto> {
    try {
      const out = await this.prisma.client.$transaction(async (tx) => {
        // Lock order everywhere: student → group → fee plan.
        await lockStudent(tx, ctx, input.studentId);
        const student = await tx.student.findUniqueOrThrow({
          where: { id: input.studentId },
          select: { siteId: true, status: true, birthDate: true, enrollmentDate: true },
        });
        if (student.status !== 'ACTIVE') throw studentNotActive();
        const group = await lockGroup(tx, ctx, input.groupId);
        if (group.siteId !== student.siteId) throw siteMismatch('group');
        await assertActiveSite(tx, group.siteId);
        if (group.status !== 'ACTIVE') throw groupNotActive();

        const existing = await tx.enrollment.count({
          where: { studentId: input.studentId, groupId: input.groupId, status: OPEN_STATUSES },
        });
        if (existing > 0) throw alreadyEnrolled();
        const open = await countOpenEnrollments(tx, { groupId: group.id });
        if (group.capacity != null && open >= group.capacity) {
          throw new AppException(HttpStatus.CONFLICT, 'GROUP_FULL', {
            detail: 'The group has no free places.',
            extensions: { capacity: group.capacity, openEnrollments: open },
          });
        }
        const outOfCategory = isOutOfCategory(student.birthDate, group);
        if (outOfCategory && !input.allowOutOfCategory) {
          throw new AppException(HttpStatus.CONFLICT, 'STUDENT_OUT_OF_CATEGORY', {
            detail: "The student's birth year is outside the group's category.",
            extensions: {
              birthYear: student.birthDate.getUTCFullYear(),
              minBirthYear: group.minBirthYear,
              maxBirthYear: group.maxBirthYear,
            },
          });
        }
        await checkPlanAndDiscount(tx, ctx, {
          siteId: group.siteId,
          feePlanId: input.feePlanId ?? null,
          newlyChosen: true,
          discountAmount: input.discountAmount,
          discountPercent: input.discountPercent,
          discountReason: input.discountReason ?? null,
        });
        const today = limaToday();
        const startDate = startDateOf(input.startDate, fromDbDate(student.enrollmentDate));
        const anchor = anchorOf(input.billingAnchorDate, startDate, today);

        const created = await tx.enrollment.create({
          data: {
            studentId: input.studentId,
            groupId: input.groupId,
            feePlanId: input.feePlanId ?? null,
            discountAmount: input.discountAmount,
            discountPercent: input.discountPercent,
            discountReason: input.discountReason ?? null,
            startDate: toDbDate(startDate),
            billingAnchorDate: toDbDate(anchor),
          },
          select: { id: true },
        });
        // B10: the first monthly charge(s) are issued with the enrollment (paid on sign-up).
        await lockBilling(tx, input.studentId);
        const site = await tx.site.findUniqueOrThrow({
          where: { id: group.siteId },
          select: { dueSoonReminderDays: true },
        });
        const issued = await issuePeriods(tx, created.id, {
          until: billingHorizon(today, site.dueSoonReminderDays),
        });
        if (issued.length > 0) await settle(tx, input.studentId);
        const row = await readEnrollment(tx, created.id);
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'CREATE',
            entity: 'enrollment',
            entityId: created.id,
            siteId: group.siteId,
            after: { ...enrollmentSnapshot(row), ...(outOfCategory ? { outOfCategory } : {}) },
          },
          meta,
        );
        return toEnrollmentDto(row);
      });
      await this.debts.invalidate(input.studentId);
      return out;
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyEnrolled();
      throw error;
    }
  }
}

/**
 * Start date: given, else today (Lima) — or the student's enrollment date when that is still
 * ahead. Never before the student's enrollment date, at most 60 days ahead.
 */
function startDateOf(requested: string | undefined, studentEnrollmentDate: string): string {
  const today = limaToday();
  const start = requested ?? (today < studentEnrollmentDate ? studentEnrollmentDate : today);
  if (start < studentEnrollmentDate) {
    throw invalidField('startDate', "must not be before the student's enrollment date");
  }
  if (start > addDaysIso(today, MAX_START_DAYS_AHEAD)) {
    throw invalidField('startDate', `must be at most ${MAX_START_DAYS_AHEAD} days ahead`);
  }
  return start;
}

/** Billing anchor (B10): given (migrated students) or the start date; never before it. */
function anchorOf(requested: string | undefined, startDate: string, today: string): string {
  const anchor = requested ?? startDate;
  if (anchor < startDate) {
    throw invalidField('billingAnchorDate', 'must not be before the start date');
  }
  if (anchor > addDaysIso(today, MAX_ANCHOR_DAYS)) {
    throw invalidField('billingAnchorDate', `must be at most ${MAX_ANCHOR_DAYS} days ahead`);
  }
  return anchor;
}
