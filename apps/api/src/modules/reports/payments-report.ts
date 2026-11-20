import { Prisma } from '@alq/database';
import {
  addDaysIso,
  centsToMoney,
  limaInstant,
  moneyToCents,
  PAYMENT_METHODS,
  type PaymentsReportQuery,
} from '@alq/shared';
import { scopeSql } from '../../common/auth/scope-sql.js';
import { limaDateTime, type Workbook } from '../../infra/export/table.js';
import { FETCH_LIMIT, type ReportContext } from './report-context.js';
import { label, PAYMENT_METHOD, PAYMENT_STATUS, personName } from './report-labels.js';

interface Row {
  paidAt: Date;
  site: string;
  receipt: string;
  lastName: string;
  firstName: string;
  document: string;
  method: string;
  operation: string | null;
  amount: string;
  status: string;
  registrar: string | null;
  voidReason: string | null;
}

/**
 * Cash report: payments of the range (Lima business days), VALID only unless `includeVoided`.
 * Internal payment notes are never exported. XLSX adds a "Resumen" sheet with the VALID totals
 * per method (voided ones are listed apart and never added).
 */
export async function paymentsReport(rc: ReportContext, q: PaymentsReportQuery): Promise<Workbook> {
  const method = q.method ? Prisma.sql`AND p.method = ${q.method}::"PaymentMethod"` : Prisma.empty;
  const status = q.includeVoided ? Prisma.empty : Prisma.sql`AND p.status = 'VALID'`;
  const rows = await rc.db.$queryRaw<Row[]>`
    SELECT p.paid_at AS "paidAt", si.name AS site, p.receipt_number AS receipt,
           s.last_name AS "lastName", s.first_name AS "firstName", s.document_number AS document,
           p.method::text AS method, p.operation_number AS operation, p.amount::text AS amount,
           p.status::text AS status, u.first_name || ' ' || u.last_name AS registrar,
           p.void_reason AS "voidReason"
    FROM payments p JOIN sites si ON si.id = p.site_id JOIN students s ON s.id = p.student_id
         LEFT JOIN users u ON u.id = p.registered_by_id
    WHERE ${scopeSql(rc.ctx, Prisma.raw('p.site_id'))}
      AND p.paid_at >= ${limaInstant(q.from, '00:00')}
      AND p.paid_at < ${limaInstant(addDaysIso(q.to, 1), '00:00')} ${method} ${status}
    ORDER BY p.paid_at, p.receipt_number
    LIMIT ${FETCH_LIMIT}`;

  const totals = new Map<string, { n: number; cents: number }>();
  const voided = { n: 0, cents: 0 };
  for (const r of rows) {
    const bucket = r.status === 'VALID' ? (totals.get(r.method) ?? { n: 0, cents: 0 }) : voided;
    bucket.n += 1;
    bucket.cents += moneyToCents(r.amount);
    if (r.status === 'VALID') totals.set(r.method, bucket);
  }
  const all = [...totals.values()].reduce(
    (acc, t) => ({ n: acc.n + t.n, cents: acc.cents + t.cents }),
    { n: 0, cents: 0 },
  );
  const summary = PAYMENT_METHODS.flatMap((m) => {
    const t = totals.get(m);
    return t ? [[PAYMENT_METHOD[m] ?? m, t.n, centsToMoney(t.cents)]] : [];
  });
  summary.push(['Total', all.n, centsToMoney(all.cents)]);
  if (q.includeVoided) summary.push(['Anulados (no suman)', voided.n, centsToMoney(voided.cents)]);

  return {
    sheets: [
      {
        name: 'Pagos',
        columns: [
          { header: 'Fecha y hora', type: 'datetime', width: 17 },
          { header: 'Local', type: 'text', width: 18 },
          { header: 'Recibo', type: 'text', width: 16 },
          { header: 'Alumno', type: 'text', width: 30 },
          { header: 'DNI', type: 'text', width: 12 },
          { header: 'Método', type: 'text', width: 13 },
          { header: 'N.º de operación', type: 'text', width: 16 },
          { header: 'Monto', type: 'money', width: 11 },
          { header: 'Estado', type: 'text', width: 10 },
          { header: 'Registrado por', type: 'text', width: 22 },
          { header: 'Motivo de anulación', type: 'text', width: 28 },
        ],
        rows: rows.map((r) => [
          limaDateTime(r.paidAt),
          r.site,
          r.receipt,
          personName(r.lastName, r.firstName),
          r.document,
          label(PAYMENT_METHOD, r.method),
          r.operation,
          r.amount,
          label(PAYMENT_STATUS, r.status),
          r.registrar,
          r.voidReason,
        ]),
      },
      {
        name: 'Resumen',
        columns: [
          { header: 'Método', type: 'text', width: 22 },
          { header: 'Pagos', type: 'int', width: 10 },
          { header: 'Total', type: 'money', width: 14 },
        ],
        rows: summary,
      },
    ],
  };
}
