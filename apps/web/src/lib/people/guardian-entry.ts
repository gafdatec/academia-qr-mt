import {
  type DocumentTypeName,
  type GuardianCreateInput,
  isValidDocument,
  type StudentGuardianInput,
} from '@alq/shared';
import { z } from 'zod';
import { emailField, optionalTextField, textField } from '@/lib/validation/fields';
import {
  checkDocument,
  documentNumberField,
  documentTypeField,
  phoneField,
  relationshipField,
  requiredConsentField,
} from './person-fields';

/**
 * One guardian for a student (create student, add guardian). The admin first looks the
 * document up (`GET /guardians/lookup`): found → linked as EXISTING by document (ids are never
 * sent, B6); not found → NEW with full data and the Ley 29733 data consent.
 */
export type GuardianEntryMode = 'pending' | 'existing' | 'new';

/** Data of a NEW guardian (mirrors the shared `GuardianCreateSchema`). */
export const newGuardianSchema = z
  .object({
    firstName: textField('los nombres', 2, 80),
    lastName: textField('los apellidos', 2, 80),
    documentType: documentTypeField,
    documentNumber: documentNumberField,
    phone: phoneField,
    email: emailField,
    address: optionalTextField(5, 200),
    notifyByEmail: z.boolean(),
    dataConsent: requiredConsentField,
    imageConsent: z.boolean(),
  })
  .superRefine((value, ctx) => checkDocument(value, ctx));

const NEW_FIELDS = [
  'firstName',
  'lastName',
  'documentType',
  'documentNumber',
  'phone',
  'email',
  'address',
  'notifyByEmail',
  'dataConsent',
  'imageConsent',
] as const;

const rawEntry = z.object({
  mode: z.enum(['pending', 'existing', 'new']),
  /** Name answered by the lookup (shown to confirm the person, never sent). */
  foundName: z.string(),
  documentType: documentTypeField,
  documentNumber: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string(),
  email: z.string(),
  address: z.string(),
  notifyByEmail: z.boolean(),
  dataConsent: z.boolean(),
  imageConsent: z.boolean(),
  /** Checked in `superRefine` (not here) so its error shows together with the others. */
  relationship: z.string(),
  receivesNotifications: z.boolean(),
  isPrimary: z.boolean(),
});
type RawEntry = z.output<typeof rawEntry>;

function pickNew(value: RawEntry) {
  return Object.fromEntries(NEW_FIELDS.map((key) => [key, value[key]]));
}

export const guardianEntrySchema = rawEntry
  .superRefine((value, ctx) => {
    const relationship = relationshipField.safeParse(value.relationship);
    if (!relationship.success) {
      ctx.addIssue({ code: 'custom', path: ['relationship'], message: 'Elige el parentesco.' });
    }
    if (value.mode === 'new') {
      const parsed = newGuardianSchema.safeParse(pickNew(value));
      for (const issue of parsed.success ? [] : parsed.error.issues) {
        ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
      }
      return;
    }
    const number = documentNumberField.safeParse(value.documentNumber);
    if (!number.success) {
      const message = number.error.issues[0]?.message ?? 'Revisa el documento.';
      ctx.addIssue({ code: 'custom', path: ['documentNumber'], message });
      return;
    }
    checkDocument({ documentType: value.documentType, documentNumber: number.data }, ctx);
    if (value.mode === 'pending') {
      ctx.addIssue({
        code: 'custom',
        path: ['documentNumber'],
        message: 'Busca al apoderado por su documento antes de continuar.',
      });
    }
  })
  .transform((value): StudentGuardianInput => {
    const link = {
      relationship: relationshipField.parse(value.relationship),
      isPrimary: value.isPrimary,
      receivesNotifications: value.receivesNotifications,
    };
    if (value.mode === 'new') {
      const guardian: GuardianCreateInput = newGuardianSchema.parse(pickNew(value));
      return { mode: 'new', guardian, ...link };
    }
    return {
      mode: 'existing',
      documentType: value.documentType,
      documentNumber: documentNumberField.parse(value.documentNumber),
      ...link,
    };
  });
export type GuardianEntryInput = z.input<typeof guardianEntrySchema>;
export type GuardianEntryData = z.output<typeof guardianEntrySchema>;

export function emptyGuardianEntry(over: Partial<GuardianEntryInput> = {}): GuardianEntryInput {
  return {
    mode: 'pending',
    foundName: '',
    documentType: 'DNI',
    documentNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    address: '',
    notifyByEmail: true,
    dataConsent: false,
    imageConsent: false,
    relationship: '',
    receivesNotifications: true,
    isPrimary: false,
    ...over,
  };
}

/** Document typed in the entry, normalized for the lookup; `null` while it is not valid. */
export function lookupDocument(
  documentType: DocumentTypeName,
  documentNumber: string,
): { documentType: DocumentTypeName; documentNumber: string } | null {
  const number = documentNumberField.safeParse(documentNumber);
  if (!number.success || !isValidDocument(documentType, number.data)) return null;
  return { documentType, documentNumber: number.data };
}
