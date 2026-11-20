import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import {
  DOCUMENT_PAIR,
  DocumentNumberSchema,
  type DocumentTypeName,
  DocumentTypeSchema,
  documentPairOk,
  type GuardianRelationshipName,
  type PersonAccountDto,
} from './people.js';
import type { StudentStatusName } from './students.js';
import { BooleanQuerySchema, cleanText, EmailSchema, PhoneSchema } from './text.js';

const guardianFields = {
  firstName: cleanText(2, 80),
  lastName: cleanText(2, 80),
  documentType: DocumentTypeSchema,
  documentNumber: DocumentNumberSchema,
  phone: PhoneSchema,
  email: EmailSchema,
  address: cleanText(5, 200).nullable(),
  notifyByEmail: z.boolean(),
};

/**
 * New guardian (always created together with, or linked to, a student). Ley 29733: the data
 * consent is mandatory (`dataConsent: true`); the image consent is optional.
 */
export const GuardianCreateSchema = z
  .object({
    ...guardianFields,
    documentType: guardianFields.documentType.default('DNI'),
    address: guardianFields.address.optional(),
    notifyByEmail: guardianFields.notifyByEmail.default(true),
    dataConsent: z.literal(true, { message: 'the data processing consent is required' }),
    imageConsent: z.boolean().default(false),
  })
  .strict()
  .refine(documentPairOk, DOCUMENT_PAIR);
export type GuardianCreateInput = z.input<typeof GuardianCreateSchema>;
export type GuardianCreateData = z.output<typeof GuardianCreateSchema>;

/**
 * Staff update. `dataConsent` can only be recorded (true), never withdrawn here (withdrawing
 * it means deleting the guardian's data). `imageConsent: false` removes the photos of children
 * that are left without any image consent.
 */
export const GuardianUpdateSchema = z
  .object({
    ...guardianFields,
    dataConsent: z.literal(true),
    imageConsent: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type GuardianUpdateInput = z.input<typeof GuardianUpdateSchema>;
export type GuardianUpdateData = z.output<typeof GuardianUpdateSchema>;

/** What a guardian may change on their own profile (identity and email stay with staff). */
export const GuardianSelfUpdateSchema = z
  .object({
    phone: guardianFields.phone,
    address: guardianFields.address,
    notifyByEmail: guardianFields.notifyByEmail,
    imageConsent: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type GuardianSelfUpdateData = z.output<typeof GuardianSelfUpdateSchema>;

export const GuardianListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  /** Honoured for SYSTEM_ADMIN only. */
  includeDeleted: BooleanQuerySchema,
  /** B15: guardians loaded from the Excel without the data consent (Ley 29733) yet. */
  consent: z.enum(['pending']).optional(),
});
export type GuardianListQuery = z.output<typeof GuardianListQuerySchema>;

/** Exact lookup by document, used by staff before linking an existing guardian to a student. */
export const GuardianLookupQuerySchema = z
  .object({
    documentType: DocumentTypeSchema.default('DNI'),
    documentNumber: DocumentNumberSchema,
  })
  .refine(documentPairOk, DOCUMENT_PAIR);
export type GuardianLookupQuery = z.output<typeof GuardianLookupQuerySchema>;

export interface GuardianLookupResponse {
  found: boolean;
  /** Only the name, to confirm the person at the desk. */
  guardian: { firstName: string; lastName: string } | null;
}

export interface GuardianChildDto {
  studentId: string;
  firstName: string;
  lastName: string;
  siteId: string;
  status: StudentStatusName;
  relationship: GuardianRelationshipName;
  isPrimary: boolean;
  receivesNotifications: boolean;
}

/** `children`: SITE_ADMIN sees only children of its sites; the guardian sees all of theirs. */
export interface GuardianDto {
  id: string;
  firstName: string;
  lastName: string;
  documentType: DocumentTypeName;
  documentNumber: string;
  phone: string;
  email: string;
  address: string | null;
  notifyByEmail: boolean;
  dataConsentAt: string | null;
  imageConsentAt: string | null;
  /** Staff only (null for the guardian's own view). */
  account: PersonAccountDto | null;
  hasAccount: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  children: GuardianChildDto[];
}
