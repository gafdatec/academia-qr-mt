'use client';

import { Download, Smartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  canOfferInstall,
  dismissInstallCard,
  installCardDismissed,
  useInstallApp,
} from '@/lib/pwa/install';
import { useBrand } from '@/lib/tenancy/brand-context';
import { cn } from '@/lib/utils';
import { InstallHelpDialog } from './install-help-dialog';

export const installTitle = (shortName: string) =>
  `Instala ${shortName}: funciona incluso sin internet`;

/**
 * F38 (M3) · visible "Instalar app" (login page and family portal). Hidden when the app already
 * runs installed or the browser cannot install it. `dismissible` adds "Ahora no" (30 days on
 * this browser), for screens that people see every day.
 */
export function InstallAppCard({
  dismissible = false,
  className,
}: {
  dismissible?: boolean;
  className?: string;
}) {
  const brand = useBrand();
  const { mode, install } = useInstallApp();
  const [help, setHelp] = useState(false);
  // Read after mount: storage does not exist on the server (hydration stays equal).
  const [hidden, setHidden] = useState(dismissible);
  useEffect(() => {
    if (dismissible) setHidden(installCardDismissed(safeStorage(), Date.now()));
  }, [dismissible]);

  if (!canOfferInstall(mode) || hidden) return null;

  const onInstall = () => {
    if (mode === 'prompt') void install();
    else setHelp(true);
  };
  const onDismiss = () => {
    dismissInstallCard(safeStorage(), Date.now());
    setHidden(true);
  };

  return (
    <section
      aria-labelledby="install-app-title"
      data-testid="install-app"
      className={cn(
        'flex items-start gap-3 rounded-xl border border-line bg-surface p-4',
        className,
      )}
    >
      <Smartphone aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-accent" />
      <div className="min-w-0 flex-1 space-y-3">
        <h2 id="install-app-title" className="text-sm font-semibold text-heading">
          {installTitle(brand.shortName)}
        </h2>
        <p className="text-sm text-muted">
          Ábrela desde la pantalla de inicio o el escritorio, sin buscar la página.
        </p>
        <Button size="sm" onClick={onInstall}>
          <Download aria-hidden="true" />
          Instalar app
        </Button>
      </div>
      {dismissible ? (
        <Button variant="ghost" size="sm" onClick={onDismiss} className="-mt-1 -mr-1 px-2">
          <X aria-hidden="true" />
          <span className="sr-only">Ahora no, ocultar el aviso para instalar la app</span>
        </Button>
      ) : null}
      <InstallHelpDialog open={help} mode={mode} onOpenChange={setHelp} />
    </section>
  );
}

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
