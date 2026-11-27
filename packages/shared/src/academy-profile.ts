import { z } from 'zod';
import type { CustomerDocumentType } from './license.js';

/**
 * Academy legal profile (B17, decisions 37–38): who signs the contract with Gafda. Formats are
 * validated here (RUC módulo 11, DNI 8 digits, CE format); the identity itself is confirmed by
 * Gafda against the payment. F32 fix 1 (user, 27-nov-2026): the DNI check character is no longer
 * asked (most people do not remember it); if a client still sends it, it must match.
 */
export const CUSTOMER_TYPES = ['PERSON', 'PERSON_WITH_RUC', 'COMPANY'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const PERSON_DOCUMENT_TYPES = ['DNI', 'CE'] as const;
export type PersonDocumentType = (typeof PERSON_DOCUMENT_TYPES)[number];

/** Receipt Gafda issues to each customer type (display only). */
export const RECEIPT_BY_CUSTOMER_TYPE: Readonly<Record<CustomerType, string>> = {
  PERSON: 'boleta',
  PERSON_WITH_RUC: 'factura o boleta',
  COMPANY: 'factura',
};

const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

/** SUNAT RUC: 11 digits, valid prefix and módulo 11 check digit. */
export function isValidRuc(ruc: string): boolean {
  if (!/^(10|15|17|20)\d{9}$/.test(ruc)) return false;
  const sum = RUC_WEIGHTS.reduce((acc, w, i) => acc + w * Number(ruc[i]), 0);
  const check = (11 - (sum % 11)) % 10;
  return check === Number(ruc[10]);
}

const DNI_WEIGHTS = [3, 2, 7, 6, 5, 4, 3, 2] as const;
const DNI_DIGITS = '67890112345';
const DNI_LETTERS = 'KABCDEFGHIJ';

/**
 * Check character printed after the DNI number (RENIEC). Cards print either the digit or the
 * letter of the same position, so both are returned.
 */
export function dniCheckCharacters(dni: string): { digit: string; letter: string } | null {
  if (!/^\d{8}$/.test(dni)) return null;
  const sum = DNI_WEIGHTS.reduce((acc, w, i) => acc + w * Number(dni[i]), 0);
  const index = (11 - (sum % 11)) % 11;
  return { digit: DNI_DIGITS[index] ?? '', letter: DNI_LETTERS[index] ?? '' };
}

export function isValidDniCheck(dni: string, check: string): boolean {
  const expected = dniCheckCharacters(dni);
  const given = check.trim().toUpperCase();
  return expected !== null && (given === expected.digit || given === expected.letter);
}

/** Carné de extranjería: 9 to 12 letters or digits (format only). */
export function isValidCe(ce: string): boolean {
  return /^[0-9A-Z]{9,12}$/.test(ce);
}

const upper = (max: number) =>
  z
    .string()
    .max(40)
    .transform((v) => v.toUpperCase().replaceAll(/[\s.-]/g, ''))
    .pipe(z.string().max(max));

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const AcademyProfileInputSchema = z
  .object({
    customerType: z.enum(CUSTOMER_TYPES),
    /** Razón social (company) or full name of the person. */
    legalName: text(3, 200),
    /** PERSON only: DNI or CE. The others always use RUC. */
    documentType: z.enum(['DNI', 'CE', 'RUC']),
    documentNumber: upper(12),
    /** DNI only, optional: check character printed on the card (validated when sent). */
    documentCheck: upper(1).optional(),
    address: text(10, 300),
    /** COMPANY only. */
    representativeName: text(5, 200).optional(),
    representativeDocumentType: z.enum(PERSON_DOCUMENT_TYPES).optional(),
    representativeDocumentNumber: upper(12).optional(),
    representativeDocumentCheck: upper(1).optional(),
    email: z.email().max(160),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{7,20}$/, { message: 'must be a phone number' }),
  })
  .strict()
  .superRefine((p, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    checkPersonDocument(
      p.customerType,
      p.documentType,
      p.documentNumber,
      p.documentCheck,
      'document',
      issue,
    );
    const rep = [
      p.representativeName,
      p.representativeDocumentType,
      p.representativeDocumentNumber,
    ];
    if (p.customerType !== 'COMPANY') {
      if (rep.some((v) => v !== undefined) || p.representativeDocumentCheck !== undefined) {
        issue('representativeName', 'only companies have a legal representative');
      }
      return;
    }
    if (!p.representativeName) issue('representativeName', 'is required for a company');
    if (!p.representativeDocumentType || !p.representativeDocumentNumber) {
      issue('representativeDocumentNumber', 'is required for a company');
      return;
    }
    checkIdentity(
      p.representativeDocumentType,
      p.representativeDocumentNumber,
      p.representativeDocumentCheck,
      'representativeDocument',
      issue,
    );
  });
export type AcademyProfileInput = z.output<typeof AcademyProfileInputSchema>;

type Issue = (path: string, message: string) => void;

function checkPersonDocument(
  type: CustomerType,
  docType: CustomerDocumentType,
  number: string,
  check: string | undefined,
  prefix: string,
  issue: Issue,
): void {
  if (type === 'PERSON') {
    if (docType === 'RUC') {
      issue(`${prefix}Type`, 'a person without RUC uses DNI or CE');
      return;
    }
    checkIdentity(docType, number, check, prefix, issue);
    return;
  }
  const prefixDigits = type === 'COMPANY' ? '20' : '10';
  if (docType !== 'RUC') issue(`${prefix}Type`, 'must be RUC');
  else if (!number.startsWith(prefixDigits) || !isValidRuc(number)) {
    issue(`${prefix}Number`, `must be a valid RUC starting with ${prefixDigits}`);
  }
  if (check !== undefined) issue(`${prefix}Check`, 'only for DNI');
}

function checkIdentity(
  docType: PersonDocumentType,
  number: string,
  check: string | undefined,
  prefix: string,
  issue: Issue,
): void {
  if (docType === 'CE') {
    if (!isValidCe(number)) issue(`${prefix}Number`, 'must be 9 to 12 letters or digits');
    if (check !== undefined) issue(`${prefix}Check`, 'only for DNI');
    return;
  }
  if (!/^\d{8}$/.test(number)) {
    issue(`${prefix}Number`, 'must be 8 digits');
    return;
  }
  if (check && !isValidDniCheck(number, check)) {
    issue(`${prefix}Check`, 'does not match the DNI number (check for a typo)');
  }
}

/** `GET /academy-profile` (null fields until the SYSTEM_ADMIN fills it in). */
export interface AcademyProfileDto {
  customerType: CustomerType;
  legalName: string;
  documentType: CustomerDocumentType;
  documentNumber: string;
  address: string;
  representativeName: string | null;
  representativeDocumentType: PersonDocumentType | null;
  representativeDocumentNumber: string | null;
  email: string;
  phone: string;
  /** Receipt Gafda issues (boleta / factura). */
  receipt: string;
  updatedAt: string;
  updatedBy: { id: string; firstName: string; lastName: string } | null;
}

/** Text used in the documents for an identity document: "DNI N.º 12345678". */
export function documentLabel(type: string, number: string): string {
  return `${type} N.º ${number}`;
}
