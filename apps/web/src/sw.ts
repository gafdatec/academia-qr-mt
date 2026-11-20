/// <reference lib="webworker" />
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  type PrecacheEntry,
  Serwist,
  type SerwistGlobalConfig,
} from 'serwist';

/**
 * Service worker of the PWA (F7, ARQUITECTURA §7.6). Bundled by `@serwist/turbopack` at build
 * time (`app/serwist/[path]/route.ts`) with the precache manifest of `.next/static` plus the
 * offline-capable shells (`/admin/escaner`, `/admin/sincronizacion`; F9: `/portal`,
 * `/portal/qr`) and `/~offline`.
 * - `/api/*` is NEVER cached (personal data, sessions): network only.
 * - RSC payloads: network only (Next falls back to a full navigation when it fails).
 * - Pages (static shells, no data): network first, cached copy without a connection, else
 *   the `/~offline` page.
 * - No `skipWaiting`: a new version waits until the scanner tabs close, so an open scanner
 *   never loses the chunks it still has to load (e.g. jsQR) in the middle of a class.
 */
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const sameOrigin = (url: URL) => url.origin === self.location.origin;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { cleanupOutdatedCaches: true },
  clientsClaim: true,
  navigationPreload: false,
  disableDevLogs: true,
  runtimeCaching: [
    {
      matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith('/api/'),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request, url }) => sameOrigin(url) && request.headers.get('RSC') === '1',
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request, url }) => sameOrigin(url) && request.mode === 'navigate',
      handler: new NetworkFirst({
        cacheName: 'alq-pages',
        networkTimeoutSeconds: 5,
        plugins: [new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 7 * 24 * 60 * 60 })],
      }),
    },
    {
      matcher: ({ url }) => sameOrigin(url) && url.pathname.startsWith('/_next/static/'),
      handler: new CacheFirst({
        cacheName: 'alq-static',
        plugins: [new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60 })],
      }),
    },
  ],
  fallbacks: {
    entries: [{ url: '/~offline', matcher: ({ request }) => request.destination === 'document' }],
  },
});

serwist.addEventListeners();
