import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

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
  if (!connectionString) {
    throw new Error('createPrismaClient: connectionString is required');
  }
  const opts = { ...DEFAULTS, ...options };
  if (!Number.isInteger(opts.poolMax) || opts.poolMax < 1) {
    throw new Error('createPrismaClient: poolMax must be a positive integer');
  }
  const adapter = new PrismaPg({
    connectionString,
    max: opts.poolMax,
    connectionTimeoutMillis: opts.connectionTimeoutMillis,
    idleTimeoutMillis: opts.idleTimeoutMillis,
  });
  return new PrismaClient({ adapter });
}
