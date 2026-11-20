import { IsoDateSchema } from '@alq/shared';
import { z } from 'zod';

const GroupId = z.uuid();

/**
 * `?grupo=<uuid>&fecha=YYYY-MM-DD` of the roll-call page. A bad or repeated group id gives
 * `groupId: null` (no request at all); a bad or missing date falls back to today.
 */
export function readRollCallParams(
  params: Pick<URLSearchParams, 'getAll'> | null,
  today: string,
): { groupId: string | null; date: string } {
  const groups = params?.getAll('grupo') ?? [];
  const dates = params?.getAll('fecha') ?? [];
  const group = groups.length === 1 ? GroupId.safeParse(groups[0]) : null;
  const date = dates.length === 1 ? IsoDateSchema.safeParse(dates[0]) : null;
  return {
    groupId: group?.success ? group.data.toLowerCase() : null,
    date: date?.success ? date.data : today,
  };
}
