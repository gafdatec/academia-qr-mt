import { Prisma } from '@alq/database';
import type { AttendanceReportQuery } from '@alq/shared';
import { scopeSql } from '../../common/auth/scope-sql.js';
import { enrollmentOnSql, hasClassSql } from '../../common/sql/class-days.js';
import { limaDateTime, type Workbook } from '../../infra/export/table.js';
import { FETCH_LIMIT, isoDay, type ReportContext } from './report-context.js';
import { ATTENDANCE_METHOD, ATTENDANCE_STATUS, label, personName } from './report-labels.js';

interface DetailRow {
  date: Date;
  site: string;
  group: string;
  lastName: string;
  firstName: string;
  document: string;
  checkedInAt: Date;
  status: string;
  method: string;
  offline: boolean;
}

interface SummaryRow {
  site: string;
  lastName: string;
  firstName: string;
  document: string;
  group: string;
  expected: number | null;
  attended: number;
  present: number;
  late: number;
}

/** Attendance of a range: one row per record (`detail`) or per student and group (`summary`). */
export function attendanceReport(rc: ReportContext, q: AttendanceReportQuery): Promise<Workbook> {
  return q.view === 'summary' ? summary(rc, q) : detail(rc, q);
}

async function detail(rc: ReportContext, q: AttendanceReportQuery): Promise<Workbook> {
  const group = q.groupId ? Prisma.sql`AND a.group_id = ${q.groupId}::uuid` : Prisma.empty;
  const rows = await rc.db.$queryRaw<DetailRow[]>`
    SELECT a.session_date AS date, si.name AS site, gr.name AS "group",
           s.last_name AS "lastName", s.first_name AS "firstName", s.document_number AS document,
           a.checked_in_at AS "checkedInAt", a.status::text AS status, a.method::text AS method,
           a.captured_offline AS offline
    FROM attendances a JOIN sites si ON si.id = a.site_id JOIN groups gr ON gr.id = a.group_id
         JOIN students s ON s.id = a.student_id
    WHERE ${scopeSql(rc.ctx, Prisma.raw('a.site_id'))} AND s.deleted_at IS NULL
      AND a.session_date BETWEEN ${q.from}::date AND ${q.to}::date ${group}
    ORDER BY a.session_date, si.name, gr.name, s.last_name, s.first_name, a.id
    LIMIT ${FETCH_LIMIT}`;
  return {
    sheets: [
      {
        name: 'Asistencia',
        columns: [
          { header: 'Fecha', type: 'date', width: 12 },
          { header: 'Local', type: 'text', width: 18 },
          { header: 'Grupo', type: 'text', width: 18 },
          { header: 'Alumno', type: 'text', width: 30 },
          { header: 'DNI', type: 'text', width: 12 },
          { header: 'Hora', type: 'text', width: 8 },
          { header: 'Estado', type: 'text', width: 12 },
          { header: 'Forma', type: 'text', width: 18 },
        ],
        rows: rows.map((r) => [
          isoDay(r.date),
          r.site,
          r.group,
          personName(r.lastName, r.firstName),
          r.document,
          limaDateTime(r.checkedInAt).slice(11, 16),
          label(ATTENDANCE_STATUS, r.status),
          `${label(ATTENDANCE_METHOD, r.method)}${r.offline ? ' (sin conexión)' : ''}`,
        ]),
      },
    ],
  };
}

/**
 * Expected sessions per student and group: days of the range up to today with a class of the
 * group (not cancelled) while an ACTIVE/ENDED enrollment was in force. PAUSED enrollments keep
 * no pause history, so their pair shows expected and % blank. Pairs with attendance but no
 * enrollment in the range (e.g. makeup classes in another group) are listed with expected 0.
 * "Asistencias" = present + late.
 */
