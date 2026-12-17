'use client';

import type { MeResponse, UserRole } from '@alq/shared';
import {
  CalendarCheck,
  ChartColumn,
  Eye,
  type LucideIcon,
  MapPin,
  QrCode,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { gsap, useGSAP } from '@/lib/onboarding/gsap';
import { MOTION_QUERIES } from '@/lib/onboarding/motion';
import { useBrand } from '@/lib/tenancy/brand-context';

interface Feature {
  icon: LucideIcon;
  title: string;
  text: string;
}

const FEATURES: Record<UserRole, readonly Feature[]> = {
  SYSTEM_ADMIN: [
    {
      icon: MapPin,
      title: 'Configura la academia',
      text: 'Locales, usuarios, planes de cuota y grupos, en el orden de «Primeros pasos».',
    },
    {
      icon: QrCode,
      title: 'Asistencia con QR',
      text: 'Desde el celular del local, también sin Internet. La familia recibe el aviso.',
    },
    {
      icon: Wallet,
      title: 'Cuotas y pagos al día',
      text: 'Cuotas automáticas, recibos y aviso de deuda al marcar la asistencia.',
    },
  ],
  SITE_ADMIN: [
    {
      icon: QrCode,
      title: 'Asistencia con QR',
      text: 'Abre el escáner y lee el código del alumno. Funciona también sin Internet.',
    },
    {
      icon: Users,
      title: 'Alumnos y apoderados',
      text: 'Registra a cada alumno con su apoderado y matricúlalo en su grupo.',
    },
    {
      icon: Wallet,
      title: 'Cobros y recibos',
      text: 'Registra pagos, entrega recibos y revisa quién tiene cuotas vencidas.',
    },
  ],
  GENERAL_ADMIN: [
    {
      icon: Eye,
      title: 'Todos los locales',
      text: 'Elige un local con el selector o mira todos juntos. Tu rol es de consulta.',
    },
    {
      icon: CalendarCheck,
      title: 'Asistencia y pagos',
      text: 'Quién vino, quién debe y cuánto se cobró, por día y por local.',
    },
    {
      icon: ChartColumn,
      title: 'Reportes',
      text: 'Padrón, asistencia, pagos y morosidad en Excel o CSV.',
    },
  ],
  GUARDIAN: [
    {
      icon: QrCode,
      title: 'El código QR de tus hijos',
      text: 'Lo muestran al llegar y la asistencia queda registrada. Sirve sin Internet.',
    },
    {
      icon: CalendarCheck,
      title: 'Horario y asistencias',
      text: 'Los días de clase, el profesor y cada asistencia registrada.',
    },
    {
      icon: Wallet,
      title: 'Pagos y vencimientos',
      text: 'Las cuotas, cuándo vencen y lo que ya pagaste.',
    },
  ],
  STUDENT: [
    {
      icon: QrCode,
      title: 'Tu código QR',
      text: 'Muéstralo al llegar para registrar tu asistencia. Sirve sin Internet.',
    },
    {
      icon: CalendarCheck,
      title: 'Tu horario',
      text: 'Los días y horas de tus clases, con tu grupo y profesor.',
    },
    {
      icon: Sparkles,
      title: 'Tus asistencias',
      text: 'Cada clase a la que viniste, mes a mes.',
    },
  ],
};

/**
 * F25 · first sign-in of every role. Modal on purpose (one decision, then it never comes back):
 * "Empezar recorrido", "Ahora no" (the guides stay in the help menu) or "No volver a mostrar".
 * GSAP: card, brand badge and the three features in cascade; final state at once when the
 * system asks for less movement.
 */
export function WelcomeDialog({
  open,
  me,
  onStart,
  onLater,
  onNever,
}: {
  open: boolean;
  me: MeResponse;
  onStart: () => void;
  onLater: () => void;
  onNever: () => void;
}) {
  const brand = useBrand();
  const scope = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const features = FEATURES[me.role];

  useGSAP(
    () => {
      if (!open || !scope.current) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_QUERIES.full, () => {
        gsap
          .timeline({ defaults: { ease: 'power3.out' } })
          .from('[data-welcome="card"]', { autoAlpha: 0, y: 24, scale: 0.96, duration: 0.45 })
          .from(
            '[data-welcome="badge"]',
            { scale: 0.4, rotation: -12, autoAlpha: 0, duration: 0.5, ease: 'back.out(2)' },
            '-=0.25',
          )
          .from('[data-welcome="text"]', { autoAlpha: 0, y: 8, duration: 0.3, stagger: 0.06 }, '<')
          .from(
            '[data-welcome="feature"]',
            { autoAlpha: 0, x: -14, duration: 0.35, stagger: 0.08 },
            '-=0.15',
          )
          .from('[data-welcome="actions"]', { autoAlpha: 0, y: 6, duration: 0.25 }, '-=0.1');
      });
      return () => mm.revert();
    },
    { scope, dependencies: [open], revertOnUpdate: true },
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (next ? undefined : onLater())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-brand-950/60" />
        <DialogPrimitive.Content
          ref={scope}
          data-testid="onboarding-welcome"
          // The main action gets the focus (Enter starts the tour), not the first button.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            start.current?.focus();
          }}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 focus:outline-none"
        >
          <div
            data-welcome="card"
            className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl bg-surface shadow-2xl"
          >
            <div className="relative overflow-hidden rounded-t-2xl on-brand bg-brand-900 px-6 pt-6 pb-5 text-white">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-brand-500/30"
              />
              <span
                data-welcome="badge"
                aria-hidden="true"
                className="relative inline-flex size-12 items-center justify-center rounded-xl bg-white/15 text-lg font-extrabold"
              >
                {brand.initials}
              </span>
              <DialogPrimitive.Title
                data-welcome="text"
                className="relative mt-4 text-2xl font-bold tracking-tight"
              >
                Te damos la bienvenida, {me.firstName}
              </DialogPrimitive.Title>
              <p data-welcome="text" className="relative mt-1 text-sm text-brand-100">
                {ROLE_LABELS[me.role]} · {brand.name}
              </p>
            </div>
            <div className="space-y-5 px-6 py-5">
              <DialogPrimitive.Description data-welcome="text" className="text-ink">
                Te mostramos lo esencial en un minuto. Puedes volver a ver cualquier guía desde el
                botón de ayuda <span className="font-semibold text-heading">(?)</span> de arriba.
              </DialogPrimitive.Description>
              <ul className="space-y-3">
                {features.map((feature) => (
                  <li key={feature.title} data-welcome="feature" className="flex gap-3">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <feature.icon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-heading">{feature.title}</span>
                      <span className="block text-sm text-muted">{feature.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div data-welcome="actions" className="space-y-3">
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="secondary" onClick={onLater}>
                    Ahora no
                  </Button>
                  <Button ref={start} onClick={onStart}>
                    <Sparkles aria-hidden="true" />
                    Empezar recorrido
                  </Button>
                </div>
                <p className="text-center text-sm sm:text-right">
                  <button
                    type="button"
                    onClick={onNever}
                    className="min-h-9 rounded font-medium text-muted underline-offset-4 hover:text-heading hover:underline pointer-coarse:min-h-11"
                  >
                    No volver a mostrar las guías
                  </button>
                </p>
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
