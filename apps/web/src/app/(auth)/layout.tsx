import type { ReactNode } from 'react';
import { AuthShowcase } from '@/components/brand/auth-showcase';
import { ProductCredit } from '@/components/brand/product-credit';
import { Wordmark } from '@/components/brand/wordmark';
import { LegalLinks } from '@/components/legal/legal-links';

/**
 * Auth screens (F31, decision 59): a brand-color panel as the single bold element. Phones get a
 * compact band with the wordmark; desktop gets the floating cards of `AuthShowcase` (GSAP). The
 * form stays quiet, left-aligned and narrow. F23: links to the legal pages.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        className="on-brand relative overflow-hidden bg-brand-900 lg:flex lg:min-h-dvh lg:flex-col bg-[linear-gradient(150deg,var(--color-brand-700),var(--color-brand-950)_70%)]"
        aria-hidden="true"
        data-testid="auth-panel"
      >
        {/* Court-like dot grid, very faint: texture without competing with the cards. */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.14)_1px,transparent_1px)] bg-size-[22px_22px]" />
        <div className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-brand-500/30 blur-3xl" />
        <div className="relative px-6 py-5 lg:hidden">
          <Wordmark inverse className="text-lg" />
        </div>
        <div className="relative hidden lg:flex lg:flex-1 lg:flex-col">
          <AuthShowcase />
        </div>
      </aside>
      <main className="flex justify-center px-6 py-10 lg:items-center lg:py-16">
        <div className="w-full max-w-sm">
          {children}
          {/* F23: the public terms and privacy policy (B18), before signing in. */}
          <LegalLinks className="mt-10 border-t border-line pt-3" />
          <ProductCredit className="mt-2" />
        </div>
      </main>
    </div>
  );
}
