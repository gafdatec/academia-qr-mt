import { requireAcademyId } from '@alq/database';

/**
 * B40 · Redis key of data that belongs to the current academy: `a:<academyId>:<name>`. Every key
 * that is not already unique across academies (a uuid) needs it, or a pool would serve the data
 * of one academy to another. B41 moves the remaining keys here.
 */
export const academyKey = (name: string): string => `a:${requireAcademyId()}:${name}`;
