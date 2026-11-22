import { STAFF_ROLES, type UserRole } from '@alq/shared';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../../common/auth/access-context.js';
import { ALLOW_SUSPENDED_KEY, PUBLIC_KEY, SELF_SERVICE_KEY } from '../../common/auth/decorators.js';
import { AppException } from '../../common/errors/app.exception.js';
import { SubscriptionService } from './subscription.service.js';

const isStaffRole = (role: UserRole) => (STAFF_ROLES as readonly string[]).includes(role);

/**
 * Global guard (after AuthGuard, before the permission checks), decision 35: when the
 * subscription is SUSPENDED the staff only reach "Mi plan" (402 SUBSCRIPTION_SUSPENDED
 * elsewhere). Families (GUARDIAN / STUDENT) are never blocked; public routes (login, health,
 * cron jobs, public legal pages) and self-service routes (own profile, password) stay open.
 * Data is never touched: reactivating gives everything back.
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly subscription: SubscriptionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    for (const key of [PUBLIC_KEY, SELF_SERVICE_KEY, ALLOW_SUSPENDED_KEY]) {
      if (this.reflector.getAllAndOverride<boolean>(key, targets)) return true;
    }
    const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (!auth || !isStaffRole(auth.role)) return true;
    const state = await this.subscription.stateNow();
    if (state.state !== 'SUSPENDED') return true;
    throw new AppException(HttpStatus.PAYMENT_REQUIRED, 'SUBSCRIPTION_SUSPENDED', {
      detail: 'The subscription of the academy is suspended: renew it in "Mi plan".',
      extensions: { reason: state.reason, accessUntil: state.accessUntil },
    });
  }
}
