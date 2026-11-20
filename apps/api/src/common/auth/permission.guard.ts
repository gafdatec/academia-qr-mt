import { can, READ_ONLY_ROLES } from '@alq/shared';
import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../errors/app.exception.js';
import { type AuthenticatedRequest, getAccessContext } from './access-context.js';
import {
  PERMISSION_KEY,
  type PermissionRequirement,
  PUBLIC_KEY,
  SELF_SERVICE_KEY,
} from './decorators.js';
import { SAFE_METHODS } from './request-meta.js';

/** The one write action a read-only role may be granted by the matrix (B13). */
const READ_ONLY_EXCEPTION = 'remind';

function metadata<T>(reflector: Reflector, key: string, context: ExecutionContext): T | undefined {
  return reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
}

/**
 * Global guard #4 — role check against the shared matrix. DEFAULT DENY: a protected route
 * without `@Permission()` or `@SelfService()` answers 403 (and logs the developer mistake).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (metadata<boolean>(this.reflector, PUBLIC_KEY, context)) return true;
    if (metadata<boolean>(this.reflector, SELF_SERVICE_KEY, context)) return true;

    const ctx = getAccessContext(context.switchToHttp().getRequest<AuthenticatedRequest>());
    const required = metadata<PermissionRequirement>(this.reflector, PERMISSION_KEY, context);
    if (!required) {
      this.logger.error(
        `route without @Permission/@SelfService: ${context.getClass().name}.${context.getHandler().name}`,
      );
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    if (!can(ctx.role, required.resource, required.action)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
        detail: 'Your role does not allow this action.',
      });
    }
    return true;
  }
}

/**
 * Global guard #3 — GENERAL_ADMIN never writes (defense in depth: even a route that declared a
 * too-broad permission cannot be used to modify data). Self-service routes stay allowed.
 * B13 (client decision of 16-nov-2026): the ONLY exception is a route that declares the `remind`
 * action (send debt reminders by email); the matrix still decides who has that action.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (metadata<boolean>(this.reflector, PUBLIC_KEY, context)) return true;
    if (metadata<boolean>(this.reflector, SELF_SERVICE_KEY, context)) return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const ctx = getAccessContext(req);
    const required = metadata<PermissionRequirement>(this.reflector, PERMISSION_KEY, context);
    if (required?.action === READ_ONLY_EXCEPTION) return true;
    if (READ_ONLY_ROLES.includes(ctx.role) && !SAFE_METHODS.has(req.method)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'READ_ONLY_ROLE', {
        detail: 'Your role has read-only access.',
      });
    }
    return true;
  }
}
