'use client';

import { type OnboardingGuideKey, STAFF_ROLES } from '@alq/shared';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/auth/session-context';
import { useDismissOnboarding, useSaveTour } from '@/lib/onboarding/onboarding-api';
import { GuideHint } from './guide-hint';
import { useOnboarding } from './onboarding-provider';
import { WelcomeDialog } from './welcome-dialog';

/** Wait before offering the guide of a screen: the page loads first, the hint comes after. */
const HINT_DELAY_MS = 1_200;

/**
 * F25 · what the onboarding shows by itself: the welcome on the first sign-in, then (once the
 * welcome was answered) one discreet hint per screen whose guide was never seen. `paused`
 * while something more important is on screen (plan status loading, mandatory legal dialog).
 */
export function OnboardingLayer({ paused = false }: { paused?: boolean }) {
  // Outside a shell (screen tests, public pages) there is no onboarding and no session.
  return useOnboarding() ? <Layer paused={paused} /> : null;
}

function Layer({ paused }: { paused: boolean }) {
  const ctx = useOnboarding();
  const me = useSession();
  const save = useSaveTour();
  const dismissAll = useDismissOnboarding();
  const attach = ctx?.attachLayer;
  useEffect(() => attach?.(paused), [attach, paused]);

  const state = ctx?.ready ? ctx.state : undefined;
  const screenGuide = ctx?.screenGuide ?? null;
  const pendingHere =
    state && screenGuide
      ? state.tours.find((tour) => tour.key === screenGuide)?.status === 'PENDING'
      : false;
  const hintKey = state && state.welcome !== 'PENDING' && pendingHere ? screenGuide : null;
  const [shown, setShown] = useState<OnboardingGuideKey | null>(null);
  useEffect(() => {
    setShown(null);
    if (!hintKey) return;
    const timer = setTimeout(() => setShown(hintKey), HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hintKey]);

  if (!ctx || !state) return null;
  const staff = (STAFF_ROLES as readonly string[]).includes(me.role);
  const firstGuide: OnboardingGuideKey = staff ? 'admin.overview' : 'portal.home';

  return (
    <>
      <WelcomeDialog
        open={state.welcome === 'PENDING' && !ctx.busy}
        me={me}
        onStart={() => {
          save.mutate({ tour: 'welcome', status: 'COMPLETED', step: 0 });
          ctx.startGuide(firstGuide);
        }}
        onLater={() => save.mutate({ tour: 'welcome', status: 'DISMISSED', step: 0 })}
        onNever={() => dismissAll.mutate()}
      />
      {shown && shown === hintKey && !ctx.busy ? (
        <GuideHint
          guide={shown}
          onStart={() => ctx.startGuide(shown)}
          onDismiss={() => save.mutate({ tour: shown, status: 'DISMISSED', step: 0 })}
        />
      ) : null}
    </>
  );
}
