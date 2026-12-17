'use client';

import type { MeResponse, OnboardingGuideKey, OnboardingStateDto } from '@alq/shared';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { GUIDES, guideForPath, guideHome } from '@/lib/onboarding/guides';
import { useOnboardingState, useSaveTour } from '@/lib/onboarding/onboarding-api';
import { runTour } from '@/lib/onboarding/tour-runner';
import { resolveSteps, waitForSteps } from '@/lib/onboarding/tour-steps';
import { useBrand } from '@/lib/tenancy/brand-context';

interface OnboardingContextValue {
  /** The screen shows the onboarding (online session, plan not suspended, data loaded). */
  ready: boolean;
  /** The layer is waiting (plan status loading, mandatory legal dialog open). */
  paused: boolean;
  state: OnboardingStateDto | undefined;
  /** Guide of the current screen for the role (null = none). */
  screenGuide: OnboardingGuideKey | null;
  /** A guide is running or about to run. */
  busy: boolean;
  startGuide: (key: OnboardingGuideKey) => void;
  /** Called by `OnboardingLayer` while it is mounted (inside the plan gate). */
  attachLayer: (paused: boolean) => () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

/**
 * F25 · in-app onboarding of one shell (admin or portal). Owns the guide runner (Driver.js +
 * GSAP): a guide of another screen navigates there first and starts once the screen settled.
 * Nothing shows until an `OnboardingLayer` is mounted: the admin shell mounts it inside the plan
 * gate, so a suspended plan or the phone's offline session never show guides.
 */
export function OnboardingProvider({
  me,
  enabled,
  children,
}: {
  me: MeResponse;
  enabled: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const brand = useBrand();
  const router = useRouter();
  const [layer, setLayer] = useState<{ count: number; paused: boolean }>({
    count: 0,
    paused: true,
  });
  const mounted = enabled && layer.count > 0;
  const query = useOnboardingState(mounted);
  const save = useSaveTour();
  const saveRef = useRef(save.mutate);
  saveRef.current = save.mutate;
  const [pending, setPending] = useState<OnboardingGuideKey | null>(null);
  const [active, setActive] = useState<OnboardingGuideKey | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const waitRef = useRef<AbortController | null>(null);

  const attachLayer = useCallback((paused: boolean) => {
    setLayer((current) => ({ count: current.count + 1, paused }));
    return () => setLayer((current) => ({ ...current, count: current.count - 1 }));
  }, []);

  const startGuide = useCallback(
    (key: OnboardingGuideKey) => {
      setPending(key);
      if (!GUIDES[key].routes.includes(pathname.replace(/\/+$/, '') || '/')) {
        router.push(guideHome(key));
      }
    },
    [pathname, router],
  );

  // A guide never survives a change of screen (back button, a link of the page).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every change of screen
  useEffect(() => {
    waitRef.current?.abort();
    stopRef.current?.();
    stopRef.current = null;
    setActive(null);
  }, [pathname]);

  useEffect(
    () => () => {
      waitRef.current?.abort();
      stopRef.current?.();
    },
    [],
  );

  const ready = mounted && !layer.paused && query.data !== undefined;
  useEffect(() => {
    if (!pending || !ready) return;
    const guide = GUIDES[pending];
    if (!guide.routes.includes(pathname.replace(/\/+$/, '') || '/')) return;
    const key = pending;
    // Not aborted by this effect's cleanup: clearing `pending` below re-runs the effect.
    waitRef.current?.abort();
    const abort = new AbortController();
    waitRef.current = abort;
    setPending(null);
    setActive(key);
    void waitForSteps(() => resolveSteps(guide, me.role, undefined, brand.name), {
      signal: abort.signal,
    }).then((steps) => {
      if (abort.signal.aborted) return;
      if (steps.length === 0) {
        setActive(null);
        return;
      }
      stopRef.current = runTour({
        title: guide.title,
        steps,
        onFinish: (outcome) => {
          stopRef.current = null;
          setActive(null);
          saveRef.current({ tour: key, ...outcome });
        },
      });
    });
  }, [pending, ready, pathname, me.role, brand.name]);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      ready,
      paused: layer.paused,
      state: query.data,
      screenGuide: guideForPath(me.role, pathname),
      busy: active !== null || pending !== null,
      startGuide,
      attachLayer,
    }),
    [ready, layer.paused, query.data, me.role, pathname, active, pending, startGuide, attachLayer],
  );
  return <OnboardingContext value={value}>{children}</OnboardingContext>;
}

/** Context of the shell; outside of one (tests, public pages) nothing is offered. */
export function useOnboarding(): OnboardingContextValue | null {
  return useContext(OnboardingContext);
}
