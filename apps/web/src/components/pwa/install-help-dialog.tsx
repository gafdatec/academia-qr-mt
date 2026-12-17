'use client';

import { Compass, Share, SquarePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import type { InstallMode } from '@/lib/pwa/install';
import { useBrand } from '@/lib/tenancy/brand-context';

/**
 * F38 (M3) · how to install on iPhone and iPad, where the browser has no install dialog. Only
 * Safari can add the app to the home screen, so other browsers are told to open it in Safari.
 */
export function InstallHelpDialog({
  open,
  mode,
  onOpenChange,
}: {
  open: boolean;
  mode: InstallMode;
  onOpenChange: (open: boolean) => void;
}) {
  const brand = useBrand();
  const safari = mode !== 'ios-other';
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={`Instala ${brand.shortName} en tu iPhone o iPad`}
      description="Queda en la pantalla de inicio y funciona incluso sin internet."
      footer={
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Entendido
        </Button>
      }
    >
      {safari ? (
        <ol className="space-y-3 text-sm text-ink">
          <Step n={1} icon={Share}>
            Toca el botón <strong>Compartir</strong> de Safari (abajo o arriba de la pantalla).
          </Step>
          <Step n={2} icon={SquarePlus}>
            Elige <strong>Agregar a inicio</strong>. Si no lo ves, desliza la lista hacia abajo.
          </Step>
          <Step n={3}>
            Toca <strong>Agregar</strong>. Abre la app desde el ícono nuevo de tu pantalla.
          </Step>
        </ol>
      ) : (
        <p className="flex gap-3 text-sm text-ink">
          <Compass aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
          <span>
            En iPhone solo <strong>Safari</strong> puede instalar la app. Copia la dirección de esta
            página, ábrela en Safari y toca <strong>Compartir → Agregar a inicio</strong>.
          </span>
        </p>
      )}
    </Modal>
  );
}

function Step({
  n,
  icon: Icon,
  children,
}: {
  n: number;
  icon?: typeof Share;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-heading">
        {n}
      </span>
      <span className="flex-1 pt-1">
        {children}
        {Icon ? (
          <Icon aria-hidden="true" className="ml-1.5 inline size-4 align-text-bottom text-accent" />
        ) : null}
      </span>
    </li>
  );
}
