import { z } from 'zod';

/**
 * Reusable form fields with Spanish (Peru) messages. Each mirrors a shared API rule
 * (`cleanText`, `EmailSchema`, `PhoneSchema`…) and the `*.spec.ts` of every form proves that
 * whatever the form accepts, the API accepts too. The API still validates everything.
 */

function hasNoControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

const collapse = (value: string) => value.trim().replace(/\s+/g, ' ');

/**
 * Optional input: `''` → `null`, anything else must pass `inner`. Written as a transform (not
 * a union) so the user sees the inner Spanish message instead of a generic "Invalid input".
 */
export function emptyOr<T>(inner: z.ZodType<T, string>) {
  return z.string().transform((value, ctx): T | null => {
    if (value === '') return null;
    const result = inner.safeParse(value);
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
    }
    return z.NEVER;
  });
}

/** Required text: trimmed, inner whitespace collapsed, min..max characters. */
export function textField(label: string, min: number, max: number) {
  return z
    .string()
    .transform(collapse)
    .pipe(
      z
        .string()
        .min(1, { message: `Ingresa ${label}.` })
        .min(min, { message: `Usa al menos ${min} caracteres.` })
        .max(max, { message: `Usa como máximo ${max} caracteres.` })
        .refine(hasNoControlChars, { message: 'Contiene caracteres no permitidos.' }),
    );
}

/** Optional text: empty → null. */
export function optionalTextField(min: number, max: number) {
  return z
    .string()
    .transform(collapse)
    .pipe(
      emptyOr(
        z
          .string()
          .min(min, { message: `Usa al menos ${min} caracteres.` })
          .max(max, { message: `Usa como máximo ${max} caracteres.` })
          .refine(hasNoControlChars, { message: 'Contiene caracteres no permitidos.' }),
      ),
    );
}

const EMAIL_MESSAGE = 'Ingresa un correo electrónico válido.';
const emailValue = z
  .string()
  .max(160, { message: 'El correo es demasiado largo.' })
  .pipe(z.email({ message: EMAIL_MESSAGE }));

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, { message: 'Ingresa el correo electrónico.' })
  .pipe(emailValue);

export const optionalEmailField = z.string().trim().toLowerCase().pipe(emptyOr(emailValue));

/** Phone typed with spaces or dashes ("964 123 456") is sent as digits ("964123456"). */
export const optionalPhoneField = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(
    emptyOr(
      z.string().regex(/^\+?[0-9]{6,15}$/, {
        message: 'Usa solo números (6 a 15 dígitos, puede empezar con +).',
      }),
    ),
  );

/** Whole number typed in an input (string) within min..max. */
export function intField(label: string, min: number, max: number) {
  return z
    .string()
    .trim()
    .min(1, { message: `Ingresa ${label}.` })
    .regex(/^\d+$/, { message: 'Usa un número entero.' })
    .transform(Number)
    .pipe(
      z
        .int()
        .min(min, { message: `Debe estar entre ${min} y ${max}.` })
        .max(max, { message: `Debe estar entre ${min} y ${max}.` }),
    );
}

/** Optional whole number typed in an input: empty → null, else min..max. */
export function optionalIntField(min: number, max: number) {
  return z
    .string()
    .trim()
    .pipe(
      emptyOr(
        z
          .string()
          .regex(/^\d+$/, { message: 'Usa un número entero.' })
          .transform(Number)
          .pipe(
            z
              .int()
              .min(min, { message: `Debe estar entre ${min} y ${max}.` })
              .max(max, { message: `Debe estar entre ${min} y ${max}.` }),
          ),
      ),
    );
}
