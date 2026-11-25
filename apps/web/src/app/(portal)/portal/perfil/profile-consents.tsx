'use client';

import type { GuardianDto } from '@alq/shared';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { useUpdateMyProfile } from '@/lib/portal/portal-api';

/**
 * Ley 29733 consents seen by the guardian. The data consent was given at enrollment and cannot
 * be withdrawn here; the image consent can be given or withdrawn, and withdrawing it deletes at
 * once the photos of the children no other guardian authorizes (B6) — hence the confirmation.
 */
export function ProfileConsents({
  guardian,
  onDone,
}: {
  guardian: GuardianDto;
  onDone: (message: string | null) => void;
}) {
  const update = useUpdateMyProfile();
  const [confirming, setConfirming] = useState(false);
  const granted = guardian.imageConsentAt !== null;

  return (
    <section
      data-tour="portal-profile-consents"
      aria-labelledby="profile-consents-title"
      className="space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <h2 id="profile-consents-title" className="text-lg font-bold text-heading">
        Autorizaciones
      </h2>
      <div className="space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
          Tratamiento de datos personales
          {guardian.dataConsentAt ? (
            <Badge tone="success">Autorizado</Badge>
          ) : (
            <Badge tone="warning">Pendiente</Badge>
          )}
        </p>
        <p className="text-muted">
          {guardian.dataConsentAt
            ? `La academia la necesita para registrar a tus hijos (Ley 29733). Fecha: ${formatDateTime(guardian.dataConsentAt)}`
            : 'Todavía no está registrada. La academia te la pedirá en el local.'}
        </p>
      </div>
      <div className="space-y-2 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
          Foto de tus hijos en su ficha
          {granted ? (
            <Badge tone="success">Autorizada</Badge>
          ) : (
            <Badge tone="muted">Sin autorizar</Badge>
          )}
        </p>
        <p className="text-muted">
          {granted && guardian.imageConsentAt
            ? `La foto solo la ve el personal de la academia y tu familia: sirve para confirmar quién llega al escanear el QR. Fecha: ${formatDateTime(guardian.imageConsentAt)}`
            : 'Sin tu autorización la academia no guarda la foto de tus hijos.'}
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            update.reset();
            onDone(null);
            setConfirming(true);
          }}
        >
          {granted ? 'Retirar autorización de foto' : 'Autorizar foto'}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}
        title={granted ? 'Retirar autorización de foto' : 'Autorizar foto'}
        confirmLabel={granted ? 'Retirar y borrar fotos' : 'Autorizar'}
        danger={granted}
        pending={update.isPending}
        error={update.error}
        onConfirm={() =>
          update.mutate(
            { imageConsent: !granted },
            {
              onSuccess: () => {
                setConfirming(false);
                onDone(
                  granted
                    ? 'Retiraste la autorización de foto.'
                    : 'Autorizaste la foto de tus hijos.',
                );
              },
            },
          )
        }
      >
        {granted ? (
          <p>
            Las fotos de tus hijos se borrarán de inmediato, salvo las de los alumnos que tengan la
            autorización de otro apoderado. No se pueden recuperar: si vuelves a autorizar, la
            academia tendrá que tomarlas otra vez.
          </p>
        ) : (
          <p>
            Autorizas a la academia a tomar y guardar la foto de tus hijos para su ficha. Puedes
            retirar esta autorización cuando quieras desde esta pantalla.
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}
