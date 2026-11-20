import { limaClock, type StudentScheduleDto } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { FEE_PLAN_REF_SELECT, toFeePlanRef } from '../fee-plans/fee-plans.mapper.js';
import { OPEN_STATUSES } from '../groups/catalog.db.js';
import { SCHEDULE_ORDER, SCHEDULE_SELECT, toScheduleDto } from '../groups/groups.mapper.js';
import { studentNotFound } from '../people/people.db.js';
import { fromDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { currentLeave, LIVE_LEAVES } from './enrollments.mapper.js';

/**
 * Weekly schedule of a student (their open enrollments). Staff in scope, the student's
 * guardians and the student themselves; fee data is hidden from the student role (the
 * `billing` resource is not theirs).
 */
@Injectable()
export class StudentScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async get(ctx: AccessContext, studentId: string): Promise<StudentScheduleDto> {
    const student = await this.prisma.client.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true },
    });
    if (!student) throw studentNotFound();
    const showFees = ctx.role !== 'STUDENT';
    const today = limaClock(this.clock.now()).date;
    const rows = await this.prisma.client.enrollment.findMany({
      where: { studentId, status: OPEN_STATUSES, group: { deletedAt: null } },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        status: true,
        startDate: true,
        discountAmount: true,
        discountPercent: true,
        group: {
          select: {
            id: true,
            name: true,
            category: true,
            coachName: true,
            schedules: { orderBy: SCHEDULE_ORDER, select: SCHEDULE_SELECT },
          },
        },
        feePlan: { select: FEE_PLAN_REF_SELECT },
        leaves: LIVE_LEAVES,
      },
    });
    return {
      studentId,
      items: rows.map((r) => {
        const { schedules, ...group } = r.group;
        return {
          enrollmentId: r.id,
          status: r.status,
          startDate: fromDbDate(r.startDate),
          group,
          schedules: schedules.map(toScheduleDto),
          feePlan: showFees && r.feePlan ? toFeePlanRef(r.feePlan) : null,
          discountAmount: showFees ? r.discountAmount.toFixed(2) : null,
          discountPercent: showFees ? r.discountPercent : null,
          leave: currentLeave(r.leaves, today),
        };
      }),
    };
  }
}
