'use client';

import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  MeResponse,
  ResetPasswordInput,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { isApiError } from '../api/errors';
import {
  forgetUserData,
  loadOfflineSession,
  rememberSession,
  setSessionSource,
} from '../offline/session-cache';
import { queryKeys } from '../query-keys';
import { clearStoredSites } from '../site/site-selection';
import { ROUTES } from './routes';

/**
 * `GET /me`: the signed-in user, or `null` when there is no valid session. Without a connection
 * (network error, never an HTTP answer) a staff user who takes attendance gets the copy kept on
 * this phone for 72 h (F7 offline session): only the scanner and the sync tray open with it.
 */
export async function fetchMe(signal?: AbortSignal): Promise<MeResponse | null> {
  try {
    const me = await apiFetch<MeResponse>('/me', { signal });
    setSessionSource('server');
    void rememberSession(me);
    return me;
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      setSessionSource('server');
      return null;
    }
    if (isApiError(error) && error.code === 'NETWORK_ERROR') {
      const cached = await loadOfflineSession();
      if (cached) {
        setSessionSource('device');
        return cached;
      }
    }
    throw error;
  }
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) =>
      apiFetch<MeResponse>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (me) => {
      setSessionSource('server');
      void rememberSession(me);
      client.setQueryData(queryKeys.me, me);
    },
  });
}

export function useChangePassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ChangePasswordInput) =>
      apiFetch<void>('/auth/password/change', { method: 'POST', body: input }),
    onSuccess: () => {
      // Clear the flag right away so no gate bounces the user back before /me is re-read.
      client.setQueryData<MeResponse | null>(queryKeys.me, (me) =>
        me ? { ...me, mustChangePassword: false } : me,
      );
      return client.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: ForgotPasswordInput) =>
      apiFetch<void>('/auth/password/forgot', { method: 'POST', body: input }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (input: ResetPasswordInput) =>
      apiFetch<void>('/auth/password/reset', { method: 'POST', body: input }),
  });
}

/**
 * Revokes the session (always 204) and leaves with a full page load, so no cached personal data
 * survives in memory (the remembered site of the tab is cleared too). Even if the request fails, the user ends on the login page.
 * F7: the phone's offline session and site rosters of the user are deleted; the attendance
 * queue and the device id stay (the same user sends it after signing in again).
 */
export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
    onSettled: async () => {
      const me = client.getQueryData<MeResponse | null>(queryKeys.me);
      await forgetUserData(me?.id ?? null);
      client.clear();
      clearStoredSites();
      window.location.assign(ROUTES.login);
    },
  });
}
