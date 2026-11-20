import { z } from 'zod';

/** Mirrors the Prisma `DocumentType` enum. */
export const DOCUMENT_TYPES = ['DNI', 'CE', 'PASSPORT', 'OTHER'] as const;
export type DocumentTypeName = (typeof DOCUMENT_TYPES)[number];

/** Mirrors the Prisma `GuardianRelationship` enum. */
export const GUARDIAN_RELATIONSHIPS = [
  'FATHER',
  'MOTHER',
  'LEGAL_GUARDIAN',
  'GRANDPARENT',
  'SIBLING',
  'OTHER',
] as const;
export type GuardianRelationshipName = (typeof GUARDIAN_RELATIONSHIPS)[number];

/** Per-type format (DNI = 8 digits, also enforced by a DB CHECK). Numbers are stored uppercased. */
export const DOCUMENT_PATTERNS: Readonly<Record<DocumentTypeName, RegExp>> = {
  DNI: /^[0-9]{8}$/,
  CE: /^[A-Z0-9]{8,12}$/,
  PASSPORT: /^[A-Z0-9]{6,12}$/,
  OTHER: /^[A-Z0-9]{4,20}$/,
};

export function isValidDocument(type: DocumentTypeName, number: string): boolean {
  return DOCUMENT_PATTERNS[type].test(number);
}

export const DocumentTypeSchema = z.enum(DOCUMENT_TYPES);

/** Trimmed, uppercased, letters/digits only (the type-specific rule is checked on the object). */
export const DocumentNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,20}$/, { message: 'must be 4-20 letters or digits' });

/** Object-level rule shared by every schema that carries a document pair. */
export const DOCUMENT_PAIR = {
  message: 'does not match the document type (DNI = 8 digits)',
  path: ['documentNumber'],
};

export function documentPairOk(v: { documentType?: DocumentTypeName; documentNumber?: string }) {
  if (v.documentNumber === undefined) return true;
  return isValidDocument(v.documentType ?? 'DNI', v.documentNumber);
}

/** For logs and audit rows: only the last 3 characters are kept (`*****678`). */
export function maskDocument(number: string): string {
  if (number.length <= 3) return '*'.repeat(number.length);
  return `${'*'.repeat(number.length - 3)}${number.slice(-3)}`;
}

/** Account of a guardian/student, as shown to staff (never the password). */
export interface PersonAccountDto {
  userId: string;
  username: string;
  status: 'ACTIVE' | 'INACTIVE' | 'LOCKED';
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

/** The temporary password is returned ONCE (never stored in clear, logged or audited). */
export interface AccountCreatedResponse {
  account: PersonAccountDto;
  temporaryPassword: string;
}

/** Staff may only switch a person's account on or off (LOCKED comes from failed logins). */
export const AccountStatusSchema = z.object({ status: z.enum(['ACTIVE', 'INACTIVE']) }).strict();
export type AccountStatusData = z.output<typeof AccountStatusSchema>;
