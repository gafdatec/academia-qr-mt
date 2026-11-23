import { describe, expect, it, vi } from 'vitest';
import { CACHE_WARN_INTERVAL_MS, describeError, ThrottledWarn } from './throttled-warn.js';

const redisError = (message: string, code = 'ECONNREFUSED') =>
  Object.assign(new Error(message), { name: 'ReplyError', code });

describe('ThrottledWarn (B20, audit B17-A MEDIO-02)', () => {
  it('logs the first error of each operation, then at most one per interval with a count', () => {
    let now = 1_000;
    const logger = { warn: vi.fn() };
    const w = new ThrottledWarn(logger, 'cache sub:state', () => now);
    w.warn('read', redisError('down'), 'reading Postgres');
    w.warn('read', redisError('down'), 'reading Postgres');
    w.warn('read', redisError('down'), 'reading Postgres');
    w.warn('write', redisError('down'), 'next time'); // another operation: own slot
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenNthCalledWith(
      1,
      'cache sub:state read failed (ReplyError:ECONNREFUSED): reading Postgres',
    );
    now += CACHE_WARN_INTERVAL_MS;
    w.warn('read', redisError('down'), 'reading Postgres');
    expect(logger.warn).toHaveBeenLastCalledWith(
      'cache sub:state read failed (ReplyError:ECONNREFUSED): reading Postgres; 2 similar error(s) skipped',
    );
  });

  it('never logs the error message (it may echo cached data)', () => {
    const logger = { warn: vi.fn() };
    new ThrottledWarn(logger, 'cache x').warn('read', new SyntaxError('{"dni":"70000001"'), 'pg');
    expect(String(logger.warn.mock.calls[0]?.[0])).not.toContain('70000001');
    expect(describeError(new SyntaxError('x'))).toBe('SyntaxError:n/a');
    expect(describeError('boom')).toBe('non-error');
  });
});
