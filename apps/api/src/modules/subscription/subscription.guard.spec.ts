import type { UserRole } from '@alq/shared';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { ALLOW_SUSPENDED_KEY, PUBLIC_KEY, SELF_SERVICE_KEY } from '../../common/auth/decorators.js';
import { SubscriptionGuard } from './subscription.guard.js';
import type { SubscriptionService } from './subscription.service.js';

function guard(state: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'SUSPENDED') {
  const stateNow = vi
    .fn()
    .mockResolvedValue({ state, reason: 'PAYMENT', accessUntil: '2026-12-22' });
  return {
    stateNow,
    run: (role: UserRole | null, meta: string[] = []) => {
      const reflector = new Reflector();
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
        meta.includes(key as string),
      );
      const context = {
        getHandler: () => () => undefined,
        getClass: () => class {},
        switchToHttp: () => ({ getRequest: () => ({ auth: role ? { role } : undefined }) }),
      } as unknown as ExecutionContext;
      const g = new SubscriptionGuard(reflector, { stateNow } as unknown as SubscriptionService);
      return g.canActivate(context);
    },
  };
}

describe('SubscriptionGuard (B17, decision 35)', () => {
  it('suspended staff get 402 SUBSCRIPTION_SUSPENDED with the reason', async () => {
    for (const role of ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const) {
      const error = await guard('SUSPENDED')
        .run(role)
        .catch((e: unknown) => e);
      expect(error).toMatchObject({
        code: 'SUBSCRIPTION_SUSPENDED',
        extensions: { reason: 'PAYMENT', accessUntil: '2026-12-22' },
      });
      expect((error as { getStatus: () => number }).getStatus()).toBe(402);
    }
  });

  it('families, public, self-service and "Mi plan" routes are never blocked', async () => {
    const g = guard('SUSPENDED');
    expect(await g.run('GUARDIAN')).toBe(true);
    expect(await g.run('STUDENT')).toBe(true);
    expect(await g.run(null)).toBe(true);
    for (const key of [PUBLIC_KEY, SELF_SERVICE_KEY, ALLOW_SUSPENDED_KEY]) {
      expect(await g.run('SITE_ADMIN', [key])).toBe(true);
    }
    // families and open routes never even read the state
    expect(g.stateNow).not.toHaveBeenCalled();
  });

  it('trial, active and grace let the staff in', async () => {
    for (const state of ['TRIAL', 'ACTIVE', 'GRACE'] as const) {
      expect(await guard(state).run('SITE_ADMIN')).toBe(true);
    }
  });
});
