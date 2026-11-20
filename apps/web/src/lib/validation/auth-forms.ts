import { AUTH_POLICY } from '@alq/shared';
import { z } from 'zod';

/**
 * Form schemas with Spanish (Peru) messages. They mirror the shared API schemas
 * (`LoginSchema`, `PasswordSchema`, …) and are tested against them: anything a form accepts,
 * the API accepts too. The API still validates everything (never trust the browser).
 */

const required = (label: string) => `Ingresa ${label}.`;

export const newPasswordField = z
  .string()
  .min(AUTH_POLICY.passwordMinLength, {
    message: `Usa al menos ${AUTH_POLICY.passwordMinLength} caracteres.`,
  })
  .max(AUTH_POLICY.passwordMaxLength, {
    message: `Usa como máximo ${AUTH_POLICY.passwordMaxLength} caracteres.`,
  })
  .refine((value) => value.trim().length === value.length, {
    message: 'No puede empezar ni terminar con espacios.',
  })
  .refine((value) => new Set(value).size >= 4, {
    message: 'Es demasiado simple: combina letras, números o símbolos distintos.',
  });

export const loginFormSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, { message: required('tu usuario') })
    .min(3, { message: 'El usuario tiene al menos 3 caracteres.' })
    .max(120, { message: 'El usuario es demasiado largo.' }),
  password: z
    .string()
    .min(1, { message: required('tu contraseña') })
    .max(AUTH_POLICY.passwordMaxLength, { message: 'La contraseña es demasiado larga.' }),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const forgotPasswordFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, { message: required('tu correo electrónico') })
    .max(160, { message: 'El correo es demasiado largo.' })
    .pipe(z.email({ message: 'Ingresa un correo electrónico válido.' })),
});
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;

const confirmMatches = <T extends { newPassword: string; confirmPassword: string }>(v: T) =>
  v.newPassword === v.confirmPassword;
const confirmIssue = { path: ['confirmPassword'], message: 'Las contraseñas no coinciden.' };

export const resetPasswordFormSchema = z
  .object({
    newPassword: newPasswordField,
    confirmPassword: z.string().min(1, { message: 'Repite la nueva contraseña.' }),
  })
  .refine(confirmMatches, confirmIssue);
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export const changePasswordFormSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, { message: required('tu contraseña actual') })
      .max(AUTH_POLICY.passwordMaxLength, { message: 'La contraseña es demasiado larga.' }),
    newPassword: newPasswordField,
    confirmPassword: z.string().min(1, { message: 'Repite la nueva contraseña.' }),
  })
  .refine(confirmMatches, confirmIssue)
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'La nueva contraseña debe ser distinta de la actual.',
  });
export type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;

/** The reset token travels in the link (`?token=`): 32 random bytes in base64url (B4). */
export function isResetTokenShape(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_-]{43}$/.test(value);
}
