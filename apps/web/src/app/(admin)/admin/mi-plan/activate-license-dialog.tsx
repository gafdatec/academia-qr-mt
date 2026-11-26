'use client';

import { LICENSE_MAX_LENGTH, LICENSE_PREFIX } from '@alq/shared';
import { FileSignature, KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  allChecked,
  LegalAcceptanceFields,
  type LegalChecks,
  toAcceptances,
} from '@/components/subscription/legal-acceptance-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { FormSection } from '@/components/ui/form-section';
import { Spinner } from '@/components/ui/spinner';
import { type ApiErrorCode, errorMessage, isApiError } from '@/lib/api/errors';
import { formatDate } from '@/lib/format';
import { planName } from '@/lib/subscription/labels';
import { useActivateLicense, useLegalPreview } from '@/lib/subscription/subscription-api';

/** Errors about the pasted text: shown under the field, not as a general alert. */
const TOKEN_CODES: readonly ApiErrorCode[] = [
  'LICENSE_INVALID',
  'LICENSE_INSTANCE_MISMATCH',
  'LICENSE_OUTDATED',
  'LICENSE_CUSTOMER_MISMATCH',
  'VALIDATION_FAILED',
];

/** Removes the spaces and line breaks an email or a chat adds when the text is copied. */
export function cleanLicenseText(text: string): string {
  return text.replaceAll(/\s+/g, '');
}

/**
 * F22 · activate a license (B17, decision 37): the text Gafda sent plus the acceptance of the
 * legal documents already filled with the academy data, in one request.
 */
export function ActivateLicenseDialog({
  open,
  profileReady,
  instanceId,
  onClose,
  onEditProfile,
  onDone,
}: {
  open: boolean;
  profileReady: boolean;
  /** Code Gafda needs to issue the license (null while the details load). */
  instanceId: string | null;
  onClose: () => void;
  onEditProfile: () => void;
  onDone: (message: string) => void;
}) {
  const [token, setToken] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [checks, setChecks] = useState<LegalChecks>({});
  const preview = useLegalPreview(open && profileReady);
  const activate = useActivateLicense();
  const { reset } = activate;

  useEffect(() => {
    if (!open) return;
    setToken('');
    setTokenError(null);
    setChecks({});
    reset();
  }, [open, reset]);

  const docs = preview.data ?? [];
  const pending = activate.isPending;
  const ready = profileReady && preview.isSuccess && allChecked(docs, checks);

  const submit = () => {
    const text = cleanLicenseText(token);
    if (!text.startsWith(`${LICENSE_PREFIX}.`)) {
      setTokenError(`Pega la licencia completa: empieza con ${LICENSE_PREFIX}.`);
      return;
    }
    setTokenError(null);
    activate.mutate(
      { token: text, acceptances: toAcceptances(docs, checks) },
      {
        onSuccess: (result) => {
          const { status } = result;
          const until = status.paidUntil ? ` hasta el ${formatDate(status.paidUntil)}` : '';
          onDone(
            result.activated
              ? `Licencia activada: plan ${planName(status.plan)} pagado${until}.`
              : 'Esa licencia ya estaba activa. Se guardó la aceptación de los documentos.',
          );
        },
        onError: (error) => {
          if (isApiError(error) && TOKEN_CODES.includes(error.code)) {
            setTokenError(errorMessage(error));
            reset();
          }
          if (isApiError(error) && error.code === 'LEGAL_DOCUMENT_CHANGED') {
            setChecks({});
            void preview.refetch();
          }
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="lg"
      title="Activar licencia"
      description="Pega la licencia que te envió Acadexy y acepta los documentos del servicio."
      dismissible={!pending}
      footer={
        profileReady ? (
          <>
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={pending || !ready || token.trim() === ''} onClick={submit}>
              {pending ? <Spinner /> : null}
              Activar licencia
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        )
      }
    >
      {!profileReady ? (
        <Alert tone="info">
          <p>
            Antes de activar, completa los datos de facturación y contrato: con ellos se llenan los
            documentos que vas a aceptar y deben coincidir con quien paga la licencia.
          </p>
          <Button size="sm" onClick={onEditProfile}>
            Completar datos
          </Button>
        </Alert>
      ) : (
        <div className="space-y-6">
          {activate.isError && !tokenError ? (
            <Alert tone="error">{errorMessage(activate.error)}</Alert>
          ) : null}
          <HowItWorks instanceId={instanceId} />
          <FormSection title="Licencia" icon={KeyRound}>
            <FormField
              id="license-token"
              label="Texto de la licencia"
              hint={`Empieza con ${LICENSE_PREFIX}. Cópialo completo del correo o WhatsApp de Acadexy.`}
              error={tokenError ?? undefined}
            >
              {(c) => (
                <textarea
                  {...c}
                  value={token}
                  rows={4}
                  maxLength={LICENSE_MAX_LENGTH + 200}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={pending}
                  onChange={(event) => setToken(event.target.value)}
                  className="block w-full rounded-lg border border-field bg-surface px-3 py-2 font-mono text-sm break-all text-ink focus-visible:border-focus focus-visible:outline-2 aria-invalid:border-danger"
                />
              )}
            </FormField>
          </FormSection>
          <FormSection
            title="Documentos del servicio"
            icon={FileSignature}
            description="Ya están llenados con los datos de tu academia. Léelos y marca cada uno."
          >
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
            ) : (
              <LegalAcceptanceFields
                docs={docs}
                checks={checks}
                onChange={setChecks}
                disabled={pending}
              />
            )}
          </FormSection>
        </div>
      )}
    </Modal>
  );
}

/** User review 22-nov-2026: where the license comes from, in three steps. */
function HowItWorks({ instanceId }: { instanceId: string | null }) {
  return (
    <details className="rounded-lg border border-line bg-mist/60 p-3 text-sm text-ink">
      <summary className="flex min-h-9 cursor-pointer items-center font-semibold text-heading">
        ¿Cómo consigo la licencia?
      </summary>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5">
        <li>
          Paga el plan a Acadexy y envíale por WhatsApp o correo el código de esta instalación
          {instanceId ? (
            <>
              : <code className="rounded bg-surface px-1.5 py-0.5 font-mono">{instanceId}</code>
            </>
          ) : null}
          . El pago debe estar a nombre del documento registrado en «Datos de facturación y
          contrato».
        </li>
        <li>
          Acadexy te responde con un texto que empieza con {LICENSE_PREFIX}. Lleva tu plan, el
          límite de alumnos y la fecha hasta la que pagaste, firmado para esta instalación: no sirve
          en otra.
        </li>
        <li>
          Pégalo aquí, lee y acepta los documentos y pulsa «Activar licencia». Para renovar o
          cambiar de plan se repite lo mismo con la nueva licencia.
        </li>
      </ol>
    </details>
  );
}
