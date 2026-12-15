// B39 (ADR-0001 §4) · the academy (tenant) a piece of work runs for.
//
// One AsyncLocalStorage per process. The API opens a scope per HTTP request (B40: the academy of
// the subdomain in a pool, the deployment's in a dedicated installation; a session of another
// academy is refused, it never changes the scope) and around work outside a request (boot tasks). Everything that talks to the database through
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
  /** Subdomain of the academy when the caller resolved it (B40, pool); null otherwise. */
  readonly slug: string | null;
  /** Commercial name when the caller resolved it (B41, pool: emails, legal texts); else null. */
  readonly name: string | null;
  /** Why there is no academy (only for global scopes). Shows up in errors and logs. */
  readonly globalReason: string | null;
}

/** Code `ACADEMY_CONTEXT` + a short reason; never carries data of another academy. */
export class AcademyContextError extends Error {
  readonly code = 'ACADEMY_CONTEXT';
  constructor(message: string) {
    super(message);
    this.name = 'AcademyContextError';
  }
}

const storage = new AsyncLocalStorage<AcademyScope>();
let testFallback: AcademyScope | null = null;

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
function runScoped<T>(scope: AcademyScope, fn: () => T): T {
  return storage.run(scope, () => {
    const result = fn();
    if (isThenable(result)) return (async () => await result)() as T;
    return result;
  });
}

/**
 * Runs `fn` for `academyId` (`slug` and `name`: needed by links, emails and legal texts in a pool). Nested scopes are
 * allowed (e.g. a boot task per academy); the academy of a scope never changes.
 */
export function runInAcademy<T>(
  academyId: string,
  fn: () => T,
  slug: string | null = null,
  name: string | null = null,
): T {
  return runScoped({ academyId: normalize(academyId), slug, name, globalReason: null }, fn);
}

/**
 * Runs `fn` without an academy, on purpose (global catalog, the academy list). Models of an
 * academy refuse to run here; the database answers for the only academy of a dedicated
 * deployment and refuses in a pool.
 */
export function runGlobal<T>(reason: string, fn: () => T): T {
  if (!reason.trim()) throw new AcademyContextError('runGlobal needs a reason');
  return runScoped({ academyId: null, slug: null, name: null, globalReason: reason }, fn);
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
      : { academyId: normalize(academyId), slug: null, name: null, globalReason: null };
}
