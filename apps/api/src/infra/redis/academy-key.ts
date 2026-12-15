import { currentAcademyScope, requireAcademyId } from '@alq/database';

/**
 * B40/B41 · Redis key of data that belongs to the current academy: `a:<academyId>:<name>`. Every
 * key of the API uses it, or a pool would serve the data of one academy to another (and deleting
 * an academy could not name its keys). Only the subdomain cache is outside (`academy:slug:<slug>`).
 */
export const academyKey = (name: string): string => `a:${requireAcademyId()}:${name}`;

/** The same, for counters that also exist without an academy (health checks, the scheduler). */
export const scopedKey = (name: string): string =>
  currentAcademyScope()?.academyId ? academyKey(name) : name;
