'use client';

import { useEffect, useState } from 'react';
import {
  allChecked,
  LegalAcceptanceFields,
  type LegalChecks,
  pendingDocuments,
  toAcceptances,
} from '@/components/subscription/legal-acceptance-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { useAcceptLegal, useLegalPreview } from '@/lib/subscription/subscription-api';

/**
 * F22 · accept the documents again without a new license (B17 `POST /legal/acceptances`): a
 * new version of a template, or new data in the academy profile.
 */
export function AcceptLegalDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [checks, setChecks] = useState<LegalChecks>({});
  const preview = useLegalPreview(open);
  const accept = useAcceptLegal();
  const { reset } = accept;

  useEffect(() => {
    if (!open) return;
    setChecks({});
    reset();
  }, [open, reset]);

  const docs = preview.data ?? [];
  const pending = accept.isPending;
  const nothing = preview.isSuccess && pendingDocuments(docs).length === 0;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="lg"
      title="Aceptar documentos"
      description="Cambiaron los documentos del servicio o los datos de tu academia: revísalos y acéptalos."
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {nothing ? 'Cerrar' : 'Cancelar'}
          </Button>
          {nothing ? null : (
            <Button
              disabled={pending || !preview.isSuccess || !allChecked(docs, checks)}
              onClick={() =>
                accept.mutate(toAcceptances(docs, checks), {
                  onSuccess: () => onDone('Se guardó la aceptación de los documentos.'),
                  onError: (error) => {
                    if (isApiError(error) && error.code === 'LEGAL_DOCUMENT_CHANGED') {
                      setChecks({});
                      void preview.refetch();
                    }
                  },
                })
              }
            >
              {pending ? <Spinner /> : null}
              Aceptar documentos
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {accept.isError ? <Alert tone="error">{errorMessage(accept.error)}</Alert> : null}
        {preview.isPending ? (
          <div className="flex justify-center py-6 text-heading">
            <Spinner className="size-6" label="Cargando documentos" />
          </div>
        ) : preview.isError ? (
          <Alert tone="error">
            <p>{errorMessage(preview.error)}</p>
            <Button variant="secondary" size="sm" onClick={() => preview.refetch()}>
              Reintentar
            </Button>
          </Alert>
        ) : nothing ? (
          <Alert tone="success">Todos los documentos vigentes ya están aceptados.</Alert>
        ) : (
          <LegalAcceptanceFields
            docs={docs}
            checks={checks}
            onChange={setChecks}
            disabled={pending}
          />
        )}
      </div>
    </Modal>
  );
}
