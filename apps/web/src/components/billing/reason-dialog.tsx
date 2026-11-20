'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type ReactNode, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { type ReasonFormInput, reasonFormSchema } from '@/lib/billing/billing-forms';

/**
 * Sensitive action with a mandatory, audited reason: waive a charge, void a payment, revert a
 * cancellation. The mutation is owned by the caller (pending/error come in).
 */
export function ReasonDialog({
  open,
  title,
  children,
  confirmLabel,
  hint,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  hint: string;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const form = useForm<ReasonFormInput, unknown, { reason: string }>({
    resolver: zodResolver(reasonFormSchema),
    defaultValues: { reason: '' },
  });
  const { reset, register, formState, handleSubmit } = form;
  useEffect(() => {
    if (open) reset({ reason: '' });
  }, [open, reset]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="reason-form"
            className="bg-danger-solid hover:bg-danger-solid/90 active:bg-danger-solid"
            disabled={pending}
          >
            {pending ? <Spinner /> : null}
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id="reason-form"
        noValidate
        onSubmit={handleSubmit((data) => onConfirm(data.reason))}
        className="space-y-3 text-sm text-ink"
      >
        {children}
        <FormField id="reason" label="Motivo" hint={hint} error={formState.errors.reason?.message}>
          {(c) => <Input {...c} {...register('reason')} maxLength={300} autoComplete="off" />}
        </FormField>
        {error ? <Alert tone="error">{errorMessage(error)}</Alert> : null}
      </form>
    </Modal>
  );
}
