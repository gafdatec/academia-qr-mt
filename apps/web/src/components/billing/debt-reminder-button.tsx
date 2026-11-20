'use client';

import { MailWarning } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { reminderDoneMessage } from '@/lib/billing/debt-reminders';
import { useSendDebtReminder } from '@/lib/billing/debt-reminders-api';
import { formatMoney } from '@/lib/format';

/**
 * F16 · "Enviar aviso de deuda" of one student (B13 `POST /students/:id/debt-reminder`).
 * Shown only when the student has overdue money; the API re-checks everything.
 */
export function DebtReminderButton({
  studentId,
  studentName,
  overdueAmount,
  onDone,
}: {
  studentId: string;
  studentName: string;
  overdueAmount: string;
  onDone: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const send = useSendDebtReminder();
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
        Enviar aviso de deuda
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Enviar aviso de deuda"
        confirmLabel="Enviar correo"
        pending={send.isPending}
        error={send.error}
        onConfirm={() =>
          send.mutate(studentId, {
            onSuccess: (result) => {
              setOpen(false);
              onDone(reminderDoneMessage(result, studentName));
            },
          })
        }
      >
        <p>
          Se enviará un correo al apoderado principal de <strong>{studentName}</strong> con lo
          vencido ({formatMoney(overdueAmount)}) y un aviso en su portal.
        </p>
        <p className="text-muted">Se envía como máximo un aviso de deuda por alumno al día.</p>
      </ConfirmDialog>
    </>
  );
}
