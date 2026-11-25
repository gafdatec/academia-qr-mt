'use client';

import type { OnboardingGuideKey, UserRole } from '@alq/shared';
import { Compass, X } from 'lucide-react';
import { useRef } from 'react';
import { useSession } from '@/lib/auth/session-context';
import { gsap, useGSAP } from '@/lib/onboarding/gsap';
import { copyFor } from '@/lib/onboarding/guide-types';
import { GUIDES } from '@/lib/onboarding/guides';
import { MOTION_QUERIES } from '@/lib/onboarding/motion';

export function hintText(guide: OnboardingGuideKey, role: UserRole) {
  const def = GUIDES[guide];
  return {
    title: `¿Primera vez en ${def.title}?`,
    text: `${copyFor(def.summary, role)} Te lo mostramos en menos de un minuto.`,
  };
}

/**
 * F25 · discreet offer of the guide of the current screen (never a modal: the work goes on).
 * Bottom right on a PC, full width above the bottom edge on a phone. "Ver guía" starts it;
 * the X dismisses it for good (the guide stays in the help menu). GSAP: slides in with a
 * soft bounce, the compass dot breathes; reduced motion = appears without movement.
 */
export function GuideHint({
  guide,
  onStart,
  onDismiss,
}: {
  guide: OnboardingGuideKey;
  onStart: () => void;
  onDismiss: () => void;
}) {
  const me = useSession();
  const scope = useRef<HTMLElement>(null);
  const { title, text } = hintText(guide, me.role);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_QUERIES.full, () => {
        gsap.from(scope.current, { autoAlpha: 0, y: 28, duration: 0.5, ease: 'back.out(1.6)' });
        gsap.to('[data-hint="pulse"]', {
          scale: 1.9,
          autoAlpha: 0,
          duration: 1.4,
          repeat: -1,
          ease: 'power1.out',
        });
      });
      return () => mm.revert();
    },
    { scope, dependencies: [guide], revertOnUpdate: true },
  );

  /** Slides out, then answers (an unmount during the exit is harmless: contextSafe). */
  const leave = contextSafe((then: () => void) => {
    if (window.matchMedia(MOTION_QUERIES.reduced).matches || !scope.current) return then();
    gsap.to(scope.current, {
      autoAlpha: 0,
      y: 16,
      duration: 0.22,
      ease: 'power2.in',
      onComplete: then,
    });
  });

  return (
    <section
      ref={scope}
      aria-label="Guía de esta pantalla"
      data-testid="onboarding-hint"
      className="fixed inset-x-3 bottom-3 z-40 rounded-xl border border-line bg-surface p-4 shadow-xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-96 print:hidden"
    >
      <div className="flex items-start gap-3">
        <span className="relative mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <span
            data-hint="pulse"
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-accent/25"
          />
          <Compass aria-hidden="true" className="relative size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-heading">{title}</p>
          <p className="mt-0.5 text-sm text-muted">{text}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => leave(onStart)}
              className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-on-primary hover:bg-primary-hover pointer-coarse:min-h-11"
            >
              Ver guía
            </button>
            <button
              type="button"
              onClick={() => leave(onDismiss)}
              className="inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold text-heading hover:bg-accent-soft pointer-coarse:min-h-11"
            >
              Ahora no
            </button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Cerrar la sugerencia de la guía"
          onClick={() => leave(onDismiss)}
          className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-accent-soft hover:text-heading pointer-coarse:size-11"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
    </section>
  );
}
