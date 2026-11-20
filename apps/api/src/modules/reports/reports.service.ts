import { limaClock, REPORT_MAX_ROWS, type ReportFormat, type ReportName } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { toCsv } from '../../infra/export/csv.js';
import type { Workbook } from '../../infra/export/table.js';
import { toXlsx } from '../../infra/export/xlsx.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ReportContext } from './report-context.js';

export interface ReportFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** Query of any report: the format, an optional group and plain filters (no personal data). */
export interface ReportRequest {
  format: ReportFormat;
  groupId?: string;
  [filter: string]: unknown;
}

const CONTENT_TYPE: Record<ReportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * Runs a report (B12, decision 19): checks the group filter against the caller's scope (404
 * otherwise), caps the rows (422 REPORT_TOO_LARGE above {@link REPORT_MAX_ROWS}), audits the
 * export (`EXPORT`, entity `report`: name, format, filters and row count — never personal data;
 * if the audit cannot be written, nothing is exported) and renders CSV or XLSX.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async run(
    ctx: AccessContext,
    name: ReportName,
    query: ReportRequest,
    build: (rc: ReportContext) => Promise<Workbook>,
    meta: RequestMeta,
  ): Promise<ReportFile> {
    const today = limaClock(this.clock.now()).date;
    if (query.groupId) await this.assertGroup(ctx, query.groupId);
    const book = await build({ db: this.prisma.client, ctx, today });
    const rows = book.sheets[0]?.rows.length ?? 0;
    if (rows > REPORT_MAX_ROWS) {
      throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, 'REPORT_TOO_LARGE', {
        detail: `The report has more than ${REPORT_MAX_ROWS} rows. Narrow the filters.`,
        extensions: { maxRows: REPORT_MAX_ROWS },
      });
    }
    const { format, ...filters } = query;
    await this.audit.record(
      this.prisma.client,
      { userId: ctx.userId, role: ctx.role },
      {
        action: 'EXPORT',
        entity: 'report',
        siteId: ctx.activeSiteId,
        after: { report: name, format, filters, rows },
      },
      meta,
    );
    return {
      filename: `${fileBase(name, query, today)}.${format}`,
      contentType: CONTENT_TYPE[format],
      body:
        format === 'csv' ? toCsv(book.sheets[0] ?? { name, columns: [], rows: [] }) : toXlsx(book),
    };
  }

  private async assertGroup(ctx: AccessContext, groupId: string): Promise<void> {
    const group = await this.prisma.client.group.findFirst({
      where: { AND: [{ id: groupId, deletedAt: null }, scopeWhere(ctx)] },
      select: { id: true },
    });
    if (!group) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Group not found.' });
    }
  }
}

/** ASCII file names: `padron-alumnos-2026-11-11`, `asistencia-resumen-2026-11-01_2026-11-30`… */
function fileBase(name: ReportName, q: ReportRequest, today: string): string {
  const range = `${String(q.from)}_${String(q.to)}`;
  switch (name) {
    case 'students':
      return `padron-alumnos-${today}`;
    case 'attendance':
      return `asistencia-${q.view === 'summary' ? 'resumen' : 'detalle'}-${range}`;
    case 'payments':
      return `pagos-${range}`;
    default:
      return `morosidad-${today}`;
  }
}
