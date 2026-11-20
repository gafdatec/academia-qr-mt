import { REPORT_MAX_ROWS } from '@alq/shared';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';

/** What every report builder receives. */
export interface ReportContext {
  db: PrismaService['client'];
  ctx: AccessContext;
  /** Lima business date. */
  today: string;
}

/** Builders fetch one row more than the cap so the service can answer 422 REPORT_TOO_LARGE. */
export const FETCH_LIMIT = REPORT_MAX_ROWS + 1;

/** `Date` of a PostgreSQL `date` column → `YYYY-MM-DD`. */
export const isoDay = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
