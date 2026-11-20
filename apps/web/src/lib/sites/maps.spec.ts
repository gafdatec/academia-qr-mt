import { SiteCreateSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  coordinatesFromMapsUrl,
  directionsLinks,
  isAllowedMapsUrl,
  OSM_EMBED_ORIGIN,
  osmEmbedUrl,
} from './maps';

const BASE = { code: 'LIM-01', name: 'Local', address: 'Av. Uno 123', district: 'Lima' };
const URLS = [
  'https://www.google.com/maps/place/Estadio/@-12.0651,-75.2049,17z',
  'https://maps.app.goo.gl/AbCdEf123',
  'https://www.openstreetmap.org/?mlat=-12.06&mlon=-75.2#map=17/-12.06/-75.2',
  'http://www.google.com/maps/@-12,-75,17z',
  'javascript:alert(1)',
  'https://google.com.evil.example/maps',
  'https://user:pw@www.google.com/maps',
  'https://maps.google.com.evil.com/',
  'data:text/html,hi',
  'https://evil.example/?u=https://www.google.com/maps',
  'not a url',
];

describe('isAllowedMapsUrl', () => {
  it.each(URLS)('%s: same answer as the API schema', (mapsUrl) => {
    expect(isAllowedMapsUrl(mapsUrl)).toBe(
      SiteCreateSchema.safeParse({ ...BASE, mapsUrl }).success,
    );
  });

  it('rejects empty values', () => {
    expect(isAllowedMapsUrl(null)).toBe(false);
    expect(isAllowedMapsUrl('')).toBe(false);
  });
});

describe('coordinatesFromMapsUrl', () => {
  it('reads the camera position of a Google link', () => {
    expect(
      coordinatesFromMapsUrl('https://www.google.com/maps/place/X/@-12.0651234,-75.2049876,17z'),
    ).toEqual({ latitude: -12.065123, longitude: -75.204988 });
  });

  it('prefers the place pin (!3d…!4d…) over the camera', () => {
    expect(
      coordinatesFromMapsUrl(
        'https://www.google.com/maps/place/X/@-12.07,-75.21,15z/data=!3m1!4b1!4m6!3m5!8m2!3d-12.0651!4d-75.2049',
      ),
    ).toEqual({ latitude: -12.0651, longitude: -75.2049 });
  });

  it('reads ?q= / ?query= (also with an encoded comma)', () => {
    expect(coordinatesFromMapsUrl('https://www.google.com/maps?q=-12.06,-75.2')).toEqual({
      latitude: -12.06,
      longitude: -75.2,
    });
    expect(
      coordinatesFromMapsUrl('https://www.google.com/maps/search/?api=1&query=-12.06%2C-75.2'),
    ).toEqual({ latitude: -12.06, longitude: -75.2 });
  });

  it('reads OpenStreetMap links', () => {
    expect(
      coordinatesFromMapsUrl(
        'https://www.openstreetmap.org/?mlat=-12.06&mlon=-75.2#map=17/-12/-75',
      ),
    ).toEqual({ latitude: -12.06, longitude: -75.2 });
    expect(
      coordinatesFromMapsUrl('https://www.openstreetmap.org/#map=16/-12.0651/-75.2049'),
    ).toEqual({ latitude: -12.0651, longitude: -75.2049 });
  });

  it('returns null for short links, foreign hosts and impossible values', () => {
    expect(coordinatesFromMapsUrl('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
    expect(coordinatesFromMapsUrl('https://evil.example/maps/@-12.06,-75.2,17z')).toBeNull();
    expect(coordinatesFromMapsUrl('https://www.google.com/maps/@95.1,-75.2,17z')).toBeNull();
    expect(coordinatesFromMapsUrl('https://www.google.com/maps/@0,0,3z')).toBeNull();
  });
});

describe('links and embed', () => {
  const pin = { latitude: -12.0651, longitude: -75.2049 };

  it('builds https links to Google Maps and OpenStreetMap', () => {
    const links = directionsLinks(pin);
    expect(links.google).toBe(
      'https://www.google.com/maps/search/?api=1&query=-12.0651%2C-75.2049',
    );
    expect(new URL(links.osm).hostname).toBe('www.openstreetmap.org');
  });

  it('embeds only from the OpenStreetMap origin allowed by the CSP', () => {
    const url = new URL(osmEmbedUrl(pin));
    expect(url.origin).toBe(OSM_EMBED_ORIGIN);
    expect(url.pathname).toBe('/export/embed.html');
    expect(url.searchParams.get('marker')).toBe('-12.0651,-75.2049');
    expect(url.searchParams.get('bbox')?.split(',')).toHaveLength(4);
  });
});
