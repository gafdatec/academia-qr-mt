// B39 · node-postgres pool that puts the academy of the current scope on every connection.
//
// Prisma's pg adapter uses exactly two entry points of the pool: `query()` (a statement outside
// a transaction) and `connect()` (an interactive or batch transaction). Both go through
// `checkout()`, which sets `app.academy_id` (session level) when the connection does not hold
// the academy of the current scope yet. A connection reused by another academy is always
// switched before its next statement; a scope without academy resets it to '' (the database
// then answers only for the only academy of a dedicated deployment).
//
// Only this file may set app.academy_id at session level. Code that ran
// `set_config('app.academy_id', …, false)` by hand would desynchronise the cache below
// (tenant-isolation test in apps/api forbids it in the API sources).
import pg from 'pg';
import { academySetting } from './tenant-context.js';

const ACADEMY = Symbol('alq.academy');

type TaggedClient = pg.PoolClient & { [ACADEMY]?: string };

/** How many `set_config` round trips were needed (tests and metrics). */
export interface AcademyPoolStats {
  switches: number;
}

export class AcademyPool extends pg.Pool {
  readonly stats: AcademyPoolStats = { switches: 0 };

  private async checkout(): Promise<pg.PoolClient> {
    const desired = academySetting();
    const client = (await super.connect()) as TaggedClient;
    if (client[ACADEMY] === desired) return client;
    try {
      await client.query(`SELECT set_config('app.academy_id', $1, false)`, [desired]);
      client[ACADEMY] = desired;
      this.stats.switches += 1;
      return client;
    } catch (error) {
      // Never hand out a connection in an unknown academy: destroy it.
      client.release(error instanceof Error ? error : new Error('set_config failed'));
      throw error;
    }
  }

  // biome-ignore lint/suspicious/noExplicitAny: mirrors the overloads of pg.Pool#connect
  override connect(callback?: any): any {
    if (typeof callback === 'function') {
      this.checkout().then(
        (client) => callback(undefined, client, (err?: Error | boolean) => client.release(err)),
        (error) => callback(error),
      );
      return undefined;
    }
    return this.checkout();
  }

  // biome-ignore lint/suspicious/noExplicitAny: mirrors the overloads of pg.Pool#query
  override query(...args: any[]): any {
    const callback = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
    const run = (async () => {
      const client = await this.checkout();
      try {
        // biome-ignore lint/suspicious/noExplicitAny: forwarded as received
        return await (client.query as any)(...args);
      } finally {
        client.release();
      }
    })();
    if (callback) {
      run.then(
        (result) => callback(undefined, result),
        (error) => callback(error),
      );
      return undefined;
    }
    return run;
  }
}
