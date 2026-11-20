'use client';

import { CircleCheck, CircleX, CopyCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Button } from '@/components/ui/button';
import type { Flash, FlashTone } from '@/lib/attendance/scan-flash';
import { fullName } from '@/lib/people/labels';
import { isSafePhotoUrl } from '@/lib/people/photo';
import { cn } from '@/lib/utils';

const BACKGROUND: Record<FlashTone, string> = {
  success: 'bg-success-solid',
  warning: 'bg-warning-solid',
  neutral: 'bg-info-solid',
  danger: 'bg-danger-solid',
};
/** Text of the white "Entendido" button (same contrast pair as the white text on the color). */
const BUTTON_TEXT: Record<FlashTone, string> = {
  success: 'text-success-solid',
  warning: 'text-warning-solid',
  neutral: 'text-info-solid',
  danger: 'text-danger-solid',
};
const ICON: Record<FlashTone, typeof CircleCheck> = {
  success: CircleCheck,
  warning: TriangleAlert,
  neutral: CopyCheck,
  danger: CircleX,
};

/**
 * F21 · answer drawn over the camera (the camera is paused while it shows). Good readings close
 * by themselves (or with a touch); a debt alert or a refusal waits for "Entendido".
 */
export function ScanFlash({
  flash,
  waiting,
  onClose,
}: {
  flash: Flash & { id: number };
  /** A reader tried to read while this flash waits for "Entendido". */
  waiting: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (flash.sticky) return;
    const timer = setTimeout(onClose, flash.ms);
    return () => clearTimeout(timer);
  }, [flash, onClose]);

  const Icon = ICON[flash.tone];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a touch closes a good answer early; keyboard users get the same from the timer, refusals have a real button
    // biome-ignore lint/a11y/useKeyWithClickEvents: see above
    <div
      data-testid="scan-flash"
      data-tone={flash.tone}
      onClick={flash.sticky ? undefined : onClose}
      className={cn(
        'on-brand absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 overflow-y-auto p-4 text-center text-on-primary',
        BACKGROUND[flash.tone],
      )}
    >
      <div role={flash.sticky ? 'alert' : 'status'} className="flex flex-col items-center gap-2">
        <p className="flex items-center gap-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
          <Icon aria-hidden="true" className="size-9 shrink-0" strokeWidth={2.5} />
          {flash.title}
        </p>
        {flash.student ? (
          <div className="flex items-center gap-3">
            <FlashPhoto student={flash.student} url={flash.photoUrl} />
            <p className="text-lg font-bold break-words">{fullName(flash.student)}</p>
          </div>
        ) : null}
        {flash.detail ? <p className="text-sm font-semibold">{flash.detail}</p> : null}
        {flash.debt ? (
          <p className="rounded-lg bg-on-primary px-3 py-1.5 text-base font-extrabold text-warning-solid">
            Cuota vencida · {flash.debt}
          </p>
        ) : null}
      </div>
      {flash.sticky ? (
        <>
          <Button
            autoFocus
            onClick={onClose}
            className={cn(
              'min-h-12 bg-on-primary px-8 text-base hover:bg-on-primary/90 active:bg-on-primary',
              BUTTON_TEXT[flash.tone],
            )}
          >
            Entendido
          </Button>
          {waiting ? (
            <p className="text-sm font-semibold">Toca «Entendido» para seguir leyendo QR.</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function FlashPhoto({
  student,
  url,
}: {
  student: { firstName: string; lastName: string };
  url: string | null;
}) {
  const [broken, setBroken] = useState(false);
  const safe = url && !broken && isSafePhotoUrl(url, window.location.origin) ? url : null;
  return safe ? (
    // biome-ignore lint/performance/noImgElement: signed private URL, next/image would proxy and cache it
    <img
      src={safe}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="size-14 shrink-0 rounded-xl object-cover ring-2 ring-on-primary"
    />
  ) : (
    <PersonAvatar person={student} className="size-14 rounded-xl text-lg" />
  );
}

/** "6 registrados" over the corner of the camera: readings recorded in this session. */
export function ScanCounter({ count }: { count: number }) {
  return (
    <p
      aria-live="polite"
      className="absolute top-2 right-2 z-20 flex items-center gap-1.5 rounded-full bg-surface/95 px-3 py-1 text-sm font-bold text-heading shadow"
    >
      <CircleCheck aria-hidden="true" className="size-4 text-success" />
      {count === 1 ? '1 registrado' : `${count} registrados`}
    </p>
  );
}
