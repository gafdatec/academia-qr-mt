'use client';

import type { UserRole } from '@alq/shared';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ProductCredit } from '@/components/brand/product-credit';
import { Wordmark } from '@/components/brand/wordmark';
import { adminNavFor, isNavItemActive } from '@/lib/navigation/admin-nav';
import { useBrand } from '@/lib/tenancy/brand-context';
import { cn } from '@/lib/utils';

const itemBase =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium [&_svg]:size-4 [&_svg]:shrink-0';

/**
 * Role-filtered navigation (dark brand-color panel). `onNavigate` closes the mobile drawer.
 * F18: `collapsed` shows icons only (labels stay for screen readers and as tooltips);
 * `onCollapsedChange` adds the fold button (fixed sidebar only, never in the drawer).
 */
export function SidebarNav({
  role,
  onNavigate,
  collapsed = false,
  onCollapsedChange,
}: {
  role: UserRole;
  onNavigate?: () => void;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}) {
  const brand = useBrand();
  const pathname = usePathname();
  const sections = adminNavFor(role);
  const label = (text: string) => (collapsed ? <span className="sr-only">{text}</span> : text);
  return (
    <div className="flex h-full flex-col">
      <div className={cn('pt-5 pb-4', collapsed ? 'px-2 text-center' : 'px-5')}>
        <Link
          href="/admin"
          onClick={onNavigate}
          className="inline-block rounded-md text-sm"
          title={collapsed ? brand.name : undefined}
        >
          {collapsed ? (
            <span className="flex size-11 items-center justify-center rounded-lg border border-white/25 text-base font-extrabold text-white">
              <span aria-hidden="true">{brand.initials}</span>
              <span className="sr-only">{brand.name}</span>
            </span>
          ) : (
            <Wordmark inverse />
          )}
        </Link>
      </div>
      <nav
        aria-label="Secciones"
        className={cn('flex-1 space-y-5 overflow-y-auto pb-6', collapsed ? 'px-2' : 'px-3')}
      >
        {sections.map((section) => (
          <div key={section.id}>
            <p
              className={cn(
                'pb-1.5 text-xs font-semibold tracking-wide text-brand-100/80 uppercase',
                collapsed ? 'sr-only' : 'px-3',
              )}
            >
              {section.label}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const tip = collapsed ? item.label : undefined;
                if (item.pendingTask) {
                  return (
                    <li key={item.id}>
                      <span
                        aria-disabled="true"
                        title={tip ? `${tip} (pronto)` : undefined}
                        className={cn(
                          itemBase,
                          'cursor-default text-brand-100/70',
                          collapsed && 'justify-center px-0',
                        )}
                      >
                        <Icon aria-hidden="true" />
                        {collapsed ? (
                          <span className="sr-only">{item.label} (pronto)</span>
                        ) : (
                          <>
                            <span className="flex-1">{item.label}</span>
                            <span className="rounded-full border border-white/25 px-1.5 text-[0.7rem] font-semibold text-brand-100">
                              Pronto
                            </span>
                          </>
                        )}
                      </span>
                    </li>
                  );
                }
                const active = isNavItemActive(pathname, item.href);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      title={tip}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        itemBase,
                        'focus-visible:outline-white',
                        collapsed && 'justify-center px-0',
                        active
                          ? 'bg-surface text-heading'
                          : 'text-white hover:bg-white/10 active:bg-white/15',
                      )}
                    >
                      <Icon aria-hidden="true" />
                      {label(item.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {/* Folded, the menu is too narrow for the text. */}
      {collapsed ? null : <ProductCredit onBrand className="border-t border-white/15 px-5 py-3" />}
      {onCollapsedChange ? (
        <div className={cn('border-t border-white/15 py-3', collapsed ? 'px-2' : 'px-3')}>
          <button
            type="button"
            title={collapsed ? 'Mostrar el menú completo' : undefined}
            onClick={() => onCollapsedChange(!collapsed)}
            className={cn(
              itemBase,
              'w-full text-brand-100 hover:bg-white/10 focus-visible:outline-white active:bg-white/15',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" />
            ) : (
              <PanelLeftClose aria-hidden="true" />
            )}
            {collapsed ? (
              <span className="sr-only">Mostrar el menú completo</span>
            ) : (
              'Contraer menú'
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}
