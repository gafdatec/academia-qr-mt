'use client';

import { OctagonX, ScanLine } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Button } from '@/components/ui/button';
import type { ScanAlarm } from '@/lib/attendance/scan-alarm';
import { fullName } from '@/lib/people/labels';

/**
 * F16 · red alarm over the whole screen (camera paused): a student without an enrollment in
 * force, paused or on leave. Nothing can be recorded from here. "Siguiente alumno" (or Escape)
 * closes it and the camera reads again.
 */
export function EnrollmentAlarm({
  alarm,
  onNext,
}: {
  alarm: ScanAlarm | null;
  onNext: () => void;
}) {
  return (
    <DialogPrimitive.Root
      open={alarm !== null}
      onOpenChange={(open) => {
        if (!open) onNext();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          role="alertdialog"
          onPointerDownOutside={(event) => event.preventDefault()}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto on-brand bg-danger-solid p-6 text-center text-on-primary focus:outline-none"
        >
          {alarm ? (
            <>
              <OctagonX aria-hidden="true" className="size-24 shrink-0" strokeWidth={2.5} />
              <div className="max-w-lg space-y-3">
                <DialogPrimitive.Title className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                  {alarm.title}
                </DialogPrimitive.Title>
                {alarm.student ? (
                  <p className="text-2xl font-bold break-words">{fullName(alarm.student)}</p>
                ) : null}
                <DialogPrimitive.Description className="text-lg font-semibold">
                  No se registró asistencia. {alarm.message}
                </DialogPrimitive.Description>
                <p className="text-base">
                  {alarm.reason === 'not-enrolled'
                    ? 'Pide a la familia que se acerque a la administración del local.'
                    : 'Revisa la matrícula en la ficha del alumno.'}
                </p>
                {alarm.fromCopy ? (
                  <p className="text-sm">Revisado con la copia del celular (sin conexión).</p>
                ) : null}
              </div>
              <DialogPrimitive.Close asChild>
                <Button
                  autoFocus
                  className="min-h-14 bg-on-primary px-8 text-lg text-danger-solid hover:bg-on-primary/90 active:bg-on-primary"
                >
                  <ScanLine aria-hidden="true" />
                  Siguiente alumno
                </Button>
              </DialogPrimitive.Close>
            </>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
