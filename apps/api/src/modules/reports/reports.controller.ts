import {
  type AttendanceReportQuery,
  AttendanceReportQuerySchema,
  type OverdueReportQuery,
  OverdueReportQuerySchema,
  type PaymentsReportQuery,
  PaymentsReportQuerySchema,
  type StudentsReportQuery,
  StudentsReportQuerySchema,
} from '@alq/shared';
import { Controller, Get, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { attendanceReport } from './attendance-report.js';
import { overdueReport } from './overdue-report.js';
import { paymentsReport } from './payments-report.js';
import type { ReportFile } from './reports.service.js';
import { ReportsService } from './reports.service.js';
import { studentsReport } from './students-report.js';

const EXPORT_LIMIT = { name: 'report-export', limit: 30, windowSeconds: 900, by: 'user' } as const;

/** Sends a report as a download that is never cached. */
function download(res: Response, file: ReportFile): StreamableFile {
  res.setHeader('Cache-Control', 'no-store');
  return new StreamableFile(file.body, {
    type: file.contentType,
    disposition: `attachment; filename="${file.filename}"`,
    length: file.body.length,
  });
}

/**
 * Reports and exports (B12, decision 19): CSV or XLSX of the caller's site scope
 * (`x-site-id`). `reports.read` = staff, GENERAL_ADMIN included (exporting is a read).
 */
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('students')
  @Permission('reports', 'read')
  @RateLimit(EXPORT_LIMIT)
  async students(
    @Ctx() ctx: AccessContext,
    @Query({ schema: StudentsReportQuerySchema }) q: StudentsReportQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.run(
      ctx,
      'students',
      q,
      (rc) => studentsReport(rc, q),
      requestMeta(req),
    );
    return download(res, file);
  }

  @Get('attendance')
  @Permission('reports', 'read')
  @RateLimit(EXPORT_LIMIT)
  async attendance(
    @Ctx() ctx: AccessContext,
    @Query({ schema: AttendanceReportQuerySchema }) q: AttendanceReportQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.run(
      ctx,
      'attendance',
      q,
      (rc) => attendanceReport(rc, q),
      requestMeta(req),
    );
    return download(res, file);
  }

  @Get('payments')
  @Permission('reports', 'read')
  @RateLimit(EXPORT_LIMIT)
  async payments(
    @Ctx() ctx: AccessContext,
    @Query({ schema: PaymentsReportQuerySchema }) q: PaymentsReportQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.run(
      ctx,
      'payments',
      q,
      (rc) => paymentsReport(rc, q),
      requestMeta(req),
    );
    return download(res, file);
  }

  @Get('overdue')
  @Permission('reports', 'read')
  @RateLimit(EXPORT_LIMIT)
  async overdue(
    @Ctx() ctx: AccessContext,
    @Query({ schema: OverdueReportQuerySchema }) q: OverdueReportQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.run(
      ctx,
      'overdue',
      q,
      (rc) => overdueReport(rc),
      requestMeta(req),
    );
    return download(res, file);
  }
}
