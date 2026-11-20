import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { IsoDateSchema } from './dates.js';
import { GuardianCreateSchema } from './guardians.js';
import {
  DOCUMENT_PAIR,
  DocumentNumberSchema,
  type DocumentTypeName,
  DocumentTypeSchema,
  documentPairOk,
  GUARDIAN_RELATIONSHIPS,
  type GuardianRelationshipName,
  type PersonAccountDto,
} from './people.js';
import { BooleanQuerySchema, cleanText } from './text.js';

/** Mirrors the Prisma `StudentStatus` enum. */
export const STUDENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'WITHDRAWN'] as const;
export type StudentStatusName = (typeof STUDENT_STATUSES)[number];

/** A student keeps between 1 and this many guardians. */
export const MAX_GUARDIANS_PER_STUDENT = 4;

/** Photos: the web resizes before upload; the API checks the real bytes (magic numbers). */
export const PHOTO_MAX_BYTES = 1_000_000;
export const PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

const BirthDateSchema = IsoDateSchema.refine((d) => d >= '1950-01-01', {
  message: 'is too far in the past',
});
const EnrollmentDateSchema = IsoDateSchema.refine((d) => d >= '2000-01-01', {
  message: 'is too far in the past',
});

const linkFields = {
  relationship: z.enum(GUARDIAN_RELATIONSHIPS),
  isPrimary: z.boolean().default(false),
  receivesNotifications: z.boolean().default(true),
};

/**
 * A guardian for a student: an EXISTING one is referenced by document (knowing the document is
 * the proof, ids are never accepted), a NEW one carries its full data and consents.
 */
export const StudentGuardianInputSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('existing'),
      documentType: DocumentTypeSchema.default('DNI'),
      documentNumber: DocumentNumberSchema,
      ...linkFields,
    })
    .strict()
    .refine(documentPairOk, DOCUMENT_PAIR),
  z.object({ mode: z.literal('new'), guardian: GuardianCreateSchema, ...linkFields }).strict(),
]);
export type StudentGuardianInput = z.input<typeof StudentGuardianInputSchema>;
export type StudentGuardianData = z.output<typeof StudentGuardianInputSchema>;

function guardianDocKey(g: StudentGuardianData): string {
  const doc = g.mode === 'existing' ? g : g.guardian;
  return `${doc.documentType}:${doc.documentNumber}`;
}

const studentFields = {
  firstName: cleanText(2, 80),
  lastName: cleanText(2, 80),
  documentType: DocumentTypeSchema,
  documentNumber: DocumentNumberSchema,
  birthDate: BirthDateSchema,
  enrollmentDate: EnrollmentDateSchema,
  notes: cleanText(1, 1000).nullable(),
};

const BIRTH_BEFORE_ENROLLMENT = {
  message: 'must be before the enrollment date',
  path: ['birthDate'],
};
const birthBeforeEnrollment = (v: { birthDate?: string; enrollmentDate?: string }) =>
  !v.birthDate || !v.enrollmentDate || v.birthDate < v.enrollmentDate;

/**
 * New student with 1..4 guardians (at most one primary; when none is marked the first one is).
 * `siteId` defaults to the active site (x-site-id); `enrollmentDate` to today in Lima.
 */
export const StudentCreateSchema = z
  .object({
    siteId: z.uuid().optional(),
    ...studentFields,
    documentType: studentFields.documentType.default('DNI'),
    enrollmentDate: studentFields.enrollmentDate.optional(),
    notes: studentFields.notes.optional(),
    guardians: z.array(StudentGuardianInputSchema).min(1).max(MAX_GUARDIANS_PER_STUDENT),
  })
  .strict()
  .refine(documentPairOk, DOCUMENT_PAIR)
  .refine(birthBeforeEnrollment, BIRTH_BEFORE_ENROLLMENT)
  .refine((v) => v.guardians.filter((g) => g.isPrimary).length <= 1, {
    message: 'only one guardian can be primary',
    path: ['guardians'],
  })
  .refine((v) => new Set(v.guardians.map(guardianDocKey)).size === v.guardians.length, {
    message: 'must not repeat a guardian',
    path: ['guardians'],
  });
export type StudentCreateInput = z.input<typeof StudentCreateSchema>;
export type StudentCreateData = z.output<typeof StudentCreateSchema>;

/** Partial update. Moving to another site (`siteId`) needs both sites in scope. */
export const StudentUpdateSchema = z
  .object({ ...studentFields, status: z.enum(STUDENT_STATUSES), siteId: z.uuid() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' })
  .refine(birthBeforeEnrollment, BIRTH_BEFORE_ENROLLMENT);
export type StudentUpdateInput = z.input<typeof StudentUpdateSchema>;
export type StudentUpdateData = z.output<typeof StudentUpdateSchema>;

export const StudentListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  guardianId: z.uuid().optional(),
  /**
   * F15: `pending` = students with a UNIFORM charge (not waived or cancelled) that has no live
   * delivery yet (same rule as `GET /students/:id/uniform-deliveries` status PENDING).
   */
  uniform: z.enum(['pending']).optional(),
  /** Honoured for SYSTEM_ADMIN only. */
  includeDeleted: BooleanQuerySchema,
});
export type StudentListQuery = z.output<typeof StudentListQuerySchema>;

/** Link change. A guardian can be promoted to primary, never demoted (promote another one). */
export const StudentGuardianUpdateSchema = z
  .object({
    relationship: z.enum(GUARDIAN_RELATIONSHIPS),
    isPrimary: z.literal(true),
    receivesNotifications: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type StudentGuardianUpdateData = z.output<typeof StudentGuardianUpdateSchema>;

export interface StudentSiteRef {
  id: string;
  code: string;
  name: string;
}

/** Contact data (phone/email) is only filled for staff; families see names and roles. */
export interface StudentGuardianDto {
  guardianId: string;
  firstName: string;
  lastName: string;
  relationship: GuardianRelationshipName;
  isPrimary: boolean;
  receivesNotifications: boolean;
  phone: string | null;
  email: string | null;
  imageConsent: boolean;
}

export interface StudentSummaryDto {
  id: string;
  site: StudentSiteRef;
  firstName: string;
  lastName: string;
  documentType: DocumentTypeName;
  documentNumber: string;
  birthDate: string;
  enrollmentDate: string;
  status: StudentStatusName;
  hasPhoto: boolean;
  hasAccount: boolean;
  deletedAt: string | null;
}

export interface StudentDto extends StudentSummaryDto {
  qrVersion: number;
  /** Staff only (null for families). */
  notes: string | null;
  /** Staff only (null for families). */
  account: PersonAccountDto | null;
  guardians: StudentGuardianDto[];
  createdAt: string;
  updatedAt: string;
}

/** Short-lived signed URL of the private photo (S3-compatible bucket; local driver in development). */
export interface PhotoUrlResponse {
  url: string;
  expiresAt: string;
}
