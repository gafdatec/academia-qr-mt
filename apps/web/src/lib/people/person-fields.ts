import {
  DOCUMENT_TYPES,
  type DocumentTypeName,
  GUARDIAN_RELATIONSHIPS,
  isValidDocument,
  limaToday,
} from '@alq/shared';
import { z } from 'zod';

/**
 * Spanish (Peru) fields for people (B6). They mirror `@alq/shared` (`DocumentNumberSchema`,
 * `documentPairOk`, `IsoDateSchema`, `PhoneSchema`); the form specs prove form ⊆ API.
 */

export const documentTypeField = z.enum(DOCUMENT_TYPES, {
  message: 'Elige el tipo de documento.',
});

/** Trimmed and uppercased like the API; the per-type rule is checked with `checkDocument`. */
export const documentNumberField = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, { message: 'Ingresa el número de documento.' })
  .regex(/^[A-Z0-9]{4,20}$/, { message: 'Usa solo letras y números, sin espacios.' });

export const DOCUMENT_RULES: Record<DocumentTypeName, string> = {
  DNI: 'El DNI tiene 8 dígitos.',
  CE: 'El carné de extranjería tiene de 8 a 12 letras o números.',
  PASSPORT: 'El pasaporte tiene de 6 a 12 letras o números.',
  OTHER: 'Usa de 4 a 20 letras o números.',
};

/** Object-level document rule (DNI = 8 digits…), reported on `<prefix>documentNumber`. */
export function checkDocument(
  value: { documentType: DocumentTypeName; documentNumber: string },
  ctx: z.RefinementCtx,
  path: (string | number)[] = [],
): void {
  if (!isValidDocument(value.documentType, value.documentNumber)) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'documentNumber'],
      message: DOCUMENT_RULES[value.documentType],
    });
  }
}

/** Required phone: "964 123 456" is sent as "964123456" (shared `PhoneSchema`). */
export const phoneField = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(
    z
      .string()
      .min(1, { message: 'Ingresa el celular.' })
      .regex(/^\+?[0-9]{6,15}$/, {
        message: 'Usa solo números (6 a 15 dígitos, puede empezar con +).',
      }),
  );

/** `<input type="date">` value (YYYY-MM-DD), a real calendar date not before `min`. */
export function dateField(label: string, min: string, options: { notFuture?: boolean } = {}) {
  return z
    .string()
    .min(1, { message: `Ingresa ${label}.` })
    .pipe(z.iso.date({ message: 'Usa una fecha válida.' }))
    .refine((d) => d >= min, { message: 'La fecha es demasiado antigua.' })
    .refine((d) => !options.notFuture || d <= limaToday(), {
      message: 'La fecha no puede ser futura.',
    });
}

export const birthDateField = dateField('la fecha de nacimiento', '1950-01-01', {
  notFuture: true,
});
export const enrollmentDateField = dateField('la fecha de inscripción', '2000-01-01');

/** Same rule as the API: the birth date is before the enrollment date. */
export function checkBirthBeforeEnrollment(
  value: { birthDate: string; enrollmentDate: string },
  ctx: z.RefinementCtx,
): void {
  if (value.birthDate && value.enrollmentDate && value.birthDate >= value.enrollmentDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['birthDate'],
      message: 'Debe ser anterior a la fecha de inscripción.',
    });
  }
}

/** The select starts empty (`''`): the user must choose. */
export const relationshipField = z
  .string()
  .pipe(z.enum(GUARDIAN_RELATIONSHIPS, { message: 'Elige el parentesco.' }));

/** Checkbox that must be ticked (Ley 29733 data consent) → `true` literal for the API. */
export const requiredConsentField = z
  .boolean()
  .refine((value) => value, {
    message: 'Sin esta autorización no podemos registrar al apoderado.',
  })
  .transform((): true => true);
