import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import { isolateBatches } from './tenant-batching.js';
import { type RuntimeDataModelLike, scopeArgs, tenantModelInfo } from './tenant-extension.js';
import { AcademyPool } from './tenant-pool.js';

export interface CreatePrismaClientOptions {
  /** Max connections in the node-postgres pool (keep it small: one API process, DATABASE_POOL_MAX). */
  poolMax?: number;
  /** Fail fast when no connection can be acquired (ms). */
  connectionTimeoutMillis?: number;
  /** Close idle pool connections after this time (ms). */
  idleTimeoutMillis?: number;
}

const DEFAULTS: Required<CreatePrismaClientOptions> = {
  poolMax: 5,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 10_000,
};

/**
 * Creates a Prisma client using the node-postgres driver adapter (Prisma 7).
 * Production (B14): direct connection over the Railway private network as the role alq_app.
 * The client connects lazily on the first query.
 */
export function createPrismaClient(
  connectionString: string,
  options: CreatePrismaClientOptions = {},
): PrismaClient {
  const opts = checkOptions('createPrismaClient', connectionString, options);
  const adapter = new PrismaPg({
    connectionString,
    max: opts.poolMax,
    connectionTimeoutMillis: opts.connectionTimeoutMillis,
    idleTimeoutMillis: opts.idleTimeoutMillis,
  });
  return new PrismaClient({ adapter });
}

/** The tenant-aware client and its pool (the pool is exposed for health checks and tests). */
export interface TenantPrismaClient {
  client: PrismaClient;
  pool: AcademyPool;
}

/**
 * B39 (ADR-0001 §4) · the API's client. Two layers, both driven by the academy scope of
 * tenant-context.ts:
 *   1. the extension (tenant-extension.ts) scopes every model operation of an academy table
 *      and refuses to run without an academy;
 *   2. the pool (tenant-pool.ts) sets `app.academy_id` on the connection, so the RLS policies
 *      of the runtime role alq_app (no BYPASSRLS) only show and accept that academy's rows,
 *      raw SQL included.
 * B40: tenant-batching.ts keeps queries of two academies of the same tick apart.
 * Scripts that run as the database owner (seed, demo, migrations) keep `createPrismaClient`.
 */
export function createTenantPrismaClient(
  connectionString: string,
  options: CreatePrismaClientOptions = {},
): TenantPrismaClient {
  const opts = checkOptions('createTenantPrismaClient', connectionString, options);
  const pool = new AcademyPool({
    connectionString,
    max: opts.poolMax,
    connectionTimeoutMillis: opts.connectionTimeoutMillis,
    idleTimeoutMillis: opts.idleTimeoutMillis,
  });
  const base = new PrismaClient({
    adapter: new PrismaPg(pool, { disposeExternalPool: true }),
  });
  isolateBatches(base);
  const dataModel = (base as unknown as { _runtimeDataModel?: RuntimeDataModelLike })
    ._runtimeDataModel;
  if (!dataModel?.models) {
    throw new Error('createTenantPrismaClient: the Prisma runtime data model is not available');
  }
  const info = tenantModelInfo(dataModel);
  const client = base.$extends({
    name: 'alq-tenant',
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          const scoped = scopeArgs(info, model, operation, args as Record<string, unknown>);
          return query(scoped as typeof args);
        },
      },
    },
  });
  // The extension only rewrites arguments: the model API and result types are unchanged.
  return { client: client as unknown as PrismaClient, pool };
}

function checkOptions(
  name: string,
  connectionString: string,
  options: CreatePrismaClientOptions,
): Required<CreatePrismaClientOptions> {
  if (!connectionString) {
    throw new Error(`${name}: connectionString is required`);
  }
  const opts = { ...DEFAULTS, ...options };
  if (!Number.isInteger(opts.poolMax) || opts.poolMax < 1) {
    throw new Error(`${name}: poolMax must be a positive integer`);
  }
  return opts;
}
