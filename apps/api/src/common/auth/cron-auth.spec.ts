import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../errors/app.exception.js';
import { assertCronSecret, type CronSecrets } from './cron-auth.js';

const NEW = 'new-cron-secret-0123456789abcdefghijklmnop';
const OLD = 'old-cron-secret-0123456789abcdefghijklmnop';
const bearer = (secret: string) => `Bearer ${secret}`;

const codeOf = (secrets: CronSecrets, header: string | undefined) => {
  try {
    assertCronSecret(secrets, header, 'cron/test');
  } catch (error) {
    return error instanceof AppException ? error.code : 'other';
  }
  return 'OK';
};

afterEach(() => vi.restoreAllMocks());

/** B10 cron credentials + B20 rotation with `CRON_SECRET_PREVIOUS`. */
describe('assertCronSecret', () => {
  it('503 when no secret is configured, even with a header', () => {
    expect(codeOf({}, bearer(NEW))).toBe('SERVICE_UNAVAILABLE');
    expect(codeOf({ CRON_SECRET_PREVIOUS: OLD }, bearer(OLD))).toBe('SERVICE_UNAVAILABLE');
  });

  it('accepts only the current secret when no rotation is in progress', () => {
    const secrets = { CRON_SECRET: NEW };
    expect(codeOf(secrets, bearer(NEW))).toBe('OK');
    for (const header of [bearer(OLD), NEW, `Basic ${NEW}`, bearer(''), undefined]) {
      expect(codeOf(secrets, header)).toBe('UNAUTHORIZED');
    }
  });

  it('during a rotation accepts both secrets and warns (job name only) for the old one', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const secrets = { CRON_SECRET: NEW, CRON_SECRET_PREVIOUS: OLD };
    expect(codeOf(secrets, bearer(NEW))).toBe('OK');
    expect(warn).not.toHaveBeenCalled();
    expect(codeOf(secrets, bearer(OLD))).toBe('OK');
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain('cron/test');
    expect(line).toContain('CRON_SECRET_PREVIOUS');
    expect(line).not.toContain(OLD);
    expect(codeOf(secrets, bearer('another-secret-0123456789abcdefghijklmn'))).toBe('UNAUTHORIZED');
  });
});
