'use client';

import type { OnboardingGuideKey, OnboardingTourStateDto } from '@alq/shared';
import { Check, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/dialog';
import { useSession } from '@/lib/auth/session-context';
import { copyFor } from '@/lib/onboarding/guide-types';
import { GUIDES } from '@/lib/onboarding/guides';

/**
 * F25 · every guide of the role, in the order the software is used. A guide of another screen
 * opens that screen first (the provider waits until it settled).
 */
export function GuidesDialog({
  open,
  onOpenChange,
  tours,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tours: readonly OnboardingTourStateDto[];
  onPick: (key: OnboardingGuideKey) => void;
}) {
  const me = useSession();
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Guías del sistema"
      description="Elige una guía: te llevamos a la pantalla y te mostramos cómo se usa."
    >
      <ul className="-mx-2 space-y-1">
        {tours.map((tour) => {
          const key = tour.key as OnboardingGuideKey;
          const guide = GUIDES[key];
          const seen = tour.status === 'COMPLETED';
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => onPick(key)}
                className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent-soft"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-semibold text-heading">
                    {guide.title}
                    {seen ? (
                      <Badge tone="success">
                        <Check aria-hidden="true" className="size-3" />
                        Vista
                      </Badge>
                    ) : tour.status === 'PENDING' ? (
                      <Badge tone="neutral">Nueva</Badge>
                    ) : null}
                  </span>
                  <span className="block text-sm text-muted">
                    {copyFor(guide.summary, me.role)}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-accent" />
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
