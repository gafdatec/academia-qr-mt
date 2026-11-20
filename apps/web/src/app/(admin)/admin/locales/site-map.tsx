'use client';

import { ExternalLink, Map as MapIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Coordinates, directionsLinks, isAllowedMapsUrl, osmEmbedUrl } from '@/lib/sites/maps';

const linkClass =
  'inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-heading hover:bg-accent-soft';

/**
 * Location of a site. Nothing is loaded from third parties until the admin asks: the map is an
 * OpenStreetMap embed (the only `frame-src` the CSP allows) shown on demand, sandboxed and
 * without referrer. Links open in a new tab with `noopener noreferrer`.
 */
export function SiteMap({
  name,
  coordinates,
  mapsUrl,
}: {
  name: string;
  coordinates: Coordinates | null;
  mapsUrl: string | null;
}) {
  const [showMap, setShowMap] = useState(false);
  const links = coordinates ? directionsLinks(coordinates) : null;
  const ownLink = isAllowedMapsUrl(mapsUrl) ? mapsUrl : null;

  if (!links && !ownLink) {
    return <p className="text-sm text-muted">Este local aún no tiene ubicación en el mapa.</p>;
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {ownLink ? (
          <a href={ownLink} target="_blank" rel="noopener noreferrer" className={linkClass}>
            <ExternalLink aria-hidden="true" className="size-4" />
            Enlace del local
          </a>
        ) : null}
        {links ? (
          <>
            <a href={links.google} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <ExternalLink aria-hidden="true" className="size-4" />
              Google Maps
            </a>
            <a href={links.osm} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <ExternalLink aria-hidden="true" className="size-4" />
              OpenStreetMap
            </a>
          </>
        ) : null}
      </div>
      {coordinates ? (
        showMap ? (
          <iframe
            title={`Mapa de ${name}`}
            src={osmEmbedUrl(coordinates)}
            className="h-64 w-full rounded-lg border border-line sm:h-80"
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
          />
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setShowMap(true)}>
            <MapIcon aria-hidden="true" />
            Mostrar mapa
          </Button>
        )
      ) : null}
      {coordinates ? (
        <p className="text-xs text-muted">
          Coordenadas: {coordinates.latitude}, {coordinates.longitude}
        </p>
      ) : null}
    </div>
  );
}
