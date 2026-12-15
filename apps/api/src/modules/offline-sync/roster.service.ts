import type { Prisma } from '@alq/database';
import {
  addDaysIso,
  limaClock,
  type OfflineRosterDto,
  type OfflineRosterQuery,
  ROSTER_CURSOR_OVERLAP_SECONDS,
  type RosterDebtDto,
  type RosterStudentDto,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, requireActiveSite } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DevicesService } from '../devices/devices.service.js';
import { SCHEDULE_ORDER, SCHEDULE_SELECT, toScheduleDto } from '../groups/groups.mapper.js';
import { fromDbDate, iso } from '../people/people.mapper.js';
import { QrVerifier } from '../qr/qr-verifier.js';

const ROSTER_STUDENT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  documentNumber: true,
  status: true,
  qrVersion: true,
  qrRotatedAt: true,
  photoPath: true,
  enrollments: {
    where: { status: { in: ['ACTIVE', 'PAUSED'] } },
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    select: {
      groupId: true,
      status: true,
      startDate: true,
      // B13: live leaves (descanso); finished ones are dropped in the mapper.
      leaves: {
        where: { cancelledAt: null },
        orderBy: { startDate: 'asc' },
        select: { startDate: true, endDate: true },
      },
    },
  },
} satisfies Prisma.StudentSelect;

type RosterStudentRow = Prisma.StudentGetPayload<{ select: typeof ROSTER_STUDENT_SELECT }>;

function toRosterStudent(row: RosterStudentRow, today: string): RosterStudentDto {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    documentNumber: row.documentNumber,
    status: row.status,
    qrVersion: row.qrVersion,
    qrRotatedAt: iso(row.qrRotatedAt),
    hasPhoto: row.photoPath !== null,
    enrollments: row.enrollments.map((e) => ({
      groupId: e.groupId,
      // The where clause above only returns open enrollments.
      status: e.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
      startDate: fromDbDate(e.startDate),
      leaves: e.leaves
        .map((l) => ({ startDate: fromDbDate(l.startDate), endDate: fromDbDate(l.endDate) }))
        .filter((l) => l.endDate >= today),
    })),
  };
}

/**
 * Local copy of the active site for the offline scanner (ARQUITECTURA §7.6). Minimal data:
 * no guardians, no contact data, no photos. `students` is a delta when `since` is given
 * (student or one of its enrollments changed after `since − overlap`); `studentIds`, `groups`
 * and `debts` are always complete, so removals, schedule edits and debt changes that do not
 * touch the student row are never missed.
 */
@Injectable()
export class RosterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
    private readonly verifier: QrVerifier,
    private readonly clock: Clock,
  ) {}

  async roster(ctx: AccessContext, query: OfflineRosterQuery): Promise<OfflineRosterDto> {
    const siteId = requireActiveSite(ctx);
    await this.devices.assertUsable(query.deviceId, ctx.userId);
    const now = this.clock.now();
    const sinceMs = query.since ? Date.parse(query.since) : Number.NaN;
    // A cursor from the future (or garbage) means "send everything".
    const since =
      Number.isFinite(sinceMs) && sinceMs <= now.getTime()
        ? new Date(sinceMs - ROSTER_CURSOR_OVERLAP_SECONDS * 1000)
        : null;
    const db = this.prisma.client;

    const site = await db.site.findUniqueOrThrow({
      where: { id: siteId },
      select: {
        id: true,
        code: true,
        name: true,
        checkInOpensMinutesBefore: true,
        lateToleranceMinutes: true,
        paymentGraceDays: true,
      },
    });
    const live: Prisma.StudentWhereInput = { siteId, deletedAt: null };
    const changed: Prisma.StudentWhereInput = since
      ? {
          ...live,
          OR: [
            { updatedAt: { gt: since } },
            { enrollments: { some: { updatedAt: { gt: since } } } },
          ],
        }
      : live;
    const [ids, students, groups] = await db.$transaction([
      db.student.findMany({ where: live, orderBy: { id: 'asc' }, select: { id: true } }),
      db.student.findMany({
        where: changed,
        orderBy: { id: 'asc' },
        select: ROSTER_STUDENT_SELECT,
      }),
      db.group.findMany({
        where: { siteId, status: 'ACTIVE', deletedAt: null },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          category: true,
          schedules: { orderBy: SCHEDULE_ORDER, select: SCHEDULE_SELECT },
        },
      }),
    ]);
    const debts = await this.debts(siteId, addDaysIso(limaClock(now).date, -site.paymentGraceDays));
    await db.device.update({ where: { id: query.deviceId }, data: { lastSeenAt: now } });

    return {
      site,
      serverTime: now.toISOString(),
      cursor: now.toISOString(),
      full: since === null,
      students: students.map((s) => toRosterStudent(s, limaClock(now).date)),
      studentIds: ids.map((s) => s.id),
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        category: g.category,
        schedules: g.schedules.map(toScheduleDto),
      })),
      debts,
      qrKey: await this.verifier.publicKeys(),
    };
  }

  /** Same rule as DebtService (B13: plan parts due before the cut-off), for the whole site. */
  private async debts(siteId: string, cutoff: string): Promise<RosterDebtDto[]> {
    const rows = await this.prisma.client.$queryRaw<
      { student_id: string; n: number; total: string; next_due: string | null }[]
    >`
      SELECT x.student_id::text AS student_id,
             (count(*) FILTER (WHERE x.next_due < ${cutoff}::date))::int AS n,
             coalesce(sum(x.overdue), 0)::numeric(12, 2)::text AS total,
             to_char(min(x.next_due) FILTER (WHERE x.next_due >= ${cutoff}::date), 'YYYY-MM-DD')
               AS next_due
      FROM (
        SELECT c.student_id,
               charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) AS next_due,
               charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
                 ${cutoff}::date) AS overdue
        FROM charges c
        JOIN students s ON s.id = c.student_id
        WHERE s.site_id = ${siteId}::uuid
          AND s.deleted_at IS NULL
          AND c.status IN ('PENDING', 'PARTIALLY_PAID')
      ) x
      GROUP BY x.student_id
      ORDER BY x.student_id`;
    return rows.map((r) => ({
      studentId: r.student_id,
      overdueCharges: r.n,
      overdueAmount: r.total,
      nextDueDate: r.next_due,
    }));
  }
}
