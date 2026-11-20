import { describe, expect, it } from 'vitest';
import {
  AuditLogQuerySchema,
  ChangePasswordSchema,
  LoginSchema,
  PasswordSchema,
  RegisterDeviceSchema,
  ResetPasswordSchema,
} from './auth.js';

describe('auth schemas', () => {
  it('normalizes the username (trim + lowercase)', () => {
    expect(LoginSchema.parse({ username: '  Admin@Example.COM ', password: 'x' }).username).toBe(
      'admin@example.com',
    );
  });

  it('enforces the password policy when setting a password', () => {
    expect(PasswordSchema.safeParse('short').success).toBe(false);
    expect(PasswordSchema.safeParse('aaaaaaaaaaaa').success).toBe(false);
    expect(PasswordSchema.safeParse(' leading-space-pw').success).toBe(false);
    expect(PasswordSchema.safeParse('Academia-2026!').success).toBe(true);
  });

  it('rejects a new password equal to the current one', () => {
    const r = ChangePasswordSchema.safeParse({
      currentPassword: 'Academia-2026!',
      newPassword: 'Academia-2026!',
    });
    expect(r.success).toBe(false);
  });

  it('accepts only 43-char base64url reset tokens', () => {
    const ok = 'A'.repeat(43);
    expect(
      ResetPasswordSchema.safeParse({ token: ok, newPassword: 'Academia-2026!' }).success,
    ).toBe(true);
    expect(
      ResetPasswordSchema.safeParse({ token: `${ok}=`, newPassword: 'Academia-2026!' }).success,
    ).toBe(false);
  });

  it('requires UUID v7 device ids', () => {
    expect(
      RegisterDeviceSchema.safeParse({ id: '0190f1d2-8a6b-7c3d-9e4f-0a1b2c3d4e5f', label: 'Cel' })
        .success,
    ).toBe(true);
    expect(
      RegisterDeviceSchema.safeParse({ id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479', label: 'Cel' })
        .success,
    ).toBe(false);
  });

  it('coerces audit pagination and rejects odd entity names', () => {
    expect(AuditLogQuerySchema.parse({ page: '2' })).toMatchObject({ page: 2, pageSize: 25 });
    expect(AuditLogQuerySchema.safeParse({ entity: "user'; drop" }).success).toBe(false);
  });
});
