import { Prisma } from '@alq/database';
import type { SiteDto } from '@alq/shared';

export const SITE_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  reference: true,
  district: true,
  province: true,
  department: true,
  latitude: true,
  longitude: true,
  mapsUrl: true,
  phone: true,
  email: true,
  status: true,
  checkInOpensMinutesBefore: true,
  lateToleranceMinutes: true,
  paymentGraceDays: true,
  dueSoonReminderDays: true,
  sendAttendanceEmails: true,
  makeupCreditDays: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} satisfies Prisma.SiteSelect;

export type SiteRow = Prisma.SiteGetPayload<{ select: typeof SITE_SELECT }>;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Coordinates as numeric(9,6): exact for values that passed the 6-decimal validation. */
export function toDecimal(value: number | null | undefined): Prisma.Decimal | null | undefined {
  if (value === undefined || value === null) return value;
  return new Prisma.Decimal(value.toFixed(6));
}

export function toSiteDto(row: SiteRow): SiteDto {
  return {
    ...row,
    latitude: row.latitude === null ? null : row.latitude.toNumber(),
    longitude: row.longitude === null ? null : row.longitude.toNumber(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: iso(row.deletedAt),
  };
}

/** Fields that never count as a business change (bookkeeping columns). */
const IGNORED: ReadonlySet<string> = new Set(['createdAt', 'updatedAt']);

/** Keys whose values differ between two DTOs; used for UPDATE audit rows (changed fields only). */
export function diffSite(
  before: SiteDto,
  after: SiteDto,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof SiteDto)[]) {
    if (IGNORED.has(key) || before[key] === after[key]) continue;
    b[key] = before[key];
    a[key] = after[key];
  }
  return { before: b, after: a };
}
