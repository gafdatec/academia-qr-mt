import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

/**
 * Students and guardians show each other (children, guardian links) and their portal accounts
 * appear in Usuarios: any change refreshes the three. Photo URLs are refetched on their own.
 */
export function refreshPeople(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.students.all }),
    client.invalidateQueries({ queryKey: queryKeys.guardians.all }),
    client.invalidateQueries({ queryKey: queryKeys.users.all }),
  ]);
}
