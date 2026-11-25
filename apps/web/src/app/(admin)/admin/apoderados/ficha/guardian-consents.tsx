'use client';

import type { GuardianDto, GuardianUpdateInput } from '@alq/shared';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { useUpdateGuardian } from '@/lib/people/guardians-api';
import { fullName } from '@/lib/people/labels';

type ConsentChange = 'data' | 'image-on' | 'image-off';

const COPY: Record<
  ConsentChange,
  { title: string; confirm: string; body: string; input: GuardianUpdateInput; done: string }
> = {
  data: {
    title: 'Registrar autorización de datos',
    confirm: 'Registrar',
    body: 'Confirma que el apoderado autorizó el tratamiento de sus datos personales y los de sus hijos (Ley 29733). Esta autorización no se retira desde aquí.',
    input: { dataConsent: true },
    done: 'Se registró la autorización de datos.',
  },
  'image-on': {
    title: 'Registrar autorización de imagen',
    confirm: 'Registrar',
    body: 'Confirma que el apoderado autorizó tomar y guardar la foto de sus hijos para su ficha.',
    input: { imageConsent: true },
    done: 'Se registró la autorización de imagen.',
  },
  'image-off': {
    title: 'Retirar autorización de imagen',
    confirm: 'Retirar autorización',
    body: 'Las fotos de sus hijos que no tengan la autorización de otro apoderado se eliminarán de inmediato.',
    input: { imageConsent: false },
    done: 'Se retiró la autorización de imagen.',
  },
};

/** Ley 29733 consents: data can only be recorded; image can be given or withdrawn. */
export function GuardianConsents({
  guardian,
  canWrite,
  onDone,
}: {
  guardian: GuardianDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const update = useUpdateGuardian();
  const [change, setChange] = useState<ConsentChange | null>(null);
  const copy = COPY[change ?? 'data'];
  return (
    <section
      data-tour="guardian-consents"
      aria-labelledby="guardian-consents"
      className="space-y-3"
    >
      <h2 id="guardian-consents" className="text-lg font-bold text-heading">
        Autorizaciones
      </h2>
      <div className="space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">Datos personales</span>
          {guardian.dataConsentAt ? (
            <Badge tone="success">Autorizado</Badge>
          ) : (
            <Badge tone="warning">Sin registrar</Badge>
          )}
        </p>
        {guardian.dataConsentAt ? (
          <p className="text-muted">Desde el {formatDateTime(guardian.dataConsentAt)}</p>
        ) : canWrite ? (
          <Button variant="secondary" size="sm" onClick={() => setChange('data')}>
            Registrar autorización
          </Button>
        ) : null}
      </div>
      <div className="space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">Foto de sus hijos</span>
          {guardian.imageConsentAt ? (
            <Badge tone="success">Autorizado</Badge>
          ) : (
            <Badge tone="muted">No autorizado</Badge>
          )}
        </p>
        {guardian.imageConsentAt ? (
          <p className="text-muted">Desde el {formatDateTime(guardian.imageConsentAt)}</p>
        ) : null}
        {canWrite ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setChange(guardian.imageConsentAt ? 'image-off' : 'image-on')}
          >
            {guardian.imageConsentAt ? 'Retirar autorización' : 'Registrar autorización'}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={change !== null}
        onOpenChange={(open) => {
          if (!open) {
            setChange(null);
            update.reset();
          }
        }}
        title={copy.title}
        confirmLabel={copy.confirm}
        danger={change === 'image-off'}
        pending={update.isPending}
        error={update.error}
        onConfirm={() =>
          update.mutate(
            { id: guardian.id, input: copy.input },
            {
              onSuccess: () => {
                setChange(null);
                onDone(copy.done);
              },
            },
          )
        }
      >
        <p>
          <strong>{fullName(guardian)}</strong>. {copy.body}
        </p>
      </ConfirmDialog>
    </section>
  );
}
