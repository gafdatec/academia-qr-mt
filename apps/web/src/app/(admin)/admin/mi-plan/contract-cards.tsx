'use client';

import type { AcademyProfileDto } from '@alq/shared';
import { ChevronDown, Pencil } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDateTime } from '@/lib/format';
import { CUSTOMER_TYPE_LABELS } from '@/lib/subscription/academy-profile-form';
import { isPool } from '@/lib/tenancy/host';
import { cn } from '@/lib/utils';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[12rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-sm break-words text-ink">{value}</dd>
    </div>
  );
}

/**
 * F22 · F36 · "Datos de facturación y contrato" (SYSTEM_ADMIN edits, GENERAL_ADMIN reads). F36:
 * a summary (name, document, email, receipt); the rest under "Ver todos los datos".
 */
export function AcademyProfileCard({
  profile,
  canEdit,
  onEdit,
}: {
  profile: AcademyProfileDto | null;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const [more, setMore] = useState(false);
  const moreId = useId();
  return (
    <section data-tour="plan-billing" aria-labelledby="profile-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle id="profile-heading">Datos de facturación y contrato</SectionTitle>
        {canEdit && profile ? (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            <Pencil aria-hidden="true" />
            Editar datos
          </Button>
        ) : null}
      </div>
      {profile ? (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-5">
          <dl className="space-y-2">
            <Row
              label={profile.customerType === 'COMPANY' ? 'Razón social' : 'Nombre'}
              value={profile.legalName}
            />
            <Row label="Documento" value={`${profile.documentType} ${profile.documentNumber}`} />
            <Row label="Correo" value={profile.email} />
            <Row label="Comprobante" value={profile.receipt} />
          </dl>
          <dl id={moreId} hidden={!more} className="space-y-2 border-t border-line pt-3">
            <Row label="Tipo de cliente" value={CUSTOMER_TYPE_LABELS[profile.customerType]} />
            {profile.representativeName ? (
              <Row
                label="Representante legal"
                value={`${profile.representativeName} (${profile.representativeDocumentType ?? ''} ${profile.representativeDocumentNumber ?? ''})`}
              />
            ) : null}
            <Row label="Dirección" value={profile.address} />
            <Row label="Teléfono" value={profile.phone} />
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Actualizado el {formatDateTime(profile.updatedAt)}
              {profile.updatedBy
                ? ` por ${profile.updatedBy.firstName} ${profile.updatedBy.lastName}`
                : ''}
              .
            </p>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={more}
              aria-controls={moreId}
              onClick={() => setMore((v) => !v)}
            >
              <ChevronDown aria-hidden="true" className={cn(more && 'rotate-180')} />
              {more ? 'Ver menos' : 'Ver todos los datos'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-5">
          <p className="text-sm text-ink">
            Todavía no están registrados. Son necesarios para{' '}
            {isPool() ? 'contratar un plan' : 'activar la licencia'}: con ellos Gafda E.I.R.L. emite
            tu comprobante y se llenan los documentos del servicio.
          </p>
          {canEdit ? (
            <Button onClick={onEdit}>Completar datos</Button>
          ) : (
            <p className="text-sm text-muted">Los completa el administrador del sistema.</p>
          )}
        </div>
      )}
    </section>
  );
}
