'use client';

import { ONBOARDING_CHECKLIST_ITEMS, type OnboardingChecklistItemDto } from '@alq/shared';
import { ArrowRight, Check, Compass, PartyPopper, X } from 'lucide-react';
import Link from 'next/link';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { CHECKLIST_ENTRIES, checklistProgress, nextItem } from '@/lib/onboarding/checklist';
import { gsap, useGSAP } from '@/lib/onboarding/gsap';
import { MOTION_QUERIES } from '@/lib/onboarding/motion';
import { useSaveTour } from '@/lib/onboarding/onboarding-api';
import { cn } from '@/lib/utils';
import { useOnboarding } from './onboarding-provider';

/**
 * F25 · "Primeros pasos" on the home of each shell: the steps to set up and use the system for
 * the role, ticked by the API from the real data (B23). The next step is highlighted with its
 * screen and its guide; "Ocultar" hides the card (the help menu brings it back).
 * GSAP: the bar grows to the progress, the items come in cascade, a ticked item pops.
 */
export function GettingStarted() {
  const ctx = useOnboarding();
  const save = useSaveTour();
  const scope = useRef<HTMLElement>(null);
  const items = ctx?.ready && ctx.state ? ctx.state.checklist.items : null;
  const hidden = !items || ctx?.state?.checklist.dismissed === true;
  const progress = checklistProgress(items ?? []);
  const doneKey = (items ?? []).map((item) => (item.done ? 1 : 0)).join('');

  useGSAP(
    () => {
      if (hidden) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_QUERIES.full, () => {
        gsap.from('[data-step]', { autoAlpha: 0, y: 10, duration: 0.35, stagger: 0.05 });
        gsap.fromTo(
          '[data-progress]',
          { scaleX: 0 },
          { scaleX: progress.ratio, duration: 0.9, ease: 'power3.out' },
        );
        gsap.from('[data-done="true"] [data-check]', {
          scale: 0.3,
          duration: 0.45,
          stagger: 0.04,
          ease: 'back.out(2.4)',
        });
      });
      mm.add(MOTION_QUERIES.reduced, () => {
        gsap.set('[data-progress]', { scaleX: progress.ratio });
      });
      return () => mm.revert();
    },
    { scope, dependencies: [hidden, doneKey], revertOnUpdate: true },
  );

  if (hidden || !ctx || !items) return null;
  const next = nextItem(items);

  return (
    <section
      ref={scope}
      id="primeros-pasos"
      data-tour="getting-started"
      aria-labelledby="primeros-pasos-title"
      className="scroll-mt-24 rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="primeros-pasos-title" className="text-lg font-bold text-heading">
            {progress.complete ? '¡Todo listo!' : 'Primeros pasos'}
          </h2>
          <p className="text-sm text-muted">
            {progress.complete
              ? 'Completaste todos los pasos. Las guías siguen en el botón de ayuda.'
              : `${progress.done} de ${progress.total} completados. Cada paso se marca solo al hacerlo.`}
          </p>
        </div>
        <button
          type="button"
          aria-label="Ocultar primeros pasos"
          title="Ocultar (vuelve desde el botón de ayuda)"
          onClick={() => save.mutate({ tour: 'checklist', status: 'DISMISSED', step: 0 })}
          className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-accent-soft hover:text-heading pointer-coarse:size-11"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div
        role="progressbar"
        aria-label="Avance de los primeros pasos"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
        className="mt-3 h-2 overflow-hidden rounded-full bg-accent-soft"
      >
        <span
          data-progress
          className="block h-full origin-left rounded-full bg-primary"
          style={{ transform: `scaleX(${progress.ratio})` }}
        />
      </div>
      {progress.complete ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-success">
          <PartyPopper aria-hidden="true" className="size-5" />
          Tu academia ya está funcionando con el sistema.
        </p>
      ) : (
        <ol className="mt-4 grid gap-2 lg:grid-cols-2">
          {items.map((item, index) => (
            <StepRow
              key={item.id}
              item={item}
              index={index}
              current={item.id === next}
              onGuide={() => ctx.startGuide(CHECKLIST_ENTRIES[item.id].guide)}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function StepRow({
  item,
  index,
  current,
  onGuide,
}: {
  item: OnboardingChecklistItemDto;
  index: number;
  current: boolean;
  onGuide: () => void;
}) {
  const entry = CHECKLIST_ENTRIES[item.id];
  return (
    <li
      data-step
      data-done={item.done}
      className={cn(
        'flex items-start gap-3 rounded-lg border p-3',
        current ? 'border-focus bg-accent-soft' : 'border-line',
      )}
    >
      <span
        data-check
        aria-hidden="true"
        className={cn(
          'mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
          item.done ? 'bg-success-solid text-white' : 'border-2 border-field text-heading',
        )}
      >
        {item.done ? <Check className="size-4" /> : index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('font-semibold', item.done ? 'text-muted line-through' : 'text-heading')}>
          {entry.title}
          <span className="sr-only">{item.done ? ' (completado)' : ' (pendiente)'}</span>
        </p>
        {item.done ? null : <p className="text-sm text-muted">{entry.hint}</p>}
        {current ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {'tour' in ONBOARDING_CHECKLIST_ITEMS[item.id] ? (
              // Done by seeing the guide: the guide is the action.
              <Button size="sm" onClick={onGuide}>
                <Compass aria-hidden="true" />
                Ver la guía
              </Button>
            ) : (
              <>
                <Button asChild size="sm">
                  <Link href={entry.href}>
                    Ir ahora
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
                <Button size="sm" variant="secondary" onClick={onGuide}>
                  <Compass aria-hidden="true" />
                  Ver cómo
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </li>
  );
}
