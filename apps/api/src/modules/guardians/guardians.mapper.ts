import type { Prisma } from '@alq/database';
import type { GuardianDto } from '@alq/shared';
import { ACCOUNT_SELECT, iso, toAccountDto } from '../people/people.mapper.js';

/** `childWhere`: which children the caller may see (staff: only those in scope). */
export function guardianSelect(childWhere: Prisma.StudentWhereInput) {
  return {
    id: true,
    firstName: true,
    lastName: true,
    documentType: true,
    documentNumber: true,
    phone: true,
    email: true,
    address: true,
    notifyByEmail: true,
    dataConsentAt: true,
    imageConsentAt: true,
    userId: true,
    user: { select: ACCOUNT_SELECT },
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
    students: {
      where: { student: childWhere },
      orderBy: { createdAt: 'asc' },
      select: {
        relationship: true,
        isPrimary: true,
        receivesNotifications: true,
        student: {
          select: { id: true, firstName: true, lastName: true, siteId: true, status: true },
        },
      },
    },
  } satisfies Prisma.GuardianSelect;
}

export type GuardianRow = Prisma.GuardianGetPayload<{ select: ReturnType<typeof guardianSelect> }>;

export function toGuardianDto(row: GuardianRow, view: 'staff' | 'self'): GuardianDto {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    documentType: row.documentType,
    documentNumber: row.documentNumber,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notifyByEmail: row.notifyByEmail,
    dataConsentAt: iso(row.dataConsentAt),
    imageConsentAt: iso(row.imageConsentAt),
    account: view === 'staff' ? toAccountDto(row.user) : null,
    hasAccount: row.userId !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: iso(row.deletedAt),
    children: row.students.map((link) => ({
      studentId: link.student.id,
      firstName: link.student.firstName,
      lastName: link.student.lastName,
      siteId: link.student.siteId,
      status: link.student.status,
      relationship: link.relationship,
      isPrimary: link.isPrimary,
      receivesNotifications: link.receivesNotifications,
    })),
  };
}

/** Business fields compared for UPDATE audits (document masked; consents as booleans). */
export function guardianSnapshot(row: GuardianRow): Record<string, unknown> {
  return {
    firstName: row.firstName,
    lastName: row.lastName,
    documentType: row.documentType,
    documentNumber: row.documentNumber,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notifyByEmail: row.notifyByEmail,
    dataConsent: row.dataConsentAt !== null,
    imageConsent: row.imageConsentAt !== null,
  };
}
