'use client';

import type {
  OnboardingStateDto,
  OnboardingTourKey,
  OnboardingTourStateDto,
  OnboardingTourUpdateInput,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session-context';
import { queryKeys } from '@/lib/query-keys';

/**
 * F25 · own onboarding progress (B23). Self-service routes: no `x-site-id`, open also for the
 * read-only GENERAL_ADMIN. Failures never block a screen: without data no guide is offered.
 */
export function useOnboardingState(enabled: boolean) {
  const me = useSession();
  return useQuery({
    queryKey: queryKeys.onboarding(me.id),
    queryFn: ({ signal }) => apiFetch<OnboardingStateDto>('/onboarding/me', { signal }),
    enabled,
    // "Primeros pasos" follows the records created in other screens.
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function useSaveTour() {
  const me = useSession();
  const client = useQueryClient();
  const key = queryKeys.onboarding(me.id);
  return useMutation({
    mutationFn: ({ tour, ...body }: OnboardingTourUpdateInput & { tour: OnboardingTourKey }) =>
      apiFetch<OnboardingTourStateDto>(`/onboarding/tours/${tour}`, { method: 'PUT', body }),
    onSuccess: (saved) => {
      // Optimistic enough: the guide disappears from the hints at once, then a fresh read
      // recomputes the checklist (a completed guide may tick an item).
      client.setQueryData<OnboardingStateDto>(key, (state) =>
        state ? applyTour(state, saved) : state,
      );
      void client.invalidateQueries({ queryKey: key });
    },
  });
}

function useStateMutation(path: '/onboarding/reset' | '/onboarding/dismiss-all') {
  const me = useSession();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<OnboardingStateDto>(path, { method: 'POST' }),
    onSuccess: (state) => client.setQueryData(queryKeys.onboarding(me.id), state),
  });
}

/** "Reiniciar guías": welcome, checklist and every guide back to pending. */
export const useResetOnboarding = () => useStateMutation('/onboarding/reset');
/** "No volver a mostrar": dismisses everything not completed. */
export const useDismissOnboarding = () => useStateMutation('/onboarding/dismiss-all');

/** Applies a saved row to the cached state (welcome / checklist flags or a guide). */
export function applyTour(state: OnboardingStateDto, saved: OnboardingTourStateDto) {
  if (saved.key === 'welcome') return { ...state, welcome: saved.status };
  if (saved.key === 'checklist') {
    return {
      ...state,
      checklist: { ...state.checklist, dismissed: saved.status === 'DISMISSED' },
    };
  }
  return {
    ...state,
    tours: state.tours.map((tour) => (tour.key === saved.key ? saved : tour)),
  };
}
