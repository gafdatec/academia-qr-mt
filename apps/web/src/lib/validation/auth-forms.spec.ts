import {
  ChangePasswordSchema,
  LoginSchema,
  PasswordSchema,
  ResetPasswordSchema,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  changePasswordFormSchema,
  forgotPasswordFormSchema,
  isResetTokenShape,
  loginFormSchema,
  newPasswordField,
  resetPasswordFormSchema,
} from './auth-forms';

const PASSWORDS = [
  '',
  'short',
  'aaaaaaaaaaaa',
  'abcabcabcabc',
  ' Leading-pass-1',
  'Trailing-pass-1 ',
  'Buena-Clave-2026',
  'Ñandú y cóndor 9',
  'x'.repeat(129),
  `Ab1-${'z'.repeat(124)}`,
];

describe('form schemas mirror the API schemas', () => {
  it.each(PASSWORDS)('new password %j: form and API agree', (value) => {
    expect(newPasswordField.safeParse(value).success).toBe(PasswordSchema.safeParse(value).success);
  });

  it('login accepted by the form is accepted by the API', () => {
    for (const username of ['ab', 'abc', ' Admin@ALQ.test ', '70000001']) {
      const form = loginFormSchema.safeParse({ username, password: 'x' });
      if (form.success) expect(LoginSchema.safeParse(form.data).success).toBe(true);
    }
    expect(loginFormSchema.safeParse({ username: 'ab', password: 'x' }).success).toBe(false);
  });

  it('change and reset payloads built from the forms pass the API schemas', () => {
    const change = changePasswordFormSchema.parse({
      currentPassword: 'Temporal-123',
      newPassword: 'Buena-Clave-2026',
      confirmPassword: 'Buena-Clave-2026',
    });
    expect(
      ChangePasswordSchema.safeParse({
        currentPassword: change.currentPassword,
        newPassword: change.newPassword,
      }).success,
    ).toBe(true);
    const reset = resetPasswordFormSchema.parse({
      newPassword: 'Buena-Clave-2026',
      confirmPassword: 'Buena-Clave-2026',
    });
    expect(
      ResetPasswordSchema.safeParse({ token: 'a'.repeat(43), newPassword: reset.newPassword })
        .success,
    ).toBe(true);
  });
});

describe('Spanish messages', () => {
  it('reports mismatched confirmation and reused password', () => {
    const mismatch = resetPasswordFormSchema.safeParse({
      newPassword: 'Buena-Clave-2026',
      confirmPassword: 'Otra-Clave-2026',
    });
    expect(mismatch.error?.issues[0]).toMatchObject({
      path: ['confirmPassword'],
      message: 'Las contraseñas no coinciden.',
    });
    const reused = changePasswordFormSchema.safeParse({
      currentPassword: 'Buena-Clave-2026',
      newPassword: 'Buena-Clave-2026',
      confirmPassword: 'Buena-Clave-2026',
    });
    expect(reused.error?.issues.map((i) => i.message)).toContain(
      'La nueva contraseña debe ser distinta de la actual.',
    );
  });

  it('validates the forgot-password email', () => {
    expect(
      forgotPasswordFormSchema.safeParse({ email: 'no-es-correo' }).error?.issues[0]?.message,
    ).toBe('Ingresa un correo electrónico válido.');
    expect(forgotPasswordFormSchema.parse({ email: ' rosa@example.com ' }).email).toBe(
      'rosa@example.com',
    );
  });
});

describe('isResetTokenShape', () => {
  it('accepts 43 base64url chars only', () => {
    expect(isResetTokenShape('A'.repeat(43))).toBe(true);
    expect(isResetTokenShape('A'.repeat(42))).toBe(false);
    expect(isResetTokenShape(`${'A'.repeat(42)}=`)).toBe(false);
    expect(isResetTokenShape(null)).toBe(false);
  });
});
