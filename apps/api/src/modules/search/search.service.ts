import { Prisma } from '@alq/database';
import { limaClock, type SearchHit, type SearchQuery, type SearchResponse } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import { scopeSql } from '../../common/auth/scope-sql.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { matchSql, overdueSql, type SearchTerms, searchTerms } from './search-sql.js';

interface Row {
  id: string;
  firstName: string;
  lastName: string;
  document: string;
  rank: number;
  sim: number;
  total: number;
}

interface Ranked {
  hit: SearchHit;
  rank: number;
  sim: number;
}

/**
 * `GET /search` (B12): students and guardians in the caller's site scope (`x-site-id`), never
 * deleted rows. Guardians are reached through their live children in scope (B6 rule; all-sites
 * roles without a selected site also see guardians whose children were deleted). No Redis
 * cache on purpose: answers hold personal data and rarely repeat; the trigram indexes suffice.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async search(ctx: AccessContext, query: SearchQuery): Promise<SearchResponse> {
    const terms = searchTerms(query.q);
    const today = limaClock(this.clock.now()).date;
    const [students, guardians] = await Promise.all([
      query.kind === 'guardians' ? null : this.students(ctx, query, terms, today),
      query.kind === 'students' ? null : this.guardians(ctx, query, terms, today),
    ]);
    const ranked = [...(students?.items ?? []), ...(guardians?.items ?? [])].sort(
      (a, b) =>
        b.rank - a.rank ||
        b.sim - a.sim ||
        a.hit.fullName.localeCompare(b.hit.fullName, 'es') ||
        a.hit.id.localeCompare(b.hit.id),
    );
    return {
      items: ranked.slice(0, query.limit).map((r) => r.hit),
      total: (students?.total ?? 0) + (guardians?.total ?? 0),
    };
  }

  private async students(ctx: AccessContext, query: SearchQuery, t: SearchTerms, today: string) {
    const m = matchSql('s', t);
    const status = query.status === 'active' ? Prisma.sql`s.status = 'ACTIVE'` : Prisma.sql`TRUE`;
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT s.id, s.first_name AS "firstName", s.last_name AS "lastName",
             s.document_number AS document, ${m.rank} AS rank, ${m.sim}::float8 AS sim,
             count(*) OVER ()::int AS total
      FROM students s
      WHERE s.deleted_at IS NULL AND ${scopeSql(ctx, Prisma.raw('s.site_id'))}
        AND ${status} AND ${m.where}
      ORDER BY rank DESC, sim DESC, s.last_name, s.first_name, s.id
      LIMIT ${query.limit}`;
    if (rows.length === 0) return { items: [], total: 0 };
    const details = await this.prisma.client.$queryRaw<
      { id: string; active: boolean; site: string; groups: string | null; overdue: boolean }[]
    >`
      SELECT s.id, s.status = 'ACTIVE' AS active, si.name AS site,
             (SELECT string_agg(gr.name, ', ' ORDER BY gr.name)
                FROM enrollments e JOIN groups gr ON gr.id = e.group_id
               WHERE e.student_id = s.id AND e.status IN ('ACTIVE', 'PAUSED')
                 AND gr.deleted_at IS NULL) AS groups,
             ${overdueSql(Prisma.raw('s.id'), today)} AS overdue
      FROM students s JOIN sites si ON si.id = s.site_id
      WHERE s.id = ANY(${rows.map((r) => r.id)}::uuid[])`;
    const byId = new Map(details.map((d) => [d.id, d]));
    const items = rows.map((r): Ranked => {
      const d = byId.get(r.id);
      return {
        rank: r.rank,
        sim: r.sim,
        hit: {
          kind: 'student',
          id: r.id,
          fullName: `${r.firstName} ${r.lastName}`,
          document: r.document,
          detail: d?.groups ? `${d.groups} · ${d.site}` : (d?.site ?? ''),
          active: d?.active ?? false,
          overdue: d?.overdue ?? false,
        },
      };
    });
    return { items, total: rows[0]?.total ?? 0 };
  }

  private async guardians(ctx: AccessContext, query: SearchQuery, t: SearchTerms, today: string) {
    const m = matchSql('g', t);
    const allScope = Object.keys(scopeWhere(ctx)).length === 0;
    const child = (extra: Prisma.Sql) => Prisma.sql`EXISTS (
      SELECT 1 FROM student_guardians sg JOIN students c ON c.id = sg.student_id
      WHERE sg.guardian_id = g.id AND c.deleted_at IS NULL
        AND ${scopeSql(ctx, Prisma.raw('c.site_id'))} AND ${extra})`;
    const visible = allScope ? Prisma.sql`TRUE` : child(Prisma.sql`TRUE`);
    const status =
      query.status === 'active' ? child(Prisma.sql`c.status = 'ACTIVE'`) : Prisma.sql`TRUE`;
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT g.id, g.first_name AS "firstName", g.last_name AS "lastName",
             g.document_number AS document, ${m.rank} AS rank, ${m.sim}::float8 AS sim,
             count(*) OVER ()::int AS total
      FROM guardians g
      WHERE g.deleted_at IS NULL AND ${visible} AND ${status} AND ${m.where}
      ORDER BY rank DESC, sim DESC, g.last_name, g.first_name, g.id
      LIMIT ${query.limit}`;
    if (rows.length === 0) return { items: [], total: 0 };
    const children = await this.prisma.client.$queryRaw<
      { guardianId: string; firstName: string; active: boolean; overdue: boolean }[]
    >`
      SELECT sg.guardian_id AS "guardianId", k.first_name AS "firstName",
             k.status = 'ACTIVE' AS active, ${overdueSql(Prisma.raw('k.id'), today)} AS overdue
      FROM student_guardians sg JOIN students k ON k.id = sg.student_id
      WHERE sg.guardian_id = ANY(${rows.map((r) => r.id)}::uuid[]) AND k.deleted_at IS NULL
        AND ${scopeSql(ctx, Prisma.raw('k.site_id'))}
      ORDER BY k.first_name, k.id`;
    const items = rows.map((r): Ranked => {
      const kids = children.filter((c) => c.guardianId === r.id);
      return {
        rank: r.rank,
        sim: r.sim,
        hit: {
          kind: 'guardian',
          id: r.id,
          fullName: `${r.firstName} ${r.lastName}`,
          document: r.document,
          detail: kids.length
            ? `Apoderado de ${kids.map((k) => k.firstName).join(', ')}`
            : 'Sin alumnos vigentes',
          active: kids.some((k) => k.active),
          overdue: kids.some((k) => k.overdue),
        },
      };
    });
    return { items, total: rows[0]?.total ?? 0 };
  }
}
