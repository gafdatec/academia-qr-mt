import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_KEY } from '../../common/rate-limit/rate-limit.guard.js';
import { UsersController } from './users.controller.js';

describe('UsersController rate limits (B14, B5 finding)', () => {
  const limitOf = (method: keyof UsersController) =>
    Reflect.getMetadata(RATE_LIMIT_KEY, UsersController.prototype[method]) as
      | { name: string; limit: number; by?: string }
      | undefined;

  it('limits every write per admin', () => {
    for (const method of ['create', 'update', 'remove', 'restore', 'unlock'] as const) {
      expect(limitOf(method), method).toMatchObject({
        name: 'users-write',
        limit: 120,
        by: 'user',
      });
    }
  });

  it('keeps the stricter password reset limit and leaves reads alone', () => {
    expect(limitOf('resetPassword')).toMatchObject({ name: 'admin-password-reset', limit: 10 });
    expect(limitOf('list')).toBeUndefined();
    expect(limitOf('get')).toBeUndefined();
  });
});
