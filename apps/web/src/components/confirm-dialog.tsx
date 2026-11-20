'use client';

import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';

/** "Are you sure?" for destructive or sensitive actions; shows the API error inside. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  danger = false,
  pending,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  pending: boolean;
  error: unknown;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            className={
              danger ? 'bg-danger-solid hover:bg-danger-solid/90 active:bg-danger-solid' : undefined
            }
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? <Spinner /> : null}
            {confirmLabel}
          </Button>
        </>
      }
    >
      {/* F20: destructive confirmations carry the same warning mark in every screen. */}
      <div className="flex gap-3">
        {danger ? (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
            <TriangleAlert aria-hidden="true" className="size-5" />
          </span>
        ) : null}
        <div className="min-w-0 flex-1 space-y-3 text-sm text-ink">
          {children}
          {error ? <Alert tone="error">{errorMessage(error)}</Alert> : null}
        </div>
      </div>
    </Modal>
  );
}
