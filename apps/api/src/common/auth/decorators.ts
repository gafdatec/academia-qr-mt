import type { PermissionAction, Resource } from '@alq/shared';
import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import {
  type AccessContext,
  type AuthenticatedRequest,
  getAccessContext,
} from './access-context.js';

export const PUBLIC_KEY = 'alq:public';
export const SELF_SERVICE_KEY = 'alq:self-service';
export const PERMISSION_KEY = 'alq:permission';
export const REQUIRE_SITE_KEY = 'alq:require-site';
export const ALLOW_SUSPENDED_KEY = 'alq:allow-suspended';
export const WITHOUT_ACADEMY_KEY = 'alq:without-academy';
export const POOL_JOB_KEY = 'alq:pool-job';

/** No authentication (login, refresh, health...). Everything else requires a session. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * The route acts on the caller's own account (me, change password, logout). Any authenticated
 * role may use it, also read-only roles and users that must still change their password.
 */
export const SelfService = () => SetMetadata(SELF_SERVICE_KEY, true);

export interface PermissionRequirement {
  resource: Resource;
  action: PermissionAction;
}

/**
 * Required on every non-public, non-self-service route (default deny). Checked against the
 * shared permission matrix (`@alq/shared` PERMISSIONS).
 */
export const Permission = (resource: Resource, action: PermissionAction) =>
  SetMetadata(PERMISSION_KEY, { resource, action } satisfies PermissionRequirement);

/** The route needs one active site (x-site-id, or the single site of a SITE_ADMIN). */
export const RequireSite = () => SetMetadata(REQUIRE_SITE_KEY, true);

/**
 * B17: the route stays open for staff while the subscription is SUSPENDED ("Mi plan": status,
 * license activation, academy profile and legal documents). Public and self-service routes are
 * always open; families are never blocked.
 */
export const AllowWhenSuspended = () => SetMetadata(ALLOW_SUSPENDED_KEY, true);

/** B40: the route answers without an academy (health checks of the platform, no subdomain). */
export const WithoutAcademy = () => SetMetadata(WITHOUT_ACADEMY_KEY, true);

/**
 * B41: scheduled job (`POST /cron/*`, authenticated with CRON_SECRET). In a pool it may come
 * without `X-Academy` and then runs for every academy (AcademyJobs). A wrong subdomain is still 404.
 */
export const PoolJob = () => SetMetadata(POOL_JOB_KEY, true);

/** Injects the {@link AccessContext} of the authenticated caller. */
export const Ctx = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessContext =>
    getAccessContext(context.switchToHttp().getRequest<AuthenticatedRequest>()),
);
