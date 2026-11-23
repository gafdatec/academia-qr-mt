import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/wordmark';
import { LegalLinks } from '@/components/legal/legal-links';

/**
 * Auth screens: club stripes as the single bold element (top band on phones, side panel on
 * desktop); the form stays quiet, left-aligned and narrow. F23: links to the legal pages.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="bg-stripes relative h-36 lg:h-auto" aria-hidden="true">
        <div className="on-brand absolute inset-x-0 bottom-0 bg-brand-900 px-6 py-4 lg:inset-x-10 lg:bottom-12 lg:rounded-xl lg:px-8 lg:py-8 lg:shadow-2xl">
          <Wordmark inverse className="text-lg lg:text-3xl" />
          <p className="mt-6 hidden max-w-xs text-base text-brand-100 lg:block">
            Asistencia con QR, horarios y pagos de los alumnos de la academia.
          </p>
        </div>
      </aside>
      <main className="flex justify-center px-6 py-10 lg:items-center lg:py-16">
        <div className="w-full max-w-sm">
          {children}
          {/* F23: the public terms and privacy policy (B18), before signing in. */}
          <LegalLinks className="mt-10 border-t border-line pt-3" />
        </div>
      </main>
    </div>
  );
}
