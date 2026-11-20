'use client';

import { MailWarning } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { bulkDoneMessage, previewLines, testModeNotice } from '@/lib/billing/debt-reminders';
import { useDebtReminderPreview, useSendDebtReminders } from '@/lib/billing/debt-reminders-api';
import { useActiveSite } from '@/lib/site/site-context';

/**
 * F16 · "Enviar avisos a todos los morosos" of the active site (B13 `GET /debt-reminders/preview`
 * + `POST /debt-reminders`). The API needs ONE site: with "all sites" the button explains it.
 */
export function DebtRemindersAction({ onDone }: { onDone: (message: string) => void }) {
  const { siteId, site } = useActiveSite();
  const [open, setOpen] = useState(false);
  const preview = useDebtReminderPreview(siteId, open);
  const send = useSendDebtReminders();

  if (siteId === null) {
    return (
      <p className="text-sm text-muted">
        Para enviar avisos de deuda por correo, elige un local en el selector de arriba.
      </p>
    );
  }
  const ready = preview.data?.emailEnabled === true && preview.data.toSend > 0;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          send.reset();
          setOpen(true);
        }}
      >
        <MailWarning aria-hidden="true" />
        Enviar avisos a todos los morosos
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Avisos de deuda por correo"
        description={site ? `Local ${site.code} · ${site.name}` : undefined}
        size="sm"
        dismissible={!send.isPending}
        footer={
          <>
            <Button variant="secondary" disabled={send.isPending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={!ready || send.isPending}
              onClick={() =>
                send.mutate(siteId, {
                  onSuccess: (result) => {
                    setOpen(false);
                    onDone(bulkDoneMessage(result));
                  },
                })
              }
            >
              {send.isPending ? <Spinner /> : null}
              {preview.data && preview.data.toSend > 0
                ? `Enviar ${preview.data.toSend} ${preview.data.toSend === 1 ? 'correo' : 'correos'}`
                : 'Enviar'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink">
          {preview.isPending ? (
            <Spinner label="Revisando a los alumnos con deuda" />
          ) : preview.isError ? (
            <Alert tone="error">
              <p>{errorMessage(preview.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => preview.refetch()}>
                Reintentar
              </Button>
            </Alert>
          ) : !preview.data.emailEnabled ? (
            <Alert tone="error">
              <p>El envío de correos de deuda está desactivado en el servidor.</p>
            </Alert>
          ) : (
            <>
              <ul className="list-disc space-y-1 pl-5">
                {previewLines(preview.data).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className="text-muted">
                Cada familia recibe también un aviso en su portal. Solo se cuenta lo vencido según
                el cronograma de pagos.
              </p>
              {testModeNotice(preview.data) ? (
                <Alert tone="info">
                  <p>{testModeNotice(preview.data)}</p>
                </Alert>
              ) : null}
            </>
          )}
          {send.error ? <Alert tone="error">{errorMessage(send.error)}</Alert> : null}
        </div>
      </Modal>
    </>
  );
}
