'use client';

import { STAFF_ROLES } from '@alq/shared';
import { BellOff, BookOpen, CircleHelp, Compass, ListChecks, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { menuItemClass } from '@/components/ui/menu';
import { useSession } from '@/lib/auth/session-context';
import {
  useDismissOnboarding,
  useResetOnboarding,
  useSaveTour,
} from '@/lib/onboarding/onboarding-api';
import { GuidesDialog } from './guides-dialog';
import { useOnboarding } from './onboarding-provider';

/**
 * F25 · "?" of the top bar (admin and portal): the guide of this screen, every guide of the
 * role, "Primeros pasos", restart all, or stop the suggestions. Hidden while the onboarding is
 * not available (offline session, suspended plan, loading).
 */
export function HelpMenu() {
  const ctx = useOnboarding();
  const me = useSession();
  const router = useRouter();
  const save = useSaveTour();
  const reset = useResetOnboarding();
  const dismissAll = useDismissOnboarding();
  const [listOpen, setListOpen] = useState(false);
  if (!ctx?.ready || !ctx.state) return null;
  const { screenGuide, startGuide, state } = ctx;
  const staff = (STAFF_ROLES as readonly string[]).includes(me.role);
  const home = staff ? '/admin' : '/portal';
  const pending = screenGuide
    ? state.tours.find((tour) => tour.key === screenGuide)?.status === 'PENDING'
    : false;

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          data-tour="help"
          aria-label="Ayuda y guías"
          className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-heading hover:bg-accent-soft"
        >
          <CircleHelp aria-hidden="true" className="size-5" />
          {pending ? (
            <span
              aria-hidden="true"
              className="absolute top-2 right-2 size-2 rounded-full bg-info ring-2 ring-surface"
            />
          ) : null}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            className="z-50 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
          >
            <DropdownMenu.Label className="px-3 pt-2 pb-1 text-xs font-semibold text-muted">
              Ayuda
            </DropdownMenu.Label>
            {screenGuide ? (
              <DropdownMenu.Item className={menuItemClass} onSelect={() => startGuide(screenGuide)}>
                <Compass aria-hidden="true" />
                Guía de esta pantalla
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item className={menuItemClass} onSelect={() => setListOpen(true)}>
              <BookOpen aria-hidden="true" />
              Todas las guías
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={menuItemClass}
              onSelect={() => {
                if (state.checklist.dismissed) {
                  save.mutate({ tour: 'checklist', status: 'COMPLETED', step: 0 });
                }
                router.push(`${home}#primeros-pasos`);
              }}
            >
              <ListChecks aria-hidden="true" />
              Primeros pasos
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item
              className={menuItemClass}
              disabled={reset.isPending}
              onSelect={() => reset.mutate()}
            >
              <RotateCcw aria-hidden="true" />
              Reiniciar las guías
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={menuItemClass}
              disabled={dismissAll.isPending}
              onSelect={() => dismissAll.mutate()}
            >
              <BellOff aria-hidden="true" />
              No mostrar sugerencias
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <GuidesDialog
        open={listOpen}
        onOpenChange={setListOpen}
        tours={state.tours}
        onPick={(key) => {
          setListOpen(false);
          startGuide(key);
        }}
      />
    </>
  );
}
