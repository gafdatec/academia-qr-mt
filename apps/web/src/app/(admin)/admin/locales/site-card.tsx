import type { SiteDto } from '@alq/shared';
import { MapPin, Phone } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { siteCoordinates } from '@/lib/sites/maps';
import { SiteStatusBadges } from './site-status-badges';

export interface SiteActions {
  onView: (site: SiteDto) => void;
  /** Present only for users who can write sites (SYSTEM_ADMIN). */
  onEdit?: (site: SiteDto) => void;
  onDelete?: (site: SiteDto) => void;
  onRestore?: (site: SiteDto) => void;
}

export function SiteCard({ site, actions }: { site: SiteDto; actions: SiteActions }) {
  const deleted = site.deletedAt !== null;
  return (
    <article
      aria-labelledby={`site-${site.id}`}
      className="flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{site.code}</Badge>
        <SiteStatusBadges site={site} />
        {siteCoordinates(site) ? null : <Badge tone="warning">Sin mapa</Badge>}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 id={`site-${site.id}`} className="text-lg font-bold break-words text-heading">
          {site.name}
        </h2>
        <p className="flex gap-1.5 text-sm text-muted">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="break-words">
            {site.address}, {site.district}
          </span>
        </p>
        {site.phone ? (
          <p className="flex gap-1.5 text-sm text-muted">
            <Phone aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {site.phone}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => actions.onView(site)}>
          Ver detalle
        </Button>
        {!deleted && actions.onEdit ? (
          <Button variant="ghost" size="sm" onClick={() => actions.onEdit?.(site)}>
            Editar
          </Button>
        ) : null}
        {!deleted && actions.onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-danger hover:bg-danger-soft"
            onClick={() => actions.onDelete?.(site)}
          >
            Eliminar
          </Button>
        ) : null}
        {deleted && actions.onRestore ? (
          <Button variant="ghost" size="sm" onClick={() => actions.onRestore?.(site)}>
            Restaurar
          </Button>
        ) : null}
      </div>
    </article>
  );
}
