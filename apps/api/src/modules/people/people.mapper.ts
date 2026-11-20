import type { Prisma } from '@alq/database';
import { maskDocument, type PersonAccountDto } from '@alq/shared';

/** Never selects the password hash. */
export const ACCOUNT_SELECT = {
  id: true,
  username: true,
  status: true,
  mustChangePassword: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

export type AccountRow = Prisma.UserGetPayload<{ select: typeof ACCOUNT_SELECT }>;

export function toAccountDto(row: AccountRow | null): PersonAccountDto | null {
  if (!row) return null;
  return {
    userId: row.id,
    username: row.username,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  };
}

/** `@db.Date` value for a YYYY-MM-DD business date (UTC midnight; DB sessions run in UTC). */
export function toDbDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Audit snapshots never hold a full document number. */
export function maskSnapshot(snapshot: Record<string, unknown>): Record<string, unknown> {
  const out = { ...snapshot };
  if (typeof out.documentNumber === 'string') out.documentNumber = maskDocument(out.documentNumber);
  return out;
}

/** Changed keys only (compared on the real values, then masked). */
export function auditDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (before[key] === after[key]) continue;
    b[key] = before[key];
    a[key] = after[key];
  }
  return { before: maskSnapshot(b), after: maskSnapshot(a) };
}
