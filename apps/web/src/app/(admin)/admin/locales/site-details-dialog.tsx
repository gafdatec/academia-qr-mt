'use client';

import type { SiteDto } from '@alq/shared';
import { MapPin, Phone, SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDateTime } from '@/lib/format';
import { siteCoordinates } from '@/lib/sites/maps';
import { SiteMap } from './site-map';
import { SiteStatusBadges } from './site-status-badges';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[12rem_1fr] sm:gap-3">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="text-sm break-words text-ink">{children}</dd>
    </div>
  );
}

const minutes = (n: number) => `${n} ${n === 1 ? 'minuto' : 'minutos'}`;
const days = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function SiteDetailsDialog({
  site,
  onOpenChange,
  onEdit,
}: {
  site: SiteDto | null;
  onOpenChange: (open: boolean) => void;
  /** Present only when the user can edit sites. */
  onEdit?: (site: SiteDto) => void;
}) {
  return (
    <Modal
      open={site !== null}
      onOpenChange={onOpenChange}
      title={site ? site.name : 'Local'}
      description={site ? `Código ${site.code}` : undefined}
      size="lg"
      footer={
        site && onEdit && !site.deletedAt ? (
          <Button variant="secondary" onClick={() => onEdit(site)}>
            Editar local
          </Button>
        ) : null
      }
    >
      {site ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <SiteStatusBadges site={site} />
            {site.sendAttendanceEmails ? null : (
              <Badge tone="warning">Correos de asistencia apagados</Badge>
            )}
          </div>
          <section aria-labelledby="site-location" className="space-y-3">
            <SectionTitle id="site-location" icon={MapPin}>
              Ubicación
            </SectionTitle>
            <dl className="space-y-2">
              <Row label="Dirección">{site.address}</Row>
              {site.reference ? <Row label="Referencia">{site.reference}</Row> : null}
              <Row label="Distrito / provincia">
                {site.district}, {site.province} ({site.department})
              </Row>
            </dl>
            <SiteMap name={site.name} coordinates={siteCoordinates(site)} mapsUrl={site.mapsUrl} />
          </section>
          <section aria-labelledby="site-contact" className="space-y-3">
            <SectionTitle id="site-contact" icon={Phone}>
              Contacto
            </SectionTitle>
            <dl className="space-y-2">
              <Row label="Celular">{site.phone ?? '—'}</Row>
              <Row label="Correo">{site.email ?? '—'}</Row>
            </dl>
          </section>
          <section aria-labelledby="site-rules" className="space-y-3">
            <SectionTitle id="site-rules" icon={SlidersHorizontal}>
              Reglas del local
            </SectionTitle>
            <dl className="space-y-2">
              <Row label="El ingreso abre">
                {minutes(site.checkInOpensMinutesBefore)} antes de la clase
              </Row>
              <Row label="Tolerancia de tardanza">
                {minutes(site.lateToleranceMinutes)} después del inicio
              </Row>
              <Row label="Gracia de pago">{days(site.paymentGraceDays)} tras vencer</Row>
              <Row label="Aviso previo">{days(site.dueSoonReminderDays)} antes de vencer</Row>
              <Row label="Recuperaciones">{days(site.makeupCreditDays)} para usarlas</Row>
              <Row label="Correo por asistencia">{site.sendAttendanceEmails ? 'Sí' : 'No'}</Row>
            </dl>
          </section>
          <p className="text-xs text-muted">
            Actualizado: {formatDateTime(site.updatedAt)}
            {site.deletedAt ? ` · Eliminado: ${formatDateTime(site.deletedAt)}` : ''}
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
