import type { Prisma } from '@alq/database';
import type { UserDto } from '@alq/shared';

/** Never selects `passwordHash` or login counters. */
export const USER_SELECT = {
  id: true,
  username: true,
  email: true,
  role: true,
  status: true,
  firstName: true,
  lastName: true,
  phone: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  siteAssignments: {
    where: { site: { deletedAt: null } },
    select: { site: { select: { id: true, code: true, name: true } } },
    orderBy: { site: { code: 'asc' } },
  },
} satisfies Prisma.UserSelect;

export type UserRow = Prisma.UserGetPayload<{ select: typeof USER_SELECT }>;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toUserDto(row: UserRow): UserDto {
  const { siteAssignments, ...user } = row;
  return {
    ...user,
    lockedUntil: iso(user.lockedUntil),
    lastLoginAt: iso(user.lastLoginAt),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    deletedAt: iso(user.deletedAt),
    sites: siteAssignments.map((a) => a.site),
  };
}

const AUDITED: readonly (keyof UserDto)[] = [
  'username',
  'email',
  'role',
  'status',
  'firstName',
  'lastName',
  'phone',
  'mustChangePassword',
  'lockedUntil',
  'deletedAt',
];

/** Changed fields only; sites are compared as sorted id lists (`siteIds`). */
export function diffUser(
  before: UserDto,
  after: UserDto,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of AUDITED) {
    if (before[key] === after[key]) continue;
    b[key] = before[key];
    a[key] = after[key];
  }
  const sitesBefore = before.sites.map((s) => s.id).sort();
  const sitesAfter = after.sites.map((s) => s.id).sort();
  if (sitesBefore.join() !== sitesAfter.join()) {
    b.siteIds = sitesBefore;
    a.siteIds = sitesAfter;
  }
  return { before: b, after: a };
}

/** Snapshot for CREATE audits: the DTO without volatile timestamps. */
export function userSnapshot(dto: UserDto): Record<string, unknown> {
  const { createdAt: _c, updatedAt: _u, lastLoginAt: _l, sites, ...rest } = dto;
  return { ...rest, siteIds: sites.map((s) => s.id).sort() };
}
