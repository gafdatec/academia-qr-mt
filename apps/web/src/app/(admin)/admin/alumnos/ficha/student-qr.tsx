'use client';

import { can, type StudentDto } from '@alq/shared';
import { Download, QrCode, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { qrImageSrc, useRotateQr, useStudentQr } from '@/lib/attendance/qr-api';
import { useSession } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';
import { fullName } from '@/lib/people/labels';

/**
 * The student's QR (B8). It works like a key (anyone holding it can check the student in), so
 * it is loaded only when staff open it and dropped from memory when they close it. Rotating
 * makes every previous copy (screenshots, prints) stop working.
 * F35: a mini card of the record's header; the code opens in a dialog (big enough to scan from
 * the staff's screen) and leaves memory when the dialog closes.
 */
export function StudentQr({
  student,
  onDone,
}: {
  student: StudentDto;
  onDone: (message: string) => void;
}) {
  const me = useSession();
  const canRotate = can(me.role, 'qr', 'write');
  const [shown, setShown] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const rotate = useRotateQr();
  const name = fullName(student);
  const cleanReason = reason.trim().replace(/\s+/g, ' ');
  const reasonInvalid =
    cleanReason.length > 0 && (cleanReason.length < 3 || cleanReason.length > 200);

  return (
    <section data-tour="student-qr" aria-labelledby="student-qr-title" className="space-y-2">
      <h2
        id="student-qr-title"
        className="flex items-center gap-2 text-base font-bold text-heading"
      >
        <QrCode aria-hidden="true" className="size-4" />
        Código QR de asistencia
      </h2>
      <p className="text-sm text-muted">Para el escáner. Compártelo solo con la familia.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => setShown(true)}>
          <QrCode aria-hidden="true" />
          Mostrar QR
        </Button>
        {canRotate ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setReason('');
              rotate.reset();
              setConfirming(true);
            }}
          >
            <RefreshCw aria-hidden="true" />
            Generar QR nuevo
          </Button>
        ) : null}
      </div>

      <Modal
        open={shown}
        onOpenChange={setShown}
        size="sm"
        title="Código QR de asistencia"
        description={name}
      >
        {shown ? <QrImage studentId={student.id} name={name} /> : null}
      </Modal>

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}
        title="Generar QR nuevo"
        confirmLabel="Generar QR nuevo"
        danger
        pending={rotate.isPending}
        error={rotate.error}
        onConfirm={() => {
          if (reasonInvalid) return;
          rotate.mutate(
            { studentId: student.id, input: cleanReason ? { reason: cleanReason } : {} },
            {
              onSuccess: (qr) => {
                setConfirming(false);
                onDone(
                  `Se generó el QR nuevo de ${name} (versión ${qr.qrVersion}). El anterior ya no funciona: envíale el nuevo.`,
                );
              },
            },
          );
        }}
      >
        <p>
          El QR actual de {name} dejará de funcionar de inmediato, también sus capturas o
          impresiones. Úsalo si perdió el celular o si el código se compartió.
        </p>
        <FormField
          id="qr-rotate-reason"
          label="Motivo"
          optional
          error={reasonInvalid ? 'Usa de 3 a 200 caracteres.' : undefined}
        >
          {(c) => (
            <Input
              {...c}
              value={reason}
              maxLength={200}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
      </ConfirmDialog>
    </section>
  );
}

function QrImage({ studentId, name }: { studentId: string; name: string }) {
  const qr = useStudentQr(studentId, true);
  if (qr.isPending) return <Spinner label="Cargando QR" />;
  if (qr.isError) return <Alert tone="error">{errorMessage(qr.error)}</Alert>;
  const src = qrImageSrc(qr.data.svg);
  if (!src) return <Alert tone="error">El QR recibido no es válido. Recarga la página.</Alert>;
  return (
    <div className="flex flex-col items-center gap-2">
      {/* biome-ignore lint/performance/noImgElement: inline data URL of the API's SVG */}
      <img
        src={src}
        alt={`Código QR de asistencia de ${name}`}
        width={240}
        height={240}
        className="theme-light size-60 rounded-lg border border-line bg-surface p-2"
      />
      <p className="text-xs text-muted">
        Versión {qr.data.qrVersion}
        {qr.data.rotatedAt ? ` · renovado el ${formatDateTime(qr.data.rotatedAt)}` : ''}
      </p>
      <Button asChild variant="ghost" size="sm">
        <a href={src} download={`qr-${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.svg`}>
          <Download aria-hidden="true" />
          Descargar
        </a>
      </Button>
    </div>
  );
}