async function summary(rc: ReportContext, q: AttendanceReportQuery): Promise<Workbook> {
  const site = (col: string) => scopeSql(rc.ctx, Prisma.raw(col));
  const eGroup = q.groupId ? Prisma.sql`AND e.group_id = ${q.groupId}::uuid` : Prisma.empty;
  const aGroup = q.groupId ? Prisma.sql`AND a.group_id = ${q.groupId}::uuid` : Prisma.empty;
  const last = [rc.today, q.to].sort()[0] ?? q.to; // ISO dates sort as text
  const rows = await rc.db.$queryRaw<SummaryRow[]>`
    WITH enr AS (
      SELECT e.id, e.student_id, e.group_id, e.status, e.start_date, e.end_date
      FROM enrollments e JOIN groups gr ON gr.id = e.group_id
      WHERE ${site('gr.site_id')} AND e.start_date <= ${q.to}::date
        AND (e.end_date IS NULL OR e.end_date >= ${q.from}::date) ${eGroup}
    ), expected AS (
      SELECT e.student_id, e.group_id, count(DISTINCT d.day)::int AS n
      FROM enr e
      JOIN (SELECT gs::date AS day FROM generate_series(${q.from}::date, ${last}::date, interval '1 day') gs) d
        ON ${enrollmentOnSql(Prisma.raw('d.day'))}
      WHERE ${hasClassSql(Prisma.raw('e.group_id'), Prisma.raw('d.day'))}
      GROUP BY 1, 2
    ), att AS (
      SELECT a.student_id, a.group_id,
             count(*) FILTER (WHERE a.status IN ('PRESENT', 'LATE'))::int AS attended,
             count(*) FILTER (WHERE a.status = 'PRESENT')::int AS present,
             count(*) FILTER (WHERE a.status = 'LATE')::int AS late
      FROM attendances a
      WHERE ${site('a.site_id')} AND a.session_date BETWEEN ${q.from}::date AND ${q.to}::date ${aGroup}
      GROUP BY 1, 2
    ), pairs AS (
      SELECT student_id, group_id, bool_or(status = 'PAUSED') AS paused FROM enr GROUP BY 1, 2
      UNION ALL
      SELECT student_id, group_id, false FROM att
       WHERE NOT EXISTS (SELECT 1 FROM enr WHERE enr.student_id = att.student_id AND enr.group_id = att.group_id)
    )
    SELECT si.name AS site, s.last_name AS "lastName", s.first_name AS "firstName",
           s.document_number AS document, gr.name AS "group",
           CASE WHEN p.paused THEN NULL ELSE coalesce(x.n, 0) END AS expected,
           coalesce(t.attended, 0) AS attended, coalesce(t.present, 0) AS present,
           coalesce(t.late, 0) AS late
    FROM pairs p JOIN students s ON s.id = p.student_id AND s.deleted_at IS NULL
         JOIN groups gr ON gr.id = p.group_id JOIN sites si ON si.id = gr.site_id
         LEFT JOIN expected x ON x.student_id = p.student_id AND x.group_id = p.group_id
         LEFT JOIN att t ON t.student_id = p.student_id AND t.group_id = p.group_id
    ORDER BY si.name, gr.name, s.last_name, s.first_name, s.id
    LIMIT ${FETCH_LIMIT}`;
  return {
    sheets: [
      {
        name: 'Resumen de asistencia',
        columns: [
          { header: 'Local', type: 'text', width: 18 },
          { header: 'Alumno', type: 'text', width: 30 },
          { header: 'DNI', type: 'text', width: 12 },
          { header: 'Grupo', type: 'text', width: 18 },
          { header: 'Esperadas', type: 'int', width: 10 },
          { header: 'Asistencias', type: 'int', width: 11 },
          { header: 'Presentes', type: 'int', width: 10 },
          { header: 'Tardanzas', type: 'int', width: 10 },
          { header: '% asistencia', type: 'percent', width: 11 },
        ],
        rows: rows.map((r) => [
          r.site,
          personName(r.lastName, r.firstName),
          r.document,
          r.group,
          r.expected,
          r.attended,
          r.present,
          r.late,
          r.expected ? r.attended / r.expected : null,
        ]),
      },
    ],
  };
}
