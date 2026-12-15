// B39 (ADR-0001 §4, layer 1: code) · Prisma extension that scopes every model operation of an
// academy table to the academy of the current scope (tenant-context.ts):
//   · where (reads, updates, deletes, upserts, aggregates): `academyId` is added; a where that
//     names another academy is refused;
//   · data (create, createMany, upsert.create): `academyId` is set on scalar data; data with
//     relation inputs keeps the column default (the same academy, set on the connection by
//     AcademyPool, enforced by RLS WITH CHECK); data that names another academy is refused;
//   · no scope, or a global scope → AcademyContextError before any SQL is sent.
// Global models (academies, plan_catalog_state) pass untouched. Raw SQL ($queryRaw…) is not
// rewritten: it is covered by layer 2 (RLS + app.academy_id set by AcademyPool).
// Nested writes and relation reads are covered by layer 2 as well (and by the tenant guard
// trigger, which rejects references to rows of another academy).
import { AcademyContextError, currentAcademyScope } from './tenant-context.js';

interface RuntimeField {
  name: string;
  kind: string;
  type: string;
}
interface RuntimeModel {
  fields: RuntimeField[];
}
export interface RuntimeDataModelLike {
  models: Record<string, RuntimeModel>;
}

export interface TenantModelInfo {
  /** Models with an `academyId` column (academy tables). */
  scoped: Set<string>;
  /** Relation field names per scoped model (data with relation inputs keeps the default). */
  relations: Map<string, Set<string>>;
}

export function tenantModelInfo(dataModel: RuntimeDataModelLike): TenantModelInfo {
  const scoped = new Set<string>();
  const relations = new Map<string, Set<string>>();
  for (const [name, model] of Object.entries(dataModel.models)) {
    if (!model.fields.some((f) => f.name === 'academyId' && f.kind === 'scalar')) continue;
    scoped.add(name);
    relations.set(
      name,
      new Set(model.fields.filter((f) => f.kind === 'object').map((f) => f.name)),
    );
  }
  return { scoped, relations };
}

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);
const CREATE_OPS = new Set(['create']);
const CREATE_MANY_OPS = new Set(['createMany', 'createManyAndReturn']);

type Args = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scopedWhere(model: string, where: unknown, academyId: string): Args {
  if (where !== undefined && !isRecord(where)) {
    throw new AcademyContextError(`${model}: unexpected where`);
  }
  const current = where ?? {};
  if ('academyId' in current) {
    const value = current.academyId;
    if (value !== academyId) {
      throw new AcademyContextError(`${model}: where.academyId must be the current academy`);
    }
  }
  return { ...current, academyId };
}

function scopedData(model: string, data: unknown, academyId: string, relations: Set<string>): Args {
  if (!isRecord(data)) throw new AcademyContextError(`${model}: unexpected data`);
  if ('academyId' in data && data.academyId !== academyId) {
    throw new AcademyContextError(`${model}: data.academyId must be the current academy`);
  }
  if ('academy' in data) {
    const academy = data.academy;
    const id = isRecord(academy) && isRecord(academy.connect) ? academy.connect.id : undefined;
    if (id !== academyId) {
      throw new AcademyContextError(`${model}: data.academy must connect the current academy`);
    }
    return data;
  }
  // With relation inputs Prisma may treat the data as "checked" (`site: { connect }`) or
  // "unchecked" (scalar FKs + nested children); the runtime data model cannot tell which, and
  // the wrong form is a validation error. Then the column default (alq_current_academy(), i.e.
  // the app.academy_id the pool set from this same scope) fills it and RLS WITH CHECK enforces it.
  const withRelations = Object.keys(data).some((key) => relations.has(key));
  return withRelations ? data : { ...data, academyId };
}

/** Rewrites `args` for `model`/`operation`; returns them untouched for global models. */
export function scopeArgs(
  info: TenantModelInfo,
  model: string | undefined,
  operation: string,
  args: Args | undefined,
): Args | undefined {
  if (!model || !info.scoped.has(model)) return args;
  const scope = currentAcademyScope();
  if (!scope) {
    throw new AcademyContextError(`${model}.${operation}: no academy context`);
  }
  const academyId = scope.academyId;
  if (!academyId) {
    throw new AcademyContextError(
      `${model}.${operation}: academy tables need an academy (global: ${scope.globalReason})`,
    );
  }
  const relations = info.relations.get(model) ?? new Set<string>();
  const next: Args = { ...(args ?? {}) };
  if (WHERE_OPS.has(operation)) {
    next.where = scopedWhere(model, next.where, academyId);
  }
  if (CREATE_OPS.has(operation)) {
    next.data = scopedData(model, next.data, academyId, relations);
  }
  if (operation === 'upsert') {
    next.create = scopedData(model, next.create, academyId, relations);
    if (isRecord(next.update) && 'academyId' in next.update) {
      throw new AcademyContextError(`${model}: academyId cannot change`);
    }
  }
  if (
    (operation === 'update' || operation === 'updateMany' || operation === 'updateManyAndReturn') &&
    isRecord(next.data)
  ) {
    if ('academyId' in next.data || 'academy' in next.data) {
      throw new AcademyContextError(`${model}: academyId cannot change`);
    }
  }
  if (CREATE_MANY_OPS.has(operation)) {
    const rows = Array.isArray(next.data) ? next.data : [next.data];
    next.data = rows.map((row) => {
      if (!isRecord(row)) throw new AcademyContextError(`${model}: unexpected data`);
      if ('academyId' in row && row.academyId !== academyId) {
        throw new AcademyContextError(`${model}: data.academyId must be the current academy`);
      }
      return { ...row, academyId };
    });
  }
  return next;
}
