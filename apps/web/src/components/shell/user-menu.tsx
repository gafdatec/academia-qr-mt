'use client';

import type { MeResponse } from '@alq/shared';
import { Check, ChevronDown, Download, KeyRound, LogOut, Monitor, Moon, Sun } from 'lucide-react';
import Link from 'next/link';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { InstallHelpDialog } from '@/components/pwa/install-help-dialog';
import { menuItemClass } from '@/components/ui/menu';
import { ROLE_LABELS, ROUTES } from '@/lib/auth/routes';
import { useLogout } from '@/lib/auth/session';
import { useOffline } from '@/lib/offline/offline-context';
import { canOfferInstall, useInstallApp } from '@/lib/pwa/install';
import { parseThemePreference, THEME_OPTIONS, type ThemePreference } from '@/lib/theme/theme';
import { useThemePreference } from '@/lib/theme/use-theme';

const itemClass = menuItemClass;

const THEME_ICONS: Record<ThemePreference, typeof Sun> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

function initials(me: MeResponse): string {
  return `${me.firstName.charAt(0)}${me.lastName.charAt(0)}`.toUpperCase();
}

export function UserMenu({ me }: { me: MeResponse }) {
  const logout = useLogout();
  const pending = useOffline().counts.pending;
  const [confirm, setConfirm] = useState(false);
  const [theme, setTheme] = useThemePreference();
  // F38: "Instalar app" only when this browser can install it and it is not installed yet.
  const installApp = useInstallApp();
  const [installHelp, setInstallHelp] = useState(false);
  return (
    <>
      <DropdownMenu.Root>
        {/* WCAG 2.5.3: the accessible name contains the visible text (name and role). */}
        <DropdownMenu.Trigger className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1.5 text-left hover:bg-accent-soft sm:px-2">
          <span
            aria-hidden="true"
            className="inline-flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-on-primary"
          >
            {initials(me)}
          </span>
          <span className="hidden max-w-[11rem] leading-tight md:block">
            <span className="block truncate text-sm font-semibold text-heading">
              {me.firstName}
            </span>
            <span className="block truncate text-xs text-muted">{ROLE_LABELS[me.role]}</span>
            <span className="sr-only">, menú de la cuenta</span>
          </span>
          <span className="sr-only md:hidden">
            Menú de la cuenta de {me.firstName} {me.lastName}
          </span>
          <ChevronDown aria-hidden="true" className="hidden size-4 text-accent md:block" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={8}
            className="z-50 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
          >
            <DropdownMenu.Label className="px-3 py-2">
              <span className="block truncate text-sm font-semibold text-heading">
                {me.firstName} {me.lastName}
              </span>
              <span className="block truncate text-xs text-muted">{ROLE_LABELS[me.role]}</span>
              <span className="block truncate text-xs text-muted">{me.username}</span>
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item asChild className={itemClass}>
              <Link href={`${ROUTES.changePassword}?next=${encodeURIComponent(ROUTES.admin)}`}>
                <KeyRound aria-hidden="true" />
                Cambiar contraseña
              </Link>
            </DropdownMenu.Item>
            {canOfferInstall(installApp.mode) ? (
              <DropdownMenu.Item
                className={itemClass}
                onSelect={() =>
                  installApp.mode === 'prompt' ? void installApp.install() : setInstallHelp(true)
                }
              >
                <Download aria-hidden="true" />
                Instalar app
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Label className="px-3 pt-1.5 pb-1 text-xs font-semibold text-muted">
              Tema de la pantalla
            </DropdownMenu.Label>
            <DropdownMenu.RadioGroup
              value={theme}
              onValueChange={(value) => setTheme(parseThemePreference(value))}
            >
              {THEME_OPTIONS.map((option) => {
                const Icon = THEME_ICONS[option.value];
                return (
                  <DropdownMenu.RadioItem
                    key={option.value}
                    value={option.value}
                    className={itemClass}
                    onSelect={(event) => event.preventDefault()}
                  >
                    <Icon aria-hidden="true" />
                    <span className="flex-1">{option.label}</span>
                    <DropdownMenu.ItemIndicator>
                      <Check aria-hidden="true" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                );
              })}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item
              className={itemClass}
              disabled={logout.isPending}
              onSelect={() => (pending > 0 ? setConfirm(true) : logout.mutate())}
            >
              <LogOut aria-hidden="true" />
              Cerrar sesión
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <InstallHelpDialog open={installHelp} mode={installApp.mode} onOpenChange={setInstallHelp} />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cerrar sesión"
        confirmLabel="Cerrar sesión"
        pending={logout.isPending}
        error={null}
        onConfirm={() => logout.mutate()}
      >
        <p>
          Tienes {pending} {pending === 1 ? 'lectura' : 'lecturas'} sin enviar. Se quedarán
          guardadas en este celular y se enviarán cuando vuelvas a ingresar con tu cuenta. La copia
          de alumnos del local sí se borra.
        </p>
      </ConfirmDialog>
    </>
  );
}
