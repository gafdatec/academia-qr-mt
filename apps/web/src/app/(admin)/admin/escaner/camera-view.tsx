'use client';

import { Camera, CameraOff, Pause, ScanLine } from 'lucide-react';
import { type ReactNode, type RefObject, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { type CameraState, useQrCamera } from '@/lib/attendance/use-qr-camera';
import { useScreenAwake } from '@/lib/use-screen-awake';

const PROBLEMS: Partial<Record<CameraState, { title: string; text: string }>> = {
  insecure: {
    title: 'La cámara necesita una conexión segura',
    text: 'Abre el sistema con https:// (o desde el mismo equipo con localhost).',
  },
  denied: {
    title: 'No hay permiso para usar la cámara',
    text: 'Permite la cámara para este sitio en el navegador (ícono junto a la dirección) y vuelve a intentarlo.',
  },
  unavailable: {
    title: 'No encontramos una cámara disponible',
    text: 'Revisa que ninguna otra aplicación la esté usando y vuelve a intentarlo.',
  },
  error: {
    title: 'No se pudo abrir la cámara',
    text: 'Vuelve a intentarlo. Si sigue fallando, recarga la página.',
  },
};

/**
 * Live camera box with a frame overlay; the decoder loop lives in `useQrCamera`. F21: the camera
 * opens with a touch on "Empezar a escanear" (that touch also unlocks the sound), keeps the
 * screen on while it runs, and is low on phones so the answers stay in sight. `overlay` = the
 * answer flash and the session counter, drawn over the picture.
 */
export function CameraView({
  video,
  paused,
  onCode,
  onStart,
  overlay,
}: {
  video: RefObject<HTMLVideoElement | null>;
  paused: boolean;
  onCode: (text: string) => void;
  /** Called inside the touch that opens the camera (audio unlock). */
  onStart: () => void;
  overlay?: ReactNode;
}) {
  const [active, setActive] = useState(false);
  const [started, setStarted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const state = useQrCamera({ video, active, paused, onCode, attempt });
  const problem = active ? PROBLEMS[state] : undefined;
  useScreenAwake(active && state === 'scanning');

  const start = () => {
    onStart();
    setStarted(true);
    setActive(true);
  };

  return (
    <div
      data-tour="scanner-camera"
      className="relative mx-auto h-[42dvh] max-h-[26rem] min-h-56 w-full max-w-md overflow-hidden rounded-2xl bg-brand-950 sm:aspect-square sm:h-auto sm:max-h-none"
    >
      <video
        ref={video}
        muted
        playsInline
        aria-label="Vista de la cámara"
        className="size-full object-cover"
      />
      {active && state === 'scanning' ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[12%] rounded-2xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)]"
          />
          <Button
            variant="secondary"
            size="sm"
            aria-label="Pausar cámara"
            className="absolute bottom-2 left-2 z-[5] min-w-11"
            onClick={() => setActive(false)}
          >
            <Pause aria-hidden="true" />
          </Button>
        </>
      ) : null}
      {active && state === 'starting' ? (
        <div className="absolute inset-0 flex items-center justify-center text-on-primary">
          <Spinner className="size-8" label="Abriendo la cámara" />
        </div>
      ) : null}
      {!active ? (
        <div className="on-brand absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-on-primary">
          {started ? (
            <CameraOff aria-hidden="true" className="size-10" />
          ) : (
            <ScanLine aria-hidden="true" className="size-10" />
          )}
          <p className="font-semibold">{started ? 'Cámara en pausa' : 'Cámara apagada'}</p>
          <Button className="min-h-14 px-6 text-base" onClick={start}>
            <Camera aria-hidden="true" />
            {started ? 'Reanudar cámara' : 'Empezar a escanear'}
          </Button>
          <p className="text-sm text-on-primary/80">
            {started
              ? 'El lector USB o Bluetooth sigue funcionando.'
              : 'Abre la cámara y activa el sonido. También puedes usar un lector USB o Bluetooth.'}
          </p>
        </div>
      ) : null}
      {problem ? (
        <div
          role="alert"
          className="on-brand absolute inset-0 flex flex-col items-center justify-center gap-3 bg-brand-950/90 p-6 text-center text-on-primary"
        >
          <CameraOff aria-hidden="true" className="size-10" />
          <p className="font-semibold">{problem.title}</p>
          <p className="text-sm text-on-primary/80">{problem.text}</p>
          {state !== 'insecure' ? (
            <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              <Camera aria-hidden="true" />
              Reintentar
            </Button>
          ) : null}
        </div>
      ) : null}
      {overlay}
    </div>
  );
}
