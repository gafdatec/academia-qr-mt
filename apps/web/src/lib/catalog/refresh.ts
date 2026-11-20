import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/**
 * Groups, fee plans and enrollments show each other's counters (`openEnrollments`) and the
 * student's weekly schedule: any change refreshes the three.
 */
export function refreshCatalog(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.groups.all }),
    client.invalidateQueries({ queryKey: queryKeys.feePlans.all }),
    client.invalidateQueries({ queryKey: queryKeys.enrollments.all }),
  ]);
}
