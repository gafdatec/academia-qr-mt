'use client';

import type { UserRole } from '@alq/shared';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { SidebarNav } from './sidebar-nav';

/** Slide-in drawer with the same navigation on phones and tablets (< lg). */
export function MobileNav({
  role,
  open,
  onOpenChange,
}: {
  role: UserRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-brand-950/60 lg:hidden" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-72 on-brand max-w-[85vw] bg-brand-900 text-white shadow-xl focus:outline-none lg:hidden">
          <Dialog.Title className="sr-only">Menú principal</Dialog.Title>
          <Dialog.Description className="sr-only">
            Secciones del panel administrativo
          </Dialog.Description>
          <Dialog.Close
            aria-label="Cerrar menú"
            className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/10"
          >
            <X aria-hidden="true" className="size-5" />
          </Dialog.Close>
          <SidebarNav role={role} onNavigate={() => onOpenChange(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
