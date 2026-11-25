'use client';

import type { MeSite } from '@alq/shared';
import { ClipboardList, HandCoins, NotebookPen, Usb, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ATTENDANCE_HREF } from '@/lib/attendance/labels';
import { useWindowFocused } from './use-keyboard-scanner';

/**
 * Title + actions of the scanner. Offline: manual record and payment from the site copy.
 * F21: one compact row on phones (icon buttons with their name for screen readers) and the
 * state of a USB / Bluetooth reader on computers.
 */
export function ScannerHeader({
  site,
  offlineMode,
  canCharge,
  soundOn,
  onToggleSound,
  onManual,
  onCharge,
}: {
  site: MeSite;
  offlineMode: boolean;
  /** billing.write (F8): offline payments. */
  canCharge: boolean;
  /** F16 → F21: tones of every answer (remembered on this phone). */
  soundOn: boolean;
  onToggleSound: () => void;
  onManual: () => void;
  onCharge: () => void;
}) {
  // F21: the reader types into the active window (this one must have the focus).
  const readerReady = useWindowFocused();
  return (
    <header
      data-tour="scanner-header"
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-heading sm:text-2xl">Escáner QR</h1>
        <p className="truncate text-sm text-muted sm:text-base">
          Local {site.code} · {site.name}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ReaderChip ready={readerReady} />
        <Button
          data-tour="scanner-sound"
          size="sm"
          variant="secondary"
          aria-pressed={soundOn}
          title={soundOn ? 'Silenciar los sonidos del escáner' : 'Activar los sonidos del escáner'}
          onClick={onToggleSound}
        >
          {soundOn ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          <Label>{soundOn ? 'Sonido sí' : 'Sonido no'}</Label>
        </Button>
        {offlineMode ? (
          <>
            <Button size="sm" variant="secondary" onClick={onManual}>
              <NotebookPen aria-hidden="true" />
              <Label>Registro manual</Label>
            </Button>
            {canCharge ? (
              <Button size="sm" variant="secondary" onClick={onCharge}>
                <HandCoins aria-hidden="true" />
                <Label>Cobro sin conexión</Label>
              </Button>
            ) : null}
          </>
        ) : (
          <Button asChild variant="secondary" size="sm">
            <Link href={ATTENDANCE_HREF}>
              <ClipboardList aria-hidden="true" />
              <Label>Asistencias del día</Label>
            </Link>
          </Button>
        )}
      </div>
    </header>
  );
}

/** Button text only from 640 px; phones show the icon (the name stays for screen readers). */
function Label({ children }: { children: string }) {
  return <span className="sr-only sm:not-sr-only">{children}</span>;
}

/**
 * Computers only (a reader on a phone is paired by Bluetooth and needs no hint). The reader types
 * into the active window: when another window has the focus, a click here brings it back.
 */
function ReaderChip({ ready }: { ready: boolean }) {
  return ready ? (
    <span className="hidden items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 text-sm font-semibold text-success pointer-fine:inline-flex">
      <Usb aria-hidden="true" className="size-4" />
      Lector USB listo
    </span>
  ) : (
    <Button
      size="sm"
      variant="secondary"
      className="hidden pointer-fine:inline-flex"
      onClick={() => window.focus()}
    >
      <Usb aria-hidden="true" />
      Haz clic aquí para usar el lector
    </Button>
  );
}
