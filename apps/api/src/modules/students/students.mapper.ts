import { createHash } from 'node:crypto';
import type { Prisma } from '@alq/database';
import type { StudentDto, StudentSummaryDto } from '@alq/shared';
import { ACCOUNT_SELECT, fromDbDate, iso, toAccountDto } from '../people/people.mapper.js';

export const STUDENT_SUMMARY_SELECT = {
  id: true,
  site: { select: { id: true, code: true, name: true } },
  firstName: true,
  lastName: true,
  documentType: true,
  documentNumber: true,
  birthDate: true,
  enrollmentDate: true,
  status: true,
  photoPath: true,
  userId: true,
  deletedAt: true,
} satisfies Prisma.StudentSelect;

export const STUDENT_SELECT = {
  ...STUDENT_SUMMARY_SELECT,
  qrVersion: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  user: { select: ACCOUNT_SELECT },
  guardians: {
    // Deleted guardians can only remain linked to deleted students: hide them.
    where: { guardian: { deletedAt: null } },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    select: {
      relationship: true,
      isPrimary: true,
      receivesNotifications: true,
      guardian: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          imageConsentAt: true,
        },
      },
    },
  },
} satisfies Prisma.StudentSelect;

export type StudentSummaryRow = Prisma.StudentGetPayload<{ select: typeof STUDENT_SUMMARY_SELECT }>;
export type StudentRow = Prisma.StudentGetPayload<{ select: typeof STUDENT_SELECT }>;

/** Staff see everything; families (guardian/student) never see notes, accounts or contacts. */
export type StudentView = 'staff' | 'family';

export function toStudentSummary(row: StudentSummaryRow): StudentSummaryDto {
  return {
    id: row.id,
    site: row.site,
    firstName: row.firstName,
    lastName: row.lastName,
    documentType: row.documentType,
    documentNumber: row.documentNumber,
    birthDate: fromDbDate(row.birthDate),
    enrollmentDate: fromDbDate(row.enrollmentDate),
    status: row.status,
    hasPhoto: row.photoPath !== null,
    hasAccount: row.userId !== null,
    deletedAt: iso(row.deletedAt),
  };
}

export function toStudentDto(row: StudentRow, view: StudentView): StudentDto {
  const staff = view === 'staff';
  return {
    ...toStudentSummary(row),
    qrVersion: row.qrVersion,
    notes: staff ? row.notes : null,
    account: staff ? toAccountDto(row.user) : null,
    guardians: row.guardians.map((link) => ({
      guardianId: link.guardian.id,
      firstName: link.guardian.firstName,
      lastName: link.guardian.lastName,
      relationship: link.relationship,
      isPrimary: link.isPrimary,
      receivesNotifications: link.receivesNotifications,
      phone: staff ? link.guardian.phone : null,
      email: staff ? link.guardian.email : null,
      imageConsent: link.guardian.imageConsentAt !== null,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Business fields compared for UPDATE audits (document number masked on output). */
export function studentSnapshot(row: StudentRow): Record<string, unknown> {
  return {
    siteId: row.site.id,
    firstName: row.firstName,
    lastName: row.lastName,
    documentType: row.documentType,
    documentNumber: row.documentNumber,
    birthDate: fromDbDate(row.birthDate),
    enrollmentDate: fromDbDate(row.enrollmentDate),
    status: row.status,
    // Free text may hold personal data: the audit only records that it changed.
    notes:
      row.notes === null ? null : createHash('sha256').update(row.notes).digest('hex').slice(0, 12),
  };
}
