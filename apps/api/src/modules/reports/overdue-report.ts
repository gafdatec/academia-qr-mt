import { Prisma } from '@alq/database';
import { scopeSql } from '../../common/auth/scope-sql.js';
import {
  chargeNextDueSql,
  chargeOverdueAmountSql,
  chargeOverdueSql,
} from '../../common/sql/class-days.js';
import type { Workbook } from '../../infra/export/table.js';
import { FETCH_LIMIT, isoDay, type ReportContext } from './report-context.js';
import { CURRENT_GROUPS, PRIMARY_GUARDIAN, personName } from './report-labels.js';

interface Row {
  site: string;
  lastName: string;
  firstName: string;
  document: string;
  groups: string | null;
  charges: number;
  amount: string;
  oldest: Date;
  days: number;
  guardian: string | null;
  phone: string | null;
}

/**
 * Overdue list as of today (Lima): students with open charges past due + the grace days of
 * the charge's site (charges in scope), largest debt first. "Días de atraso" counts from the
 * oldest due date.
 */
export async function overdueReport(rc: ReportContext): Promise<Workbook> {
  const rows = await rc.db.$queryRaw<Row[]>`
    SELECT si.name AS site, s.last_name AS "lastName", s.first_name AS "firstName",
           s.document_number AS document, ${CURRENT_GROUPS} AS groups,
           d.charges, d.amount::numeric(12, 2)::text AS amount, d.oldest,
           (${rc.today}::date - d.oldest)::int AS days, pg.name AS guardian, pg.phone
    FROM (
      SELECT c.student_id, count(*)::int AS charges,
             sum(${chargeOverdueAmountSql(rc.today)}) AS amount, min(${chargeNextDueSql}) AS oldest
      FROM charges c JOIN sites cs ON cs.id = c.site_id
      WHERE ${scopeSql(rc.ctx, Prisma.raw('c.site_id'))} AND ${chargeOverdueSql(rc.today)}
      GROUP BY c.student_id
    ) d
    JOIN students s ON s.id = d.student_id AND s.deleted_at IS NULL
    JOIN sites si ON si.id = s.site_id
    ${PRIMARY_GUARDIAN}
    ORDER BY d.amount DESC, si.name, s.last_name, s.first_name, s.id
    LIMIT ${FETCH_LIMIT}`;
  return {
    sheets: [
      {
        name: 'Morosidad',
        columns: [
          { header: 'Local', type: 'text', width: 18 },
          { header: 'Alumno', type: 'text', width: 30 },
          { header: 'DNI', type: 'text', width: 12 },
          { header: 'Grupo(s)', type: 'text', width: 22 },
          { header: 'Cuotas vencidas', type: 'int', width: 10 },
          { header: 'Monto vencido', type: 'money', width: 12 },
          { header: 'Vencimiento más antiguo', type: 'date', width: 13 },
          { header: 'Días de atraso', type: 'int', width: 10 },
          { header: 'Apoderado principal', type: 'text', width: 30 },
          { header: 'Celular', type: 'text', width: 13 },
        ],
        rows: rows.map((r) => [
          r.site,
          personName(r.lastName, r.firstName),
          r.document,
          r.groups,
          r.charges,
          r.amount,
          isoDay(r.oldest),
          r.days,
          r.guardian,
          r.phone,
        ]),
      },
    ],
  };
}
