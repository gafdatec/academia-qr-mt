import { MAPS_URL_HOSTS } from '@alq/shared';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

/**
 * Same rule as the API (`SiteCreateSchema.mapsUrl`): https, no credentials, Google Maps or
 * OpenStreetMap host. The web re-checks before rendering a stored link as `href` (defense in
 * depth: a `javascript:` or look-alike URL is never clickable).
 */
export function isAllowedMapsUrl(value: string | null | undefined): value is string {
  if (!value || value.length > 500) return false;
  try {
    const url = new URL(value.trim());
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      MAPS_URL_HOSTS.includes(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

function toCoordinates(lat: string, lng: string): Coordinates | null {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (latitude === 0 && longitude === 0) return null; // "null island": never a real site
  return { latitude: round6(latitude), longitude: round6(longitude) };
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';
/** Most precise first: Google's place pin (`!3d…!4d…`) beats the camera centre (`@lat,lng`). */
const PATTERNS: readonly RegExp[] = [
  new RegExp(`!3d${NUM}!4d${NUM}`),
  new RegExp(`[?&](?:q|query|ll|destination|center)=${NUM},\\s*${NUM}`),
  new RegExp(`[?&]mlat=${NUM}&mlon=${NUM}`),
  new RegExp(`#map=\\d{1,2}/${NUM}/${NUM}`),
  new RegExp(`@${NUM},${NUM}`),
];

/**
 * Coordinates written inside a Google Maps / OpenStreetMap link, so the admin can paste the
 * link and get the pin. Short links (`maps.app.goo.gl/…`) carry none: returns null (the web
 * never follows links to resolve them).
 */
export function coordinatesFromMapsUrl(value: string): Coordinates | null {
  if (!isAllowedMapsUrl(value)) return null;
  let text: string;
  try {
    text = decodeURIComponent(value.trim()).replace(/%2C/gi, ',');
  } catch {
    text = value.trim();
  }
  for (const pattern of PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1] && match[2]) {
      const coordinates = toCoordinates(match[1], match[2]);
      if (coordinates) return coordinates;
    }
  }
  return null;
}

/** Links to open the site in a maps app (new tab). Built from numbers only: always safe. */
export function directionsLinks({ latitude, longitude }: Coordinates): {
  google: string;
  osm: string;
} {
  const pair = `${latitude},${longitude}`;
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pair)}`,
    osm: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`,
  };
}

/** OpenStreetMap embed around the pin (the CSP allows only this origin in frame-src). */
export const OSM_EMBED_ORIGIN = 'https://www.openstreetmap.org';

export function osmEmbedUrl({ latitude, longitude }: Coordinates): string {
  const d = 0.004; // ~400 m around the pin
  const bbox = [longitude - d, latitude - d, longitude + d, latitude + d]
    .map((n) => n.toFixed(6))
    .join(',');
  const params = new URLSearchParams({
    bbox,
    layer: 'mapnik',
    marker: `${latitude},${longitude}`,
  });
  return `${OSM_EMBED_ORIGIN}/export/embed.html?${params.toString()}`;
}

/** Coordinates of a site, or null when it has none. */
export function siteCoordinates(site: {
  latitude: number | null;
  longitude: number | null;
}): Coordinates | null {
  return site.latitude === null || site.longitude === null
    ? null
    : { latitude: site.latitude, longitude: site.longitude };
}
