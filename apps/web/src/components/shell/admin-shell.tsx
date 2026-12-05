'use client';

import type { MeResponse } from '@alq/shared';
import { Menu } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { OfflineOnlyNotice, OfflineSessionBanner } from '@/components/offline/offline-only-notice';
import { SyncChip } from '@/components/offline/sync-chip';
import { HelpMenu } from '@/components/onboarding/help-menu';
import { OnboardingProvider } from '@/components/onboarding/onboarding-provider';
import { CommandSearch } from '@/components/search/command-search';
import { SubscriptionGate } from '@/components/subscription/subscription-gate';
import { useSidebarCollapsed } from '@/lib/layout/sidebar';
import { OfflineProvider, useSessionSource } from '@/lib/offline/offline-context';
import { isOfflineRoute } from '@/lib/offline/session-cache';
import { ActiveSiteProvider } from '@/lib/site/site-context';
import { cn } from '@/lib/utils';
import { MobileNav } from './mobile-nav';
import { NotificationsBell } from './notifications-bell';
import { SidebarNav } from './sidebar-nav';
import { SiteSelector } from './site-selector';
import { UserMenu } from './user-menu';

/**
 * Admin layout (F2): fixed brand-color sidebar on desktop, drawer on phones, top bar with the site
 * selector, the notifications bell and the account menu.
 * F7: the offline engine (queue, sync chip). With the phone's offline session only the scanner
 * and the sync tray render; any other screen asks for a connection.
 * F18: on wide screens the content uses the width (up to 1760 px) and the sidebar folds to icons.
 * F22: plan state (B17): a banner when something needs attention, and the "service suspended"
 * notice instead of every screen but "Mi plan" (not with the phone's offline session).
 * F25: in-app onboarding (guides, welcome, "Primeros pasos") and the help menu "?"; never with
 * the phone's offline session, and only inside the plan gate (see `SubscriptionGate`).
 * F34: the smart search lives in the top bar (`CommandSearch`, Ctrl+K / ⌘K), never offline.
 */
export function AdminShell({ me, children }: { me: MeResponse; children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const pathname = usePathname();
  const source = useSessionSource();
  const offlineSession = source === 'device';
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  return (
    <ActiveSiteProvider me={me}>
      <OfflineProvider me={me}>
        <OnboardingProvider me={me} enabled={!offlineSession}>
          <a
            href="#contenido"
            className="sr-only z-[60] rounded-lg bg-surface px-4 py-2 font-semibold text-heading focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          >
            Saltar al contenido
          </a>
          <div className={cn('min-h-dvh', collapsed ? 'lg:pl-16' : 'lg:pl-64')}>
            <aside
              data-tour="nav"
              aria-label="Menú principal"
              className={cn(
                'fixed inset-y-0 left-0 z-40 on-brand hidden bg-brand-900 text-white lg:block',
                collapsed ? 'w-16' : 'w-64',
              )}
            >
              <SidebarNav role={me.role} collapsed={collapsed} onCollapsedChange={setCollapsed} />
            </aside>
            <MobileNav role={me.role} open={navOpen} onOpenChange={setNavOpen} />
            <header className="sticky top-0 z-30 border-b border-line bg-surface">
              <div className="flex min-h-16 items-center gap-2 px-3 sm:px-6">
                <button
                  type="button"
                  aria-label="Abrir menú"
                  data-tour="nav-toggle"
                  aria-expanded={navOpen}
                  onClick={() => setNavOpen(true)}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-heading hover:bg-accent-soft lg:hidden"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <SiteSelector />
                </div>
                {offlineSession ? null : <CommandSearch />}
                <SyncChip />
                {offlineSession ? null : <HelpMenu />}
                {offlineSession ? null : <NotificationsBell />}
                <UserMenu me={me} />
              </div>
              {offlineSession ? <OfflineSessionBanner /> : null}
            </header>
            <main
              id="contenido"
              tabIndex={-1}
              className="mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6 lg:py-8 xl:max-w-[110rem] xl:px-8"
            >
              {offlineSession && !isOfflineRoute(pathname) ? (
                <OfflineOnlyNotice />
              ) : (
                <SubscriptionGate me={me} enabled={!offlineSession}>
                  {children}
                </SubscriptionGate>
              )}
            </main>
          </div>
        </OnboardingProvider>
      </OfflineProvider>
    </ActiveSiteProvider>
  );
}
