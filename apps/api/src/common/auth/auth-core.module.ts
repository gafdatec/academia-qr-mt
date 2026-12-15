import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SubscriptionGuard } from '../../modules/subscription/subscription.guard.js';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard.js';
import { RateLimitService } from '../rate-limit/rate-limit.service.js';
import { AcademyGuard } from './academy.guard.js';
import { AccessContextLoader } from './access-context.loader.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthGuard } from './auth.guard.js';
import { OriginGuard } from './origin.guard.js';
import { PermissionGuard, ReadOnlyGuard } from './permission.guard.js';
import { SiteScopeGuard } from './site-scope.guard.js';

/**
 * Global guard chain (Nest runs APP_GUARDs in this order):
 * Academy (B40: subdomain) → Origin → Auth (session) → Subscription (B17: suspended staff) → RateLimit → ReadOnly →
 * Permission (matrix) → SiteScope.
 */
@Global()
@Module({
  providers: [
    AccessTokenService,
    AccessContextLoader,
    RateLimitService,
    { provide: APP_GUARD, useClass: AcademyGuard },
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: SubscriptionGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: ReadOnlyGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_GUARD, useClass: SiteScopeGuard },
  ],
  exports: [AccessTokenService, AccessContextLoader, RateLimitService],
})
export class AuthCoreModule {}
