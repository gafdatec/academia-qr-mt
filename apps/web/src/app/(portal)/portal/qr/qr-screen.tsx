'use client';

import { CloudOff, QrCode } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { NextClassLine } from '@/components/catalog/next-class-line';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { qrImageSrc } from '@/lib/attendance/qr-api';
import { useSession } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';
import { useSessionSource } from '@/lib/offline/offline-context';
import { fullName } from '@/lib/people/labels';
import type { QrOwner } from '@/lib/portal/family-qr-store';
import { type FamilyQr, useFamilyQr, useMyStudents, useSavedQrs } from '@/lib/portal/portal-api';
import { readHashId } from '@/lib/portal/routes';
import { useScreenAwake } from '@/lib/use-screen-awake';
import { cn } from '@/lib/utils';

function subscribeHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** The student picked by the link that opened the page (`/portal/qr#<id>`). */
function useHashId(): string | null {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => '',
  );
  return readHashId(hash);
}

/**
 * The family's QR, large, one student at a time (F9, decision 16). With a connection the API is
 * asked first and the phone's copy is replaced; without one the copy is shown with its date.
 */
export function QrScreen() {
  const me = useSession();
  const online = useSessionSource() === 'server';
  const hashId = useHashId();
  const [picked, setPicked] = useState<string | null>(null);
  const students = useMyStudents(online);
  const saved = useSavedQrs(me.id);

  // The server's list wins; until it answers (or without a connection) the saved copies do.
  const owners: QrOwner[] | null = students.data
    ? students.data.items.map((s) => ({ id: s.id, firstName: s.firstName, lastName: s.lastName }))
    : saved.data && (saved.data.length > 0 || !online || students.isError)
      ? saved.data.map((s) => ({ id: s.studentId, firstName: s.firstName, lastName: s.lastName }))
      : null;
  const wanted = picked ?? hashId;
  const owner = owners?.find((o) => o.id === wanted) ?? owners?.[0] ?? null;
  const qr = useFamilyQr(me.id, owner);
  useScreenAwake(Boolean(qr.data));

  if (owners === null) {
    if (students.isError && saved.isFetched) {
      return (
        <Alert tone="error">
          <p>{errorMessage(students.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => students.refetch()}>
            Reintentar
          </Button>
        </Alert>
      );
    }
    return (
      <div className="flex justify-center py-16 text-heading">
        <Spinner className="size-8" label="Cargando código QR" />
      </div>
    );
  }
  if (owner === null) {
    return (
      <Alert tone="info">
        <p>
          {online
            ? 'Tu cuenta todavía no tiene alumnos vinculados. Comunícate con la academia.'
            : 'No hay un código QR guardado en este celular. Conéctate a Internet y abre esta pantalla una vez para guardarlo.'}
        </p>
      </Alert>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-5 text-center">
      <h1 className="text-2xl font-bold tracking-tight text-heading">Código QR de asistencia</h1>
      {owners.length > 1 ? (
        <fieldset data-tour="portal-qr-picker">
          <legend className="sr-only">Alumno</legend>
          <div className="flex flex-wrap justify-center gap-2">
            {owners.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={o.id === owner.id}
                onClick={() => setPicked(o.id)}
                className={cn(
                  'min-h-11 rounded-full border px-4 text-sm font-semibold',
                  o.id === owner.id
                    ? 'border-primary bg-primary text-on-primary'
                    : 'border-line bg-surface text-heading hover:bg-accent-soft',
                )}
              >
                {o.firstName}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {qr.isPending ? (
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando código QR" />
        </div>
      ) : qr.isError ? (
        <Alert tone="error" className="text-left">
          <p>{errorMessage(qr.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => qr.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <QrCard qr={qr.data} owner={owner} />
      )}
      {/* F16: next class and coach (needs the server; the QR itself works without it). */}
      {online && qr.data ? <NextClassLine studentId={owner.id} className="text-left" /> : null}
    </div>
  );
}

function QrCard({ qr, owner }: { qr: FamilyQr; owner: QrOwner }) {
  const name = fullName(owner);
  const src = qrImageSrc(qr.svg);
  if (!src) {
    return (
      <Alert tone="error" className="text-left">
        El código recibido no es válido. Conéctate a Internet y vuelve a abrir esta pantalla.
      </Alert>
    );
  }
  return (
    <div data-tour="portal-qr-card" className="space-y-4">
      <div className="theme-light rounded-2xl border border-line bg-surface p-4 shadow-sm">
        {/* biome-ignore lint/performance/noImgElement: inline data URL of the API's SVG (an image never runs scripts) */}
        <img
          src={src}
          alt={`Código QR de asistencia de ${name}`}
          width={320}
          height={320}
          className="mx-auto aspect-square w-full max-w-80"
        />
        <p className="mt-3 text-xl font-bold break-words text-heading">{name}</p>
      </div>
      <p className="flex items-center justify-center gap-2 text-sm text-muted">
        <QrCode aria-hidden="true" className="size-4 shrink-0" />
        Muéstralo al llegar para registrar la asistencia. Sube el brillo de la pantalla.
      </p>
      {qr.source === 'device' ? (
        <Alert tone="info" className="text-left">
          <p className="flex items-center gap-2 font-semibold">
            <CloudOff aria-hidden="true" className="size-4 shrink-0" />
            Copia guardada en este celular
          </p>
          <p>Guardada: {formatDateTime(new Date(qr.savedAt).toISOString())}</p>
          <p>
            Si la academia generó un código nuevo después de esa fecha, este ya no sirve: conéctate
            a Internet para actualizarlo.
          </p>
        </Alert>
      ) : (
        <p className="text-xs text-muted">
          Quedó guardado en este celular: lo podrás mostrar aunque no tengas Internet. No lo
          compartas; quien lo tenga puede registrar la asistencia.
        </p>
      )}
    </div>
  );
}
