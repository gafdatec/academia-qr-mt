'use client';

import type { AcademyProfileDto, LegalAcceptanceDto } from '@alq/shared';
import { ExternalLink, FileSignature, Pencil } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDate, formatDateTime } from '@/lib/format';
import { CUSTOMER_TYPE_LABELS } from '@/lib/subscription/academy-profile-form';
import { acceptedDocumentUrl } from '@/lib/subscription/subscription-api';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[12rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-sm break-words text-ink">{value}</dd>
    </div>
  );
}

/** F22 · "Datos de facturación y contrato" (SYSTEM_ADMIN edits, GENERAL_ADMIN reads). */
export function AcademyProfileCard({
  profile,
  canEdit,
  onEdit,
}: {
  profile: AcademyProfileDto | null;
  canEdit: boolean;
  onEdit: () => void;
}) {
  return (
    <section aria-labelledby="profile-heading" className="space-y-3">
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
        <dl className="space-y-2 rounded-xl border border-line bg-surface p-5">
          <Row label="Tipo de cliente" value={CUSTOMER_TYPE_LABELS[profile.customerType]} />
          <Row
            label={profile.customerType === 'COMPANY' ? 'Razón social' : 'Nombre'}
            value={profile.legalName}
          />
          <Row label="Documento" value={`${profile.documentType} ${profile.documentNumber}`} />
          {profile.representativeName ? (
            <Row
              label="Representante legal"
              value={`${profile.representativeName} (${profile.representativeDocumentType ?? ''} ${profile.representativeDocumentNumber ?? ''})`}
            />
          ) : null}
          <Row label="Dirección" value={profile.address} />
          <Row label="Correo" value={profile.email} />
          <Row label="Teléfono" value={profile.phone} />
          <Row label="Comprobante" value={profile.receipt} />
          <p className="pt-1 text-xs text-muted">
            Actualizado el {formatDateTime(profile.updatedAt)}
            {profile.updatedBy
              ? ` por ${profile.updatedBy.firstName} ${profile.updatedBy.lastName}`
              : ''}
            .
          </p>
        </dl>
      ) : (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-5">
          <p className="text-sm text-ink">
            Todavía no están registrados. Son necesarios para activar la licencia: con ellos Gafda
            E.I.R.L. emite tu comprobante y se llenan los documentos del servicio.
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

/** F22 · legal documents accepted by the academy (SYSTEM_ADMIN only). */
export function LegalCard({
  acceptances,
  pending,
  deadline,
  onAccept,
}: {
  acceptances: readonly LegalAcceptanceDto[];
  pending: boolean;
  deadline: string | null;
  onAccept: () => void;
}) {
  return (
    <section aria-labelledby="legal-heading" className="space-y-3">
      <SectionTitle id="legal-heading">Documentos aceptados</SectionTitle>
      {pending ? (
        <Alert tone="info">
          <p>
            Hay documentos por aceptar
            {deadline ? ` antes del ${formatDate(deadline)}` : ''}. Después de esa fecha el personal
            no podrá ingresar hasta que se acepten.
          </p>
          <Button size="sm" onClick={onAccept}>
            <FileSignature aria-hidden="true" />
            Revisar y aceptar
          </Button>
        </Alert>
      ) : null}
      {acceptances.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-5 text-sm text-muted">
          Se aceptan al activar la licencia. Aquí quedará una copia exacta de cada uno.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {acceptances.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-semibold text-heading">
                  {a.title} · versión {a.version}
                </p>
                <p className="text-muted">
                  Aceptado el {formatDateTime(a.acceptedAt)} por {a.acceptedBy.firstName}{' '}
                  {a.acceptedBy.lastName} · {a.customerDocument}
                </p>
              </div>
              <Button asChild variant="ghost" size="sm">
                <a href={acceptedDocumentUrl(a.id)} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Ver copia
                </a>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">
        La copia se abre en otra pestaña; para guardarla en PDF usa «Imprimir» del navegador.
      </p>
    </section>
  );
}
