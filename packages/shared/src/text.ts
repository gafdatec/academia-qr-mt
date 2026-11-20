import { z } from 'zod';

function hasNoControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

/** Human text: trimmed, inner whitespace collapsed, no control characters, length checked. */
export function cleanText(min: number, max: number) {
  return z
    .string()
    .trim()
    .transform((value) => value.replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        .refine(hasNoControlChars, { message: 'must not contain control characters' }),
    );
}

/** Email as stored by the app: trimmed and lowercased. */
export const EmailSchema = z.string().trim().toLowerCase().max(160).pipe(z.email());

/** Phone: digits with optional leading +. */
export const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{6,15}$/, { message: 'must be 6-15 digits' });

/**
 * Boolean query-string flag. Only the literals `true` / `false` are accepted (repeated
 * parameters arrive as arrays and are rejected); absent means `false`.
 */
export const BooleanQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');
