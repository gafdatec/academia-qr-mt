'use client';

import type { MeResponse } from '@alq/shared';
import { CloudOff, House, QrCode, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ProductCredit } from '@/components/brand/product-credit';
import { Wordmark } from '@/components/brand/wordmark';
import { LegalLinks } from '@/components/legal/legal-links';
import { HelpMenu } from '@/components/onboarding/help-menu';
import { OnboardingLayer } from '@/components/onboarding/onboarding-layer';
import { OnboardingProvider } from '@/components/onboarding/onboarding-provider';
import { Button } from '@/components/ui/button';
import { useSessionSource } from '@/lib/offline/offline-context';
import { isFamilyOfflineRoute } from '@/lib/offline/session-cache';
import { PORTAL_HREF, PORTAL_PROFILE_HREF, PORTAL_QR_HREF } from '@/lib/portal/routes';
import { cn } from '@/lib/utils';
import { PortalNotificationsBell } from './notifications-bell';
import { UserMenu } from './user-menu';

interface PortalLink {
  href: string;
  label: string;
  icon: typeof House;
  /** Also current on the pages below it (the child record lives under "Inicio"). */
  nested?: boolean;
}

export function portalLinks(role: MeResponse['role']): PortalLink[] {
  const links: PortalLink[] = [
    { href: PORTAL_HREF, label: 'Inicio', icon: House, nested: true },
    { href: PORTAL_QR_HREF, label: role === 'GUARDIAN' ? 'Código QR' : 'Mi QR', icon: QrCode },
  ];
  // Only guardians have a profile to edit (`/guardians/me`).
  if (role === 'GUARDIAN') {
    links.push({ href: PORTAL_PROFILE_HREF, label: 'Mi perfil', icon: UserRound });
  }
  return links;
}

function isCurrent(link: PortalLink, pathname: string, all: readonly PortalLink[]): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === link.href) return true;
  if (!link.nested || !path.startsWith(`${link.href}/`)) return false;
  return !all.some((other) => other !== link && path === other.href);
}

/**
 * Layout of the family portal (F9): top bar with the notifications bell (F10) and the account
 * menu, and up to three sections. F19: up to 1280 px wide on PC (768 px below 1280 px). With the
 * phone's offline session (no connection) only the saved QR opens; the rest asks for Internet.
 * F25: guides of the portal (welcome, hints, "?" menu, "Primeros pasos"), never offline.
 */
export function PortalShell({ me, children }: { me: MeResponse; children: ReactNode }) {
  const pathname = usePathname();
  const offlineSession = useSessionSource() === 'device';
  const links = portalLinks(me.role);
  return (
    <OnboardingProvider me={me} enabled={!offlineSession}>
      <a
        href="#contenido"
        className="sr-only z-[60] rounded-lg bg-surface px-4 py-2 font-semibold text-heading focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Saltar al contenido
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex min-h-16 max-w-3xl items-center justify-between gap-3 px-4 sm:px-6 xl:max-w-7xl xl:px-8">
          <Link href={PORTAL_HREF} className="rounded-lg">
            <Wordmark className="text-xs" />
            <span className="sr-only">: inicio del portal</span>
          </Link>
          <div className="flex items-center gap-1">
            {offlineSession ? null : <HelpMenu />}
            {offlineSession ? null : <PortalNotificationsBell />}
            <UserMenu me={me} />
          </div>
        </div>
        <nav
          aria-label="Secciones del portal"
          className="mx-auto max-w-3xl px-2 sm:px-4 xl:max-w-7xl xl:px-6"
        >
          <ul className="flex gap-1">
            {links.map((link) => {
              const current = isCurrent(link, pathname, links);
              return (
                <li key={link.href} className="flex-1 sm:flex-none">
                  <Link
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center justify-center gap-2 border-b-[3px] px-3 text-sm font-semibold',
                      current
                        ? 'border-heading text-heading'
                        : 'border-transparent text-muted hover:text-heading',
                    )}
                  >
                    <link.icon aria-hidden="true" className="size-4 shrink-0" />
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {offlineSession ? (
          <p
            role="status"
            className="flex items-center justify-center on-brand gap-2 bg-brand-900 px-3 py-1.5 text-center text-xs font-semibold text-white"
          >
            <CloudOff aria-hidden="true" className="size-4 shrink-0" />
            Sin conexión: solo está disponible el código QR guardado en este celular.
          </p>
        ) : null}
      </header>
      <main
        id="contenido"
        tabIndex={-1}
        className="mx-auto max-w-3xl px-4 py-6 focus:outline-none sm:px-6 sm:py-8 xl:max-w-7xl xl:px-8"
      >
        {offlineSession && !isFamilyOfflineRoute(pathname) ? <PortalOfflineNotice /> : children}
        {offlineSession ? null : <OnboardingLayer />}
      </main>
      {/* F23: the academy's privacy policy and terms (B18), also linked from every family email. */}
      <footer className="border-t border-line print:hidden">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:px-6 xl:max-w-7xl xl:px-8">
          <LegalLinks />
          <ProductCredit className="max-sm:mt-1" />
        </div>
      </footer>
    </OnboardingProvider>
  );
}

function PortalOfflineNotice() {
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-line bg-surface p-8 text-center">
      <CloudOff aria-hidden="true" className="mx-auto size-10 text-accent" />
      <h1 className="text-xl font-bold text-heading">Esta pantalla necesita Internet</h1>
      <p className="text-muted">
        Sin conexión puedes mostrar el código QR guardado en este celular para registrar la
        asistencia. El horario, las asistencias y los pagos se ven cuando vuelva la conexión.
      </p>
      <Button asChild>
        <Link href={PORTAL_QR_HREF}>
          <QrCode aria-hidden="true" />
          Ver código QR
        </Link>
      </Button>
    </div>
  );
}
