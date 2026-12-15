// B39 (ADR-0001 §4) · the academy (tenant) a piece of work runs for.
//
// One AsyncLocalStorage per process. The API opens a scope per HTTP request (the deployment
// academy until the caller's session says otherwise, B40: the subdomain) and around work that
// runs outside a request (boot tasks). Everything that talks to the database through
// `createTenantPrismaClient` reads the scope:
//   · the pg pool sets `app.academy_id` on the connection before every query/transaction, so
//     RLS (policies `alq_tenant`, role alq_app without BYPASSRLS) only shows that academy;
//   · the Prisma extension adds `academyId` to every where/data and fails without a scope.
// A scope marked global (`runGlobal`) has no academy: the database then falls back to the only
// academy of a dedicated deployment and refuses with two or more (pool → B41 uses alq_ops).
import { AsyncLocalStorage } from 'node:async_hooks';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AcademyScope {
  /** The academy (uuid, lowercase) or null for a scope marked global. */
  readonly academyId: string | null;
  /** Why there is no academy (only for global scopes). Shows up in errors and logs. */
  readonly globalReason: string | null;
  /** Once bound (e.g. by the session of the caller) the academy cannot change. */
  readonly bound: boolean;
}

interface MutableScope {
  academyId: string | null;
  globalReason: string | null;
  bound: boolean;
}

/** Code `ACADEMY_CONTEXT` + a short reason; never carries data of another academy. */
export class AcademyContextError extends Error {
  readonly code = 'ACADEMY_CONTEXT';
  constructor(message: string) {
    super(message);
    this.name = 'AcademyContextError';
  }
}

const storage = new AsyncLocalStorage<MutableScope>();
let testFallback: MutableScope | null = null;

function normalize(academyId: string): string {
  if (typeof academyId !== 'string' || !UUID.test(academyId)) {
    throw new AcademyContextError('academy id must be a uuid');
  }
  return academyId.toLowerCase();
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Runs `fn` inside `scope`. A returned thenable is awaited INSIDE the scope: Prisma queries are
 * lazy (they start on `then`), so `runInAcademy(id, () => db.x.findMany())` must not start the
 * query after the scope has been left.
 */
function runScoped<T>(scope: MutableScope, fn: () => T): T {
  return storage.run(scope, () => {
    const result = fn();
    if (isThenable(result)) return (async () => await result)() as T;
    return result;
  });
}

/** Runs `fn` for `academyId`. Nested scopes are allowed (e.g. a boot task per academy). */
export function runInAcademy<T>(academyId: string, fn: () => T): T {
  return runScoped({ academyId: normalize(academyId), globalReason: null, bound: false }, fn);
}

/**
 * Runs `fn` without an academy, on purpose (global catalog, the academy list). Models of an
 * academy refuse to run here; the database answers for the only academy of a dedicated
 * deployment and refuses in a pool.
 */
export function runGlobal<T>(reason: string, fn: () => T): T {
  if (!reason.trim()) throw new AcademyContextError('runGlobal needs a reason');
  return runScoped({ academyId: null, globalReason: reason, bound: false }, fn);
}

/**
 * Opens a request scope with a provisional academy (the deployment's). The returned scope can
 * be bound once to the academy of the caller's session (`bindAcademy`).
 */
export function runInRequestScope<T>(academyId: string | null, fn: () => T): T {
  const scope: MutableScope = {
    academyId: academyId === null ? null : normalize(academyId),
    globalReason: academyId === null ? 'request without a resolved academy' : null,
    bound: false,
  };
  return runScoped(scope, fn);
}

/**
 * Binds the current scope to `academyId` (the academy of the authenticated session). Allowed
 * once; binding again to another academy throws (a request never changes academy).
 */
export function bindAcademy(academyId: string): void {
  const scope = storage.getStore();
  if (!scope) throw new AcademyContextError('no academy scope to bind');
  const id = normalize(academyId);
  if (scope.bound && scope.academyId !== id) {
    throw new AcademyContextError('the academy of this request is already bound');
  }
  scope.academyId = id;
  scope.globalReason = null;
  scope.bound = true;
}

/** The current scope (read-only view) or undefined outside any scope. */
export function currentAcademyScope(): AcademyScope | undefined {
  return storage.getStore() ?? testFallback ?? undefined;
}

/** The academy of the current scope. Throws outside a scope or in a global one. */
export function requireAcademyId(): string {
  const scope = currentAcademyScope();
  if (!scope) throw new AcademyContextError('no academy context (outside a request or task)');
  if (!scope.academyId) {
    throw new AcademyContextError(
      `no academy in this context (global: ${scope.globalReason ?? 'unknown'})`,
    );
  }
  return scope.academyId;
}

/** Value for `app.academy_id` on a connection: the academy or '' (no academy). */
export function academySetting(): string {
  return currentAcademyScope()?.academyId ?? '';
}

/**
 * Tests only (NODE_ENV=test): the scope used when no scope is open, so test code can use the
 * API's client directly (fixtures). Never available in development or production.
 */
export function setTestFallbackAcademy(academyId: string | null): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new AcademyContextError('setTestFallbackAcademy is only available in tests');
  }
  testFallback =
    academyId === null
      ? null
      : { academyId: normalize(academyId), globalReason: null, bound: false };
}
