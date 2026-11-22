import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from './api/errors';
import { queryKeys } from './query-keys';

/** 4xx answers are final: retrying them only burns rate limits. Network/5xx retry twice. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

/**
 * When any request ends in 401 (refresh already failed) or 403 PASSWORD_CHANGE_REQUIRED, the
 * session state changed: re-read `/me` so the AuthGate redirects (login or password change).
 * 403 SITE_FORBIDDEN means the selected site was removed or unassigned: the fresh `/me` no longer
 * lists it and the site selector falls back to "all" on its own.
 * 402 SUBSCRIPTION_SUSPENDED (B17) re-reads the plan status instead.
 */
function onSessionError(client: QueryClient, error: unknown, planCheck = true): void {
  if (!isApiError(error)) return;
  if (
    error.status === 401 ||
    error.code === 'PASSWORD_CHANGE_REQUIRED' ||
    error.code === 'SITE_FORBIDDEN'
  ) {
    void client.invalidateQueries({ queryKey: queryKeys.me });
  }
  // F22: the plan was suspended while the screen was open: re-read the status so the admin
  // shell swaps the screen for the "service suspended" notice.
  if (planCheck && error.code === 'SUBSCRIPTION_SUSPENDED') {
    void client.invalidateQueries({ queryKey: queryKeys.subscription.status });
  }
}

export function makeQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        const root = query.queryKey[0];
        // the plan routes stay open while suspended: no 402 refetch loop from them
        if (root !== queryKeys.me[0])
          onSessionError(client, error, root !== queryKeys.subscription.all[0]);
      },
    }),
    mutationCache: new MutationCache({ onError: (error) => onSessionError(client, error) }),
    defaultOptions: {
      queries: { retry: shouldRetry, staleTime: 30_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  return client;
}
