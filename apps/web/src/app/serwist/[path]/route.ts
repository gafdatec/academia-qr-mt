import { randomUUID } from 'node:crypto';
import { createSerwistRoute } from '@serwist/turbopack';

/**
 * Serves the service worker built at `next build` (`/serwist/sw.js`, static). The offline
 * shells are precached with a new revision on every build, so a deploy refreshes them.
 */
const revision = randomUUID();

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute(
  {
    swSrc: 'src/sw.ts',
    useNativeEsbuild: true,
    additionalPrecacheEntries: [
      // F13: start page of the installed app (routes by role, also without a connection)
      { url: '/inicio', revision },
      { url: '/admin/escaner', revision },
      { url: '/admin/sincronizacion', revision },
      // F9: the family's saved QR opens without a connection (student in the hash, no query)
      { url: '/portal', revision },
      { url: '/portal/qr', revision },
      { url: '/~offline', revision },
    ],
  },
);
