'use client';

import type { StudentDto } from '@alq/shared';
import { Camera, Trash2 } from 'lucide-react';
import { type ChangeEvent, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { fullName } from '@/lib/people/labels';
import { isSafePhotoUrl, PHOTO_ACCEPT, PhotoError, preparePhoto } from '@/lib/people/photo';
import {
  useDeleteStudentPhoto,
  useStudentPhotoUrl,
  useUploadStudentPhoto,
} from '@/lib/people/students-api';

/**
 * Private photo (B6): shown through a short-lived signed URL, uploaded already resized and
 * re-encoded. Needs the image consent of at least one guardian (the API answers 409 otherwise).
 */
export function StudentPhoto({
  student,
  canWrite,
  onDone,
}: {
  student: StudentDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const photo = useStudentPhotoUrl(student.id, student.hasPhoto);
  const upload = useUploadStudentPhoto();
  const remove = useDeleteStudentPhoto();
  const input = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const hasConsent = student.guardians.some((g) => g.imageConsent);
  const name = fullName(student);
  const url =
    photo.data && isSafePhotoUrl(photo.data.url, window.location.origin) ? photo.data.url : null;
  const busy = preparing || upload.isPending;

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same file can be chosen again
    if (!file) return;
    setProblem(null);
    upload.reset();
    setPreparing(true);
    try {
      const blob = await preparePhoto(file);
      upload.mutate(
        { id: student.id, photo: blob },
        { onSuccess: () => onDone('Se guardó la foto.') },
      );
    } catch (error) {
      setProblem(error instanceof PhotoError ? error.message : 'No pudimos preparar la foto.');
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div data-tour="student-photo" className="flex flex-col items-center gap-3">
      <div className="relative size-32 overflow-hidden rounded-2xl xl:size-24 bg-accent-soft">
        {url ? (
          // biome-ignore lint/performance/noImgElement: signed private URL, next/image would proxy and cache it
          <img
            src={url}
            alt={`Foto de ${name}`}
            referrerPolicy="no-referrer"
            className="size-full object-cover"
            onError={() => {
              // an expired signed URL gets a new one; any other failure keeps the initials
              if (photo.data && Date.parse(photo.data.expiresAt) <= Date.now()) photo.refetch();
            }}
          />
        ) : student.hasPhoto && photo.isPending ? (
          <div className="flex size-full items-center justify-center text-heading">
            <Spinner label="Cargando foto" />
          </div>
        ) : (
          <PersonAvatar person={student} className="size-full rounded-none text-3xl" />
        )}
      </div>
      {canWrite ? (
        <div className="flex flex-wrap justify-center gap-2">
          <input
            ref={input}
            type="file"
            accept={PHOTO_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFile}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={!hasConsent || busy}
            onClick={() => input.current?.click()}
          >
            {busy ? <Spinner /> : <Camera aria-hidden="true" />}
            {student.hasPhoto ? 'Cambiar foto' : 'Subir foto'}
          </Button>
          {student.hasPhoto ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden="true" />
              Quitar
            </Button>
          ) : null}
        </div>
      ) : null}
      {canWrite && !hasConsent ? (
        <p className="max-w-56 text-center text-xs text-muted">
          Para subir su foto, un apoderado debe autorizar el uso de su imagen.
        </p>
      ) : null}
      {problem || upload.error ? (
        <p role="alert" className="max-w-64 text-center text-sm font-medium text-danger">
          {problem ?? errorMessage(upload.error)}
        </p>
      ) : null}
      {photo.isError ? (
        <p className="max-w-64 text-center text-xs text-muted">{errorMessage(photo.error)}</p>
      ) : null}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) {
            setConfirming(false);
            remove.reset();
          }
        }}
        title="Quitar foto"
        confirmLabel="Quitar foto"
        danger
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          remove.mutate(student.id, {
            onSuccess: () => {
              setConfirming(false);
              onDone('Se quitó la foto.');
            },
          })
        }
      >
        <p>Se eliminará la foto de {name}. Podrás subir otra después.</p>
      </ConfirmDialog>
    </div>
  );
}
