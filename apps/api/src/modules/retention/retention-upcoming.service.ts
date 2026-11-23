import { Prisma } from '@alq/database';
import {
  anonymizationDate,
  limaClock,
  maskDocument,
  type RetentionUpcomingDto,
  type RetentionUpcomingGuardianDto,
  type RetentionUpcomingQuery,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type Cutoffs, cutoffs } from './retention.db.js';

interface StudentRow {
  id: string;
  first_name: string;
  last_name: string;
  document_number: string;
  deleted: boolean;
  left_at: Date;
  purge_notice_at: Date | null;
  site_id: string;
  site_code: string;
  site_name: string;
}

interface GuardianRow {
  student_id: string;
  id: string;
  first_name: string;
  last_name: string;
  goes_too: boolean;
}

/** Not anonymized and inside the 30-day window (announced, or announced by the next run). */
const upcomingWhere = (cut: Cutoffs, siteIds: string[] | null) => Prisma.sql`
  s.anonymized_at IS NULL AND s.left_at < ${cut.noticeLeftBefore}::timestamptz
  ${siteIds === null ? Prisma.empty : Prisma.sql`AND s.site_id = ANY(${siteIds}::uuid[])`}`;

/**
 * F24 · `GET /retention/upcoming`: the students the daily job (B19) will anonymize, in the
 * order it handles them, with the day and the guardians that go with them. Read only; the
 * admin can still restore / reactivate a student before that day (the clock starts again).
 */
@Injectable()
export class RetentionUpcomingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(ctx: AccessContext, query: RetentionUpcomingQuery): Promise<RetentionUpcomingDto> {
    const cut = cutoffs(this.clock.now());
    const siteIds = this.siteFilter(ctx);
    const db = this.prisma.client;
    const where = upcomingWhere(cut, siteIds);
    const total = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM students s WHERE ${where}`;
    const rows = await db.$queryRaw<StudentRow[]>`
      SELECT s.id, s.first_name, s.last_name, s.document_number,
             (s.deleted_at IS NOT NULL) AS deleted, s.left_at, s.purge_notice_at,
             st.id AS site_id, st.code AS site_code, st.name AS site_name
        FROM students s JOIN sites st ON st.id = s.site_id
       WHERE ${where}
       ORDER BY s.left_at, s.id
       LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    const guardians = await this.guardiansOf(
      rows.map((r) => r.id),
      cut,
    );
    const day = (at: Date) => limaClock(at).date;
    return {
      today: cut.today,
      page: query.page,
      pageSize: query.pageSize,
      total: total[0]?.n ?? 0,
      items: rows.map((r) => {
        const leftOn = day(r.left_at);
        const noticedOn = r.purge_notice_at ? day(r.purge_notice_at) : null;
        return {
          id: r.id,
          firstName: r.first_name,
          lastName: r.last_name,
          documentMasked: maskDocument(r.document_number),
          site: { id: r.site_id, code: r.site_code, name: r.site_name },
          state: r.deleted ? 'DELETED' : 'WITHDRAWN',
          leftOn,
          noticedOn,
          anonymizeOn: anonymizationDate(leftOn, noticedOn, cut.today),
          guardians: guardians.get(r.id) ?? [],
        };
      }),
    };
  }

  /** Site chosen in the selector (`x-site-id`), else every site (only all-sites roles get here). */
  private siteFilter(ctx: AccessContext): string[] | null {
    if (ctx.activeSiteId) return [ctx.activeSiteId];
    return ctx.allSites ? null : ctx.siteIds;
  }

  /**
   * Guardians of the page; `goes_too` = no other child is kept (not anonymized and not in the
   * window either), the same rule as `dueGuardians` once those children are anonymized.
   */
  private async guardiansOf(
    studentIds: string[],
    cut: Cutoffs,
  ): Promise<Map<string, RetentionUpcomingGuardianDto[]>> {
    const map = new Map<string, RetentionUpcomingGuardianDto[]>();
    if (studentIds.length === 0) return map;
    const rows = await this.prisma.client.$queryRaw<GuardianRow[]>`
      SELECT sg.student_id, g.id, g.first_name, g.last_name,
             NOT EXISTS (
               SELECT 1 FROM student_guardians o JOIN students k ON k.id = o.student_id
                WHERE o.guardian_id = g.id AND k.anonymized_at IS NULL
                  AND (k.left_at IS NULL OR k.left_at >= ${cut.noticeLeftBefore}::timestamptz)
             ) AS goes_too
        FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
       WHERE sg.student_id = ANY(${studentIds}::uuid[]) AND g.anonymized_at IS NULL
       ORDER BY sg.is_primary DESC, g.last_name, g.first_name, g.id`;
    for (const r of rows) {
      const list = map.get(r.student_id) ?? [];
      list.push({ id: r.id, firstName: r.first_name, lastName: r.last_name, goesToo: r.goes_too });
      map.set(r.student_id, list);
    }
    return map;
  }
}
