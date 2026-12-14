'use client';

import type { WhatsappReminderPreviewDto } from '@alq/shared';
import { MessageCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { reminderCountLabel, whatsappDoneMessage } from '@/lib/billing/whatsapp';
import { useRecordWhatsapp, useWhatsappPreview } from '@/lib/billing/whatsapp-api';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';

/**
 * F39 · "Recordar por WhatsApp" of one student (B37). The dialog shows the message the API wrote
 * from the academy template; "Abrir WhatsApp" is a real link (`wa.me`, opened by the browser on
 * the click itself, so no pop-up blocker) and records the reminder at the same time: one count
 * per overdue charge, once per dialog (`clientRef`).
 */
export function WhatsappReminderButton({
  studentId,
  studentName,
  onDone,
  disabledReason,
}: {
  studentId: string;
  studentName: string;
  onDone: (message: string) => void;
  /** Shown instead of opening the dialog (e.g. no guardian with WhatsApp). */
  disabledReason?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [clientRef, setClientRef] = useState('');
  const [guardianId, setGuardianId] = useState<string | null>(null);
  const preview = useWhatsappPreview(studentId, guardianId, open);
  const record = useRecordWhatsapp();
  const hintId = useId();

  const start = () => {
    record.reset();
    setGuardianId(null);
    setClientRef(uuidv7());
    setOpen(true);
  };
  const data = preview.data;
  const url = data?.url ?? null;

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={Boolean(disabledReason)}
        aria-describedby={disabledReason ? hintId : undefined}
        onClick={start}
      >
        <MessageCircle aria-hidden="true" />
        Recordar por WhatsApp
      </Button>
      {disabledReason ? (
        <span id={hintId} className="sr-only">
          {disabledReason}
        </span>
      ) : null}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Recordar por WhatsApp"
        description={studentName}
        size="md"
        dismissible={!record.isPending}
        footer={
          <>
            <Button variant="secondary" disabled={record.isPending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            {url && data?.guardianId && !preview.isFetching ? (
              <Button asChild>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    record.mutate(
                      { studentId, guardianId: data.guardianId ?? '', clientRef },
                      {
                        onSuccess: (result) => {
                          setOpen(false);
                          onDone(whatsappDoneMessage(result, studentName));
                        },
                      },
                    )
                  }
                >
                  {record.isPending ? <Spinner /> : <MessageCircle aria-hidden="true" />}
                  Abrir WhatsApp
                </a>
              </Button>
            ) : (
              <Button disabled>
                <MessageCircle aria-hidden="true" />
                Abrir WhatsApp
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4 text-sm text-ink">
          {preview.isPending ? (
            <Spinner label="Preparando el mensaje" />
          ) : preview.isError ? (
            <Alert tone="error">
              <p>{errorMessage(preview.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => preview.refetch()}>
                Reintentar
              </Button>
            </Alert>
          ) : data ? (
            <PreviewBody data={data} onGuardian={setGuardianId} />
          ) : null}
          {record.error ? <Alert tone="error">{errorMessage(record.error)}</Alert> : null}
        </div>
      </Modal>
    </>
  );
}

function PreviewBody({
  data,
  onGuardian,
}: {
  data: WhatsappReminderPreviewDto;
  onGuardian: (id: string) => void;
}) {
  const chosen = data.guardians.find((g) => g.guardianId === data.guardianId);
  return (
    <>
      {data.guardians.length > 1 ? (
        <FormField id={`${data.studentId}-whatsapp-to`} label="Para">
          {(c) => (
            <Select
              {...c}
              value={data.guardianId ?? ''}
              onChange={(e) => onGuardian(e.target.value)}
            >
              {data.guardians.map((g) => (
                <option key={g.guardianId} value={g.guardianId}>
                  {g.fullName}
                  {g.isPrimary ? ' (principal)' : ''} · {g.phoneMasked ?? 'sin WhatsApp'}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      ) : chosen ? (
        <p>
          <span className="font-semibold text-heading">Para:</span> {chosen.fullName} ·{' '}
          {chosen.phoneMasked ?? 'sin WhatsApp'}
        </p>
      ) : null}
      {!data.guardianId ? (
        <Alert tone="info">
          <p>El alumno no tiene un apoderado que reciba avisos.</p>
        </Alert>
      ) : !data.url ? (
        <Alert tone="info">
          <p>
            El celular de este apoderado no puede recibir WhatsApp. Corrige su número (9 dígitos,
            empieza con 9) en su ficha.
          </p>
        </Alert>
      ) : null}
      <div className="space-y-1">
        <p className="font-semibold text-heading">Mensaje</p>
        <p
          data-testid="whatsapp-message"
          className="rounded-lg border border-line bg-mist p-3 break-words whitespace-pre-wrap"
        >
          {data.message}
        </p>
      </div>
      <div className="space-y-1">
        <p className="font-semibold text-heading">Vencido: {formatMoney(data.overdueAmount)}</p>
        <ul className="space-y-1 text-muted">
          {data.charges.map((c) => (
            <li key={c.chargeId}>
              {c.description} · {formatMoney(c.overdueAmount)} · venció el{' '}
              {formatCalendarDate(c.dueDate)}
              {reminderCountLabel(c.reminderCount)
                ? ` · ${reminderCountLabel(c.reminderCount)}`
                : ''}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-muted">
        Se abrirá WhatsApp con el mensaje ya escrito. Para que llegue a la familia, presiona Enviar
        en WhatsApp.
      </p>
    </>
  );
}
