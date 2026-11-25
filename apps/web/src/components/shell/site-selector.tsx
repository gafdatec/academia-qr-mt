'use client';

import { ChevronDown, MapPin } from 'lucide-react';
import { useId } from 'react';
import { useActiveSite } from '@/lib/site/site-context';

const ALL = '';

/**
 * Active site (`x-site-id`). One site: shown as a label. Several: a native select (best on
 * phones and with screen readers) with "Todos los locales" first.
 */
export function SiteSelector() {
  const id = useId();
  const { siteId, site, sites, fixed, setSiteId } = useActiveSite();

  if (sites.length === 0) {
    return <p className="truncate text-sm text-muted">Sin locales asignados</p>;
  }
  if (fixed) {
    return (
      <p
        data-tour="site-selector"
        className="flex min-w-0 items-center gap-2 text-sm font-semibold text-heading"
      >
        <MapPin aria-hidden="true" className="size-4 shrink-0 text-accent" />
        <span className="truncate">{site?.name}</span>
      </p>
    );
  }
  return (
    <div data-tour="site-selector" className="flex min-w-0 items-center gap-2">
      <label
        htmlFor={id}
        className="sr-only sm:not-sr-only sm:text-sm sm:font-semibold sm:text-muted"
      >
        Local
      </label>
      <div className="relative min-w-0">
        <MapPin
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-accent"
        />
        <select
          id={id}
          value={siteId ?? ALL}
          onChange={(event) => setSiteId(event.target.value === ALL ? null : event.target.value)}
          className="min-h-11 w-full max-w-[16rem] appearance-none truncate rounded-lg border border-field bg-surface py-2 pr-9 pl-9 text-sm font-semibold text-heading hover:border-focus"
        >
          <option value={ALL}>Todos los locales</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-accent"
        />
      </div>
    </div>
  );
}
