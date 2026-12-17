'use client';

import type { UiBrand } from '@alq/shared';
import { SerwistProvider } from '@serwist/turbopack/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { UpdateNotice } from '@/components/pwa/update-notice';
import { startInstallCapture } from '@/lib/pwa/install';
import { makeQueryClient } from '@/lib/query-client';
import { BrandProvider } from '@/lib/tenancy/brand-context';
import { ThemeSync } from '@/lib/theme/use-theme';

/** The service worker only exists in production builds (`next build && next start`). */
const SW_DISABLED = process.env.NODE_ENV !== 'production';

export function Providers({ brand, children }: { brand: UiBrand; children: ReactNode }) {
  // One client per browser tab (useState keeps it stable across renders).
  const [client] = useState(makeQueryClient);
  // F38: keep the browser's install event for the "Instalar app" buttons (lib/pwa/install.ts).
  useEffect(() => startInstallCapture(), []);
  return (
    // F7: no reload when the connection comes back (it would interrupt the scanner) and no
    // automatic caching of every visited URL (the offline shells are precached instead).
    <SerwistProvider
      swUrl="/serwist/sw.js"
      disable={SW_DISABLED}
      reloadOnOnline={false}
      cacheOnNavigation={false}
    >
      <QueryClientProvider client={client}>
        <BrandProvider brand={brand}>
          <ThemeSync />
          {children}
          <UpdateNotice />
        </BrandProvider>
      </QueryClientProvider>
    </SerwistProvider>
  );
}
